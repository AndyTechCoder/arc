import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session } from 'electron'
import type { PageFonts } from '../shared/pageFonts'
import { addExtensionMethod, extensionHost } from './extensionHost'
import {
  effectiveFonts,
  fontChange,
  fontDetails,
  fontKeys,
  fontOperation,
  type FontOverrides,
} from './extensionFontValues'
import { optionalPermissions } from './extensionPermissions'
import { fontFamilies } from './pageFonts'
import { broadcast, type WindowContext } from './windows'

type Identity = Pick<Extension, 'id' | 'version'> & { path?: string }
interface Grant {
  id: string
  path: string
  version: string
  grantedAt?: number
  values: FontOverrides
}
interface Controls {
  permissionsChanged: () => void
  read: (ext: Identity) => number | undefined
  change: (id: string, enabled: boolean) => void
  apply: (base: PageFonts | undefined) => PageFonts | undefined
}
const controls = new WeakMap<Session, Controls>()
export const extensionFonts = (session: Session) => controls.get(session)
function declared(ext: Extension | null | undefined): ext is Extension {
  const permissions = ext?.manifest.permissions
  return Array.isArray(permissions) && permissions.includes('fontSettings')
}
function same(row: Grant, ext: Identity) {
  return (
    row.id === ext.id &&
    !!ext.path &&
    row.path === ext.path &&
    !!ext.version &&
    row.version === ext.version
  )
}

// Never merge extension-owned overrides into the user's saved Profile.
// An explicit grant applies to one installed version in one regular session.
export function bindExtensionFonts(ses: Session, ctx: WindowContext, profileId: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const { library, shared } = ctx
  const key = 'extension-fonts-' + profileId
  const mac = process.platform === 'darwin'
  const profile = () => shared.data.profiles.find((p) => p.id === profileId)
  let grants = library.get<Grant[]>(key, [])
  const optional = optionalPermissions(ses)
  const installed = new Map(ses.extensions.getAllExtensions().map((ext) => [ext.id, ext]))
  const generations = new Map<string, symbol>()
  const find = (ext: Identity) => grants.find((row) => same(row, ext))
  let active: Grant[] = []
  let current = effectiveFonts(profile()?.pageFonts, active, mac)
  function refresh(notify = true) {
    const before = current
    const recipients = active
    active = []
    for (const ext of installed.values()) {
      const choice = optional?.fonts(ext)
      if (choice) active.push({ id: ext.id, path: ext.path, version: ext.version, ...choice })
    }
    for (const row of grants) {
      const ext = installed.get(row.id)
      if (declared(ext) && same(row, ext)) active.push(row)
    }
    // Older grants have no timestamp. A stable sort preserves their
    // original order, behind more recent approvals from either UI.
    active.sort((a, b) => (a.grantedAt ?? 0) - (b.grantedAt ?? 0))
    for (const row of recipients) if (!active.some((next) => same(row, next))) generations.delete(row.id)
    current = effectiveFonts(profile()?.pageFonts, active, mac)
    for (const field of fontKeys) {
      if (
        before.values[field] === current.values[field] &&
        before.owners[field] === current.owners[field]
      )
        continue
      for (const row of active) {
        if (!recipients.some((prior) => same(prior, row))) continue
        const update = fontChange(current, row.id, field)
        try {
          router!.sendEvent(row.id, 'fontSettings.' + update.name, update.details)
        } catch {
          // A worker exiting during dispatch cannot undo a saved preference.
        }
      }
    }
    if (notify) broadcast(shared, 'extensionsChanged', profileId)
  }
  function save(next: Grant[]) {
    library.put(key, next)
    grants = next
    refresh()
  }
  function change(id: string, enabled: boolean) {
    const others = grants.filter((row) => row.id !== id)
    if (!enabled) {
      if (others.length !== grants.length) save(others)
      return
    }
    const ext = ses.extensions.getExtension(id)
    if (!declared(ext) || !ext.path || !ext.version)
      throw Error('Enable an extension with the fontSettings permission first.')
    if (!find(ext))
      save([...others, { id, path: ext.path, version: ext.version, grantedAt: Date.now(), values: {} }])
  }
  function requireGrant(ext: Extension) {
    const loaded = ses.extensions.getExtension(ext.id)
    const row = active.find((value) => same(value, ext))
    if (!row || !loaded || !same(row, loaded) || (!declared(loaded) && !optional?.fonts(loaded))) {
      if (!declared(loaded)) throw Error('This extension requires the fontSettings permission.')
      throw Error('Allow font settings in Extensions → Details first.')
    }
    if (!profile()) throw Error('This Profile is no longer available.')
    return row
  }

  controls.set(ses, {
    permissionsChanged: () => refresh(false),
    change,
    read(ext) {
      const row = find(ext)
      return row ? Object.keys(row.values).length : undefined
    },
    apply(base) {
      return active.length ? effectiveFonts(base, active, mac).settings : base
    },
  })
  whenExtensionLoads(ses, (ext) => {
    const id = ext.id
    generations.delete(id)
    installed.set(id, ext)
    const grant = grants.find((row) => row.id === ext.id)
    if (grant && (!declared(ext) || !same(grant, ext))) change(id, false)
    else if (grant || optional?.fonts(ext)) refresh()
  })
  whenExtensionUnloads(ses, (ext) => {
    generations.delete(ext.id)
    installed.delete(ext.id)
    if (active.some((row) => same(row, ext))) refresh()
  })
  refresh(false)
  shared.watchProfile(profileId, () => {
    if (active.length) refresh(false)
  })

  addExtensionMethod(ses, 'fontSettings.getFontList', async (ext) => {
    requireGrant(ext)
    const generation = generations.get(ext.id) ?? Symbol()
    generations.set(ext.id, generation)
    const list = await fontFamilies()
    // Re-approval cannot release a list started under a previous grant.
    requireGrant(ext)
    if (generations.get(ext.id) !== generation) throw Error('The font permission changed.')
    return list.map((name) => ({ fontId: name, displayName: name }))
  })
  for (const action of ['get', 'set', 'clear'] as const) {
    addExtensionMethod(ses, 'fontSettings.' + action, (ext, name, input) => {
      const row = requireGrant(ext)
      const operation = fontOperation(action, name, input)
      if (action === 'get') return fontDetails(current, ext.id, operation.key)
      const values = operation.edit(row.values)
      if (values[operation.key] !== row.values[operation.key]) {
        if (declared(ext)) save(grants.map((layer) => (layer === row ? { ...row, values } : layer)))
        else {
          optional!.setFonts(ext, values)
          refresh(false)
        }
      }
      return undefined
    })
  }
}
