import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import { type Session, type Extension, webContents } from 'electron'
import {
  contentDetails,
  contentOrigin,
  contentResult,
  contentOwners,
  contentKey,
  contentRule,
  editRules,
  ruleCount,
  type ContentType,
  type ContentRules,
  type ContentOwners,
} from '../shared/extensionContent'
import { addExtensionMethod } from './extensionHost'
import { contentControls, updateGuestSound } from './extensionLimits'
import { guestPreferences } from './guestInfo'
import { refreshQuestions } from './permissionPrompts'
import { broadcast, type WindowContext } from './windows'

type Identity = Pick<Extension, 'id' | 'version'> & { path?: string }
type Saved = { path: string; version: string; rules: ContentRules }
function declared(ext: Extension | null): ext is Extension {
  const permissions = ext?.manifest.permissions
  return Array.isArray(permissions) && permissions.includes('contentSettings')
}

// Rules are a removable layer on one session, outside Workspace and Switch.
// Loading a different build cannot inherit an old grant or its exceptions.
export function bindExtensionContent(ses: Session, ctx: WindowContext, profileId: string) {
  const { library, shared } = ctx
  const key = (id: string) => 'extension-content-' + profileId + '-' + id
  const saved = (id: string) => library.get<Saved | null>(key(id), null)
  const active = new Map<string, Saved & { name: string }>()
  const cache = new Map<string, ContentOwners>()
  const empty: ContentOwners = {}
  function owners(origin: string) {
    if (!active.size) return empty
    const prior = cache.get(origin)
    if (prior) return prior
    const result = contentOwners(active.values(), origin)
    if (cache.size >= 256) cache.clear()
    cache.set(origin, result)
    return result
  }

  let pending: NodeJS.Immediate | undefined
  function refresh() {
    cache.clear()
    // A worker can install several rules in one turn. Policy lookups
    // are synchronous. Coalesce UI notifications and live sound changes.
    pending ??= setImmediate(() => {
      pending = undefined
      refreshQuestions(ctx)
      for (const id of guestPreferences.keys()) {
        const guest = webContents.fromId(id)
        if (guest && !guest.isDestroyed() && guest.session === ses) updateGuestSound(guest)
      }
      broadcast(shared, 'extensionsChanged', profileId)
    })
  }
  function same(ext: Identity, row: Saved | null | undefined): row is Saved {
    return !!(row && ext.path && ext.version && row.path === ext.path && row.version === ext.version)
  }
  function read(ext: Identity) {
    const row = active.get(ext.id) ?? saved(ext.id)
    return same(ext, row) ? ruleCount(row.rules) : undefined
  }
  function save(ext: Extension, rules: ContentRules) {
    const row = { path: ext.path, version: ext.version, rules }
    library.put(key(ext.id), row)
    active.set(ext.id, { ...row, name: ext.name })
    refresh()
  }
  function change(id: string, enabled: boolean) {
    if (!enabled) {
      if (saved(id)) library.put(key(id), null)
      if (active.delete(id)) refresh()
      return
    }
    const ext = ses.extensions.getExtension(id)
    if (!declared(ext) || !ext.path || !ext.version)
      throw Error('Enable an extension with the contentSettings permission first.')
    if (!same(ext, active.get(id))) save(ext, {})
  }
  contentControls.set(ses, { read, change, owners })
  function load(ext: Extension) {
    const row = saved(ext.id)
    if (!row) return
    if (!declared(ext) || !same(ext, row)) return change(ext.id, false)
    active.set(ext.id, { ...row, name: ext.name })
    refresh()
  }
  whenExtensionLoads(ses, load)
  whenExtensionUnloads(ses, (ext) => {
    if (active.delete(ext.id)) refresh()
  })
  for (const ext of ses.extensions.getAllExtensions()) load(ext)

  for (const action of ['get', 'set', 'clear', 'getResourceIdentifiers'] as const) {
    addExtensionMethod(ses, 'contentSettings.' + action, (ext, type, details) => {
      const row = active.get(ext.id)
      const current = ses.extensions.getExtension(ext.id)
      if (!declared(current) || !same(current, row) || !same(ext, row))
        throw Error('Allow site restrictions in Extensions → Details first.')
      const profile = shared.data.profiles.find((p) => p.id === profileId)
      if (!profile) throw Error('This Profile is no longer available.')
      const name = contentKey(type)
      if (action === 'getResourceIdentifiers') return
      if (action === 'get') {
        const origin = contentOrigin(details)
        return contentResult(profile, origin, name, owners(origin))
      }
      if (action === 'clear') contentDetails(details)
      const rule = action === 'set' ? contentRule(type as ContentType, details) : undefined
      const next = editRules(row.rules, name, rule)
      if (next !== row.rules) save(current, next)
      return undefined
    })
  }
}
