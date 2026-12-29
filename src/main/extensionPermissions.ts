import type { Extension, Session } from 'electron'
import { uid } from '../shared/workspace'
import { coversOrigin, declaredRights, optionalRights, permissionSet } from '../shared/extensionRights'
import { askSheet, cancelSheet } from './sheets'
import { extensionLabel } from './extensionAccess'
import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import {
  extensionCaller,
  extensionFocused,
  extensionHost,
  handleBrowserRequest,
  selectedExtensionProfile,
} from './extensionHost'
import { storeRootFor } from './extensionPaths'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

type Identity = Pick<Extension, 'id' | 'version' | 'path'>
type Grant = { version: string; path: string; permissions: string[] }
type Controls = {
  read(ext: Identity, disabled?: boolean): string[]
  revoke(id: string): void
}
const controls = new WeakMap<Session, Controls>()

export function optionalPermissions(ses: Session) {
  return controls.get(ses)
}

export function hasOptional(ses: Session, ext: Identity, permission: string) {
  return controls.get(ses)?.read(ext).includes(permission) ?? false
}

export function bindExtensionPermissions(
  ses: Session,
  library: LibraryDB,
  profile: string,
  owner: () => WindowContext | undefined,
  changed: () => void,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router || controls.has(ses)) return
  const key = 'extension-optional-' + profile
  const stored = library.get<Record<string, Grant>>(key, {})
  const grants = new Map<string, Grant>()
  const pending = new Map<string, () => void>()
  function read({ id, path, version }: Identity, disabled = false) {
    // Details can revoke the saved permission of a disabled package.
    // Live calls only see the row verified on extension load.
    const row = disabled ? stored[id] : grants.get(id)
    return row && row.path === path && row.version === version && Array.isArray(row.permissions)
      ? row.permissions
      : []
  }
  function load(ext: Extension) {
    const { id, path, version } = ext
    grants.delete(id)
    const row = stored[id]
    if (!row) return
    const allowed = optionalRights(ext.manifest)
    if (
      row.path === path &&
      row.version === version &&
      storeRootFor(ses, path) &&
      Array.isArray(row.permissions) &&
      row.permissions.every((p) => allowed.includes(p))
    )
      grants.set(id, row)
    else {
      delete stored[id]
      library.put(key, stored)
    }
  }
  function save(ext: Extension, permissions: string[], added: boolean, delta: string[]) {
    const { id, version, path } = ext
    const row = { path, version, permissions }
    // A developer can change an unpacked directory without changing its
    // version. Only a managed installation may restore a previous choice.
    if (storeRootFor(ses, path)) {
      if (permissions.length) stored[id] = row
      else delete stored[id]
      library.put(key, stored)
    }
    if (permissions.length) grants.set(id, row)
    else grants.delete(id)
    changed()
    router!.sendEvent(id, added ? 'permissions.onAdded' : 'permissions.onRemoved', {
      permissions: delta,
      origins: [],
    })
  }
  function revoke(id: string) {
    pending.get(id)?.()
    const ext = ses.extensions.getExtension(id)
    if (ext && read(ext).length) save(ext, [], false, read(ext))
    else {
      grants.delete(id)
      if (stored[id]) {
        delete stored[id]
        library.put(key, stored)
        changed()
      }
    }
  }
  controls.set(ses, { read, revoke })
  whenExtensionLoads(ses, load)
  whenExtensionUnloads(ses, ({ id }) => {
    pending.get(id)?.()
    grants.delete(id)
  })
  ses.extensions.getAllExtensions().forEach(load)

  for (const action of ['getAll', 'contains', 'request', 'remove'] as const) {
    handleBrowserRequest(ses, 'permissions.' + action, async (_original, event, input) => {
      const caller = extensionCaller(event)
      const id = caller.id
      const current = () => {
        const ext = ses.extensions.getExtension(id)
        return ext && ext.path === caller.path && ext.version === caller.version ? ext : undefined
      }
      const ext = current()
      if (!ext) throw Error('Extension is no longer available.')
      const required = declaredRights(ext.manifest)
      const optional = read(ext)
      const permissions = [...required.permissions, ...optional]
      if (action === 'getAll') return { permissions, origins: required.origins }
      const query = permissionSet(input)
      if (!query) return false
      if (action === 'remove') {
        if (query.origins.length || query.permissions.some((p) => required.permissions.includes(p)))
          return false
        if (query.permissions.length) pending.get(id)?.()
        const delta = optional.filter((p) => query.permissions.includes(p))
        if (delta.length) {
          save(
            ext,
            optional.filter((p) => !delta.includes(p)),
            false,
            delta,
          )
        }
        return true
      }
      if (!query.origins.every((host) => coversOrigin(required.origins, host))) return false
      const delta = query.permissions.filter((p) => !permissions.includes(p))
      if (!delta.length) return true
      const supported = optionalRights(ext.manifest)
      if (action === 'contains' || !delta.every((p) => supported.includes(p)) || pending.has(id))
        return false
      const ctx = owner()
      if (!ctx || !selectedExtensionProfile(ctx, profile) || !extensionFocused(ctx, ses, id))
        return false
      const profileName = ctx.shared.data.profiles.find((p) => p.id === profile)?.name
      if (!profileName) return false
      const requestId = uid()
      const dismiss = () => {
        pending.delete(id)
        cancelSheet(ctx, requestId)
      }
      pending.set(id, dismiss)
      try {
        if (!ctx.window.isFocused()) ctx.window.focus()
        const result = await askSheet(ctx, {
          id: requestId,
          kind: 'extensionReview',
          action: 'request',
          extensionId: id,
          version: ext.version,
          profile: extensionLabel(profileName),
          name: extensionLabel(ext.name) || id,
          access: delta,
          temporary: !storeRootFor(ses, ext.path),
        })
        if (
          result !== 'accept' ||
          pending.get(id) !== dismiss ||
          !current() ||
          !selectedExtensionProfile(ctx, profile) ||
          !ctx.window.isFocused() ||
          !ctx.shared.data.profiles.some((p) => p.id === profile && p.name === profileName)
        )
          return false
        save(ext, [...optional, ...delta], true, delta)
        return true
      } finally {
        if (pending.get(id) === dismiss) pending.delete(id)
      }
    })
  }
}
