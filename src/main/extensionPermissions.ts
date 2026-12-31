import type { Extension, Session } from 'electron'
import { validContentRules, type ContentRules } from '../shared/extensionContent'
import { uid } from '../shared/workspace'
import { coversOrigin, declaredRights, optionalRights, permissionSet } from '../shared/extensionRights'
import { askSheet, cancelSheet } from './sheets'
import { waitForWindowFocus } from './windowFocus'
import { extensionLabel } from './extensionAccess'
import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import {
  extensionCaller,
  extensionFocused,
  extensionHost,
  handleBrowserRequest,
  selectedExtensionProfile,
} from './extensionHost'
import type { FontOverrides } from './extensionFontValues'
import {
  privacyControls,
  validPrivacyChoice,
  type PrivacyControl,
  type PrivacyChoice,
  type PrivacyValues,
} from '../shared/extensionPrivacy'
import { storeRootFor } from './extensionPaths'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

type Identity = Pick<Extension, 'id' | 'version' | 'path'>
type FontChoice = { grantedAt: number; values: FontOverrides }
type Collection = 'bookmarks' | 'readingList'
type Grant = {
  version: string
  path: string
  permissions: string[]
  edits?: Collection[]
  fonts?: FontChoice
  privacy?: PrivacyChoice
  rules?: ContentRules
}
type Controls = {
  read(ext: Identity, disabled?: boolean): string[]
  collection(ext: Identity, permission: Collection, disabled?: boolean): { edit: boolean } | undefined
  edit(id: string, permission: Collection, allowed: boolean): void
  privacy(ext: Identity, disabled?: boolean): PrivacyChoice | undefined
  setPrivacy(ext: Identity, values: PrivacyValues, extend?: PrivacyControl): void
  fonts(ext: Identity, disabled?: boolean): FontChoice | undefined
  setFonts(ext: Identity, values: FontOverrides): void
  siteRules(ext: Identity, disabled?: boolean): ContentRules | undefined
  setSiteRules(ext: Identity, rules: ContentRules): void
  revoke(id: string, permission?: string): void
}
const controls = new WeakMap<Session, Controls>()

export function optionalPermissions(ses: Session) {
  return controls.get(ses)
}

export function hasOptional(ses: Session, ext: Identity, permission: string) {
  return controls.get(ses)?.read(ext).includes(permission) ?? false
}

type Tracked =
  | 'favicon'
  | 'downloads'
  | 'downloads.open'
  | 'downloads.ui'
  | 'downloads.shelf'
  | 'tts'
  | 'tabGroups'
  | 'browsingData'
  | 'pageCapture'
const invalidations = new WeakMap<Session, Map<string, (id: string) => void>>()

export function hasExtensionPermission(
  ses: Session,
  ext: Extension,
  permission: Tracked | 'contextMenus' | 'search',
) {
  const list = ext.manifest.permissions
  return (Array.isArray(list) && list.includes(permission)) || hasOptional(ses, ext, permission)
}

// An operation can outlive a permission. A fresh grant must never resume
// an old file selection, voice lookup or group edit for the same ID.
export function trackExtensionPermission(
  ses: Session,
  permission: Tracked,
  reset?: (id: string) => void,
) {
  const permitted = (ext: Extension) => hasExtensionPermission(ses, ext, permission)
  const grants = new Map<string, symbol>()
  const accessChanged = (id: string) => {
    grants.delete(id)
    reset?.(id)
  }
  // Bind invalidation with the API itself. Groups register before the
  // optional ledger, downloads and speech after it.
  const tracked = invalidations.get(ses) ?? new Map<string, (id: string) => void>()
  tracked.set(permission, accessChanged)
  invalidations.set(ses, tracked)
  whenExtensionLoads(ses, ({ id }) => accessChanged(id))
  whenExtensionUnloads(ses, ({ id }) => accessChanged(id))

  const access = (ext: Extension) => {
    const { id, path, version } = ext
    const grant = grants.get(id) ?? Symbol()
    const current = () => {
      const active = ses.extensions.getExtension(id)
      return (
        grants.get(id) === grant &&
        active?.path === path &&
        active.version === version &&
        permitted(active)
      )
    }
    const check = () => {
      if (!permitted(ext) || !current())
        throw Error('This extension requires the ' + permission + ' permission.')
    }
    grants.set(id, grant)
    check()
    return { current, check }
  }
  return { permitted, access }
}

export function bindExtensionPermissions(
  ses: Session,
  library: LibraryDB,
  profile: string,
  owner: () => WindowContext | undefined,
  notify: (id: string, delta: string[]) => void,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router || controls.has(ses)) return
  function changed(id: string, delta: string[]) {
    const tracked = invalidations.get(ses)
    for (const permission of delta) tracked?.get(permission)?.(id)
    notify(id, delta)
  }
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
      row.permissions.every((p) => allowed.includes(p)) &&
      (!row.permissions.includes('contentSettings') || validContentRules(row.rules)) &&
      (!row.permissions.includes('privacy') || validPrivacyChoice(row.privacy)) &&
      (!row.permissions.includes('fontSettings') ||
        (row.fonts &&
          Number.isFinite(row.fonts.grantedAt) &&
          row.fonts.values &&
          typeof row.fonts.values === 'object')) &&
      (row.edits === undefined ||
        (Array.isArray(row.edits) &&
          row.edits.every(
            (p) => (p === 'bookmarks' || p === 'readingList') && row.permissions.includes(p),
          )))
    )
      grants.set(id, row)
    else {
      delete stored[id]
      library.put(key, stored)
    }
  }
  function publish(id: string, row: Grant, delta: string[] = []) {
    const { path, permissions } = row
    // A developer can change an unpacked directory without changing its
    // version. Only a managed installation may restore a previous choice.
    if (storeRootFor(ses, path)) {
      if (permissions.length) stored[id] = row
      else delete stored[id]
      library.put(key, stored)
    }
    if (permissions.length) grants.set(id, row)
    else grants.delete(id)
    changed(id, delta)
  }
  // Approval lets a collection be read. An edit grant can only be made in
  // Details and lives exactly as long as that particular read grant.
  function collection(ext: Identity, permission: Collection, disabled = false) {
    if (!read(ext, disabled).includes(permission)) return
    const row = disabled ? stored[ext.id] : grants.get(ext.id)
    return { edit: Array.isArray(row?.edits) && row.edits.includes(permission) }
  }
  function edit(id: string, permission: Collection, allowed: boolean) {
    const ext = ses.extensions.getExtension(id)
    const row = grants.get(id)
    if (!ext || !row || !collection(ext, permission))
      throw Error('Allow access to this collection first.')
    const edits = new Set(row.edits)
    if (allowed) edits.add(permission)
    else edits.delete(permission)
    publish(id, { ...row, edits: [...edits] })
  }
  // Keep the choices in the same row as the permission. An unpacked
  // extension cannot leave overrides behind after a reload or restart.
  function privacy(ext: Identity, disabled = false) {
    if (!read(ext, disabled).includes('privacy')) return
    return (disabled ? stored[ext.id] : grants.get(ext.id))?.privacy
  }
  function setPrivacy(ext: Identity, values: PrivacyValues, extend?: PrivacyControl) {
    const row = grants.get(ext.id)
    if (!row?.privacy || !privacy(ext)) throw Error('This extension requires the privacy permission.')
    publish(ext.id, {
      ...row,
      privacy: { ...row.privacy, values, ...(extend && { [extend]: true }) },
    })
  }
  function fonts(ext: Identity, disabled = false) {
    if (!read(ext, disabled).includes('fontSettings')) return
    return (disabled ? stored[ext.id] : grants.get(ext.id))?.fonts
  }
  function setFonts(ext: Identity, values: FontOverrides) {
    const row = grants.get(ext.id)
    if (!row?.fonts || !fonts(ext)) throw Error('This extension requires the fontSettings permission.')
    publish(ext.id, { ...row, fonts: { ...row.fonts, values } })
  }
  // Rules belong to this particular approval. Keep them in the same
  // record so revocation and rule removal are one database change.
  function siteRules(ext: Identity, disabled = false) {
    if (!read(ext, disabled).includes('contentSettings')) return
    return (disabled ? stored[ext.id] : grants.get(ext.id))?.rules
  }
  function setSiteRules(ext: Identity, rules: ContentRules) {
    const row = grants.get(ext.id)
    if (!row || !siteRules(ext)) throw Error('This extension requires the contentSettings permission.')
    publish(ext.id, { ...row, rules })
  }
  function retaining(row: Grant, permissions: string[]) {
    const edits = row.edits?.filter((p) => permissions.includes(p))
    const privacy = permissions.includes('privacy')
      ? ((row.permissions.includes('privacy') ? row.privacy : undefined) ?? {
          ...privacyControls,
          grantedAt: Date.now(),
          values: {},
        })
      : undefined
    const fonts = permissions.includes('fontSettings')
      ? ((row.permissions.includes('fontSettings') ? row.fonts : undefined) ?? {
          grantedAt: Date.now(),
          values: {},
        })
      : undefined
    const rules = permissions.includes('contentSettings')
      ? row.permissions.includes('contentSettings')
        ? row.rules
        : {}
      : undefined
    return { ...row, permissions, edits, fonts, rules, privacy }
  }
  function save(ext: Extension, permissions: string[], added: boolean, delta: string[]) {
    const { id, version, path } = ext
    publish(id, retaining(grants.get(id) ?? { path, version, permissions: [] }, permissions), delta)
    router!.sendEvent(id, added ? 'permissions.onAdded' : 'permissions.onRemoved', {
      permissions: delta,
      origins: [],
    })
  }
  const revoke: Controls['revoke'] = (id, permission) => {
    pending.get(id)?.()
    const ext = ses.extensions.getExtension(id)
    const row = grants.get(id) ?? stored[id]
    if (!row) return
    const delta = row.permissions.filter((p) => permission === undefined || permission === p)
    if (!delta.length) return
    const keep = row.permissions.filter((p) => !delta.includes(p))
    if (ext && read(ext).length) save(ext, keep, false, delta)
    else {
      // A disabled package has no live grant and must not be reactivated.
      grants.delete(id)
      if (keep.length) stored[id] = retaining(row, keep)
      else delete stored[id]
      library.put(key, stored)
      changed(id, delta)
    }
  }
  controls.set(ses, {
    read,
    collection,
    edit,
    fonts,
    setFonts,
    privacy,
    setPrivacy,
    siteRules,
    setSiteRules,
    revoke,
  })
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
      const focus = new AbortController()
      const reviewing = () =>
        pending.get(id) === dismiss &&
        current() &&
        selectedExtensionProfile(ctx, profile) &&
        ctx.window.isFocused() &&
        ctx.shared.data.profiles.some((p) => p.id === profile && p.name === profileName)
      const dismiss = () => {
        pending.delete(id)
        focus.abort()
        cancelSheet(ctx, requestId)
      }
      pending.set(id, dismiss)
      try {
        if (!ctx.window.isFocused()) {
          ctx.window.focus()
          if (!(await waitForWindowFocus(ctx.window, focus.signal)) || !reviewing()) return false
        }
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
        if (result !== 'accept' || !reviewing()) return false
        save(ext, [...optional, ...delta], true, delta)
        return true
      } finally {
        if (pending.get(id) === dismiss) pending.delete(id)
      }
    })
  }
}
