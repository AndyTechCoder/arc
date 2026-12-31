import type { Extension, Session } from 'electron'
import {
  extensionFillBlocks,
  siteBlocksFill,
  type FillBlocks,
  type FillCategory,
  type ExtensionFillRule,
} from '../shared/fillBlocks'
import {
  autofillKeys,
  isPrivacyKey,
  isRestriction,
  privacyApproval,
  privacyControls,
  privacyDetails,
  privacyEdit,
  privacyKeys,
  privacyState,
  rtcState,
  validPrivacyChoice,
  type PrivacyChoice,
  type PrivacyKey,
} from '../shared/extensionPrivacy'
import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import { extensionHost, addExtensionMethod } from './extensionHost'
import { optionalPermissions } from './extensionPermissions'
import { storeRootFor } from './extensionPaths'
import { siteRequests } from './siteRequests'
import { rtcPolicies } from '../shared/rtcPolicy'
import { setRtcPolicy } from './rtcPolicy'
import { broadcast, type WindowContext } from './windows'

type Identity = Pick<Extension, 'id' | 'version'> & { path?: string }
type Grant = Pick<Extension, 'id' | 'path' | 'version'> & PrivacyChoice
const upgrades = {
  grantPrivacy: 'searchControl',
  grantRtcPrivacy: 'rtcControl',
  grantFillPrivacy: 'fillControl',
  grantTranslationPrivacy: 'translationControl',
  grantReferrerPrivacy: 'referrerControl',
  grantDoNotTrackPrivacy: 'doNotTrackControl',
} as const
type Approval = keyof typeof upgrades | 'revokePrivacy'
type Controls = {
  permissionsChanged: () => void
  read: (ext: Identity) => PrivacyChoice | undefined
  searchSignal: () => AbortSignal
  change: (id: string, op: Approval) => void
  rtc: () => ReturnType<typeof rtcState>
  restricted: (key: PrivacyKey) => boolean
  excludesFill: (url: string, category: FillCategory) => boolean
  restrictedBy: (id: string) => PrivacyKey[]
}
const controls = new WeakMap<Session, Controls>()
export const extensionPrivacy = (ses: Session) => controls.get(ses)

function same(row: Grant, ext: Identity) {
  return (
    row.id === ext.id &&
    !!ext.path &&
    row.path === ext.path &&
    !!ext.version &&
    row.version === ext.version
  )
}
function declares(ext: Extension) {
  const permissions = ext.manifest.permissions
  return Array.isArray(permissions) && permissions.includes('privacy')
}

// Browser state belongs to the Profile. Each allowed extension owns
// only its overrides and loses control as soon as it stops running.
export function bindExtensionPrivacy(ses: Session, ctx: WindowContext, profileId: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const { library, shared } = ctx
  const optional = optionalPermissions(ses)
  const key = 'extension-privacy-' + profileId
  const profile = () => {
    const p = shared.data.profiles.find((p) => p.id === profileId)
    return p && p.suggest === undefined ? { ...p, suggest: shared.data.settings.suggest } : p
  }
  let suggestions = new AbortController()
  const saved = library.get<Grant[]>(key, [])
  let grants: Grant[] = Array.isArray(saved)
    ? saved.filter(
        (row) => validPrivacyChoice(row) && typeof row.path === 'string' && storeRootFor(ses, row.path),
      )
    : []
  const installed = new Map(ses.extensions.getAllExtensions().map((ext) => [ext.id, ext]))
  const find = (ext: Identity) => grants.find((row) => same(row, ext))
  let active: Grant[] = []
  const siteLimits = new WeakMap<ExtensionFillRule[], FillBlocks>()
  function excludesFill(url: string, category: FillCategory) {
    return active.some((row) => {
      const rules = row.values.autofillSettings
      if (!row.fillControl || !rules?.length) return false
      let blocks = siteLimits.get(rules)
      if (!blocks) {
        blocks = extensionFillBlocks(rules)
        siteLimits.set(rules, blocks)
      }
      return siteBlocksFill(blocks, url, category)
    })
  }
  const before = new Map<PrivacyKey, ReturnType<typeof privacyState>>()
  const restricted = (field: PrivacyKey) =>
    active.some((row) => isRestriction(field, row.values[field]) && !privacyApproval(row, field))
  function refresh(notify = true) {
    const base = profile()
    if (!base) return
    const recipients = active
    active = []
    for (const ext of installed.values()) {
      const choice = declares(ext) ? find(ext) : optional?.privacy(ext)
      if (choice)
        active.push({
          ...choice,
          id: ext.id,
          path: ext.path,
          version: ext.version,
        })
    }
    // Cancel in-flight queries in every window sharing this session. A
    // quick clear must not revive the reply from an earlier request.
    if (restricted('searchSuggestEnabled')) suggestions.abort()
    else if (suggestions.signal.aborted) suggestions = new AbortController()
    siteRequests(ses, base, restricted)
    setRtcPolicy(ses, rtcState(base, active).value)
    for (const field of privacyKeys) {
      const past = before.get(field)
      const now = privacyState(base, active, field)
      before.set(field, now)
      if (!past || (now.value === past.value && now.owner === past.owner)) continue
      for (const row of active) {
        if (privacyApproval(row, field)) continue
        if (!recipients.some((prior) => same(prior, row))) continue
        const update = privacyDetails(now, row.id)
        if (
          now.value === past.value &&
          update.levelOfControl === privacyDetails(past, row.id).levelOfControl
        )
          continue
        try {
          router!.sendEvent(row.id, 'privacy.' + field + '.onChange', update)
        } catch {
          // A stopped worker cannot undo an accepted preference.
        }
      }
    }
    if (notify) broadcast(shared, 'extensionsChanged', profileId)
  }
  function save(next: Grant[]) {
    // Unpacked code may change without a version change. Its approvals
    // are valid only until the extension is unloaded.
    library.put(
      key,
      next.filter((row) => storeRootFor(ses, row.path)),
    )
    grants = next
    refresh()
  }
  function change(id: string, op: Approval) {
    const rest = grants.filter((row) => row.id !== id)
    if (op === 'revokePrivacy') {
      if (rest.length !== grants.length) save(rest)
      return
    }
    const ext = ses.extensions.getExtension(id)
    if (!ext || !ext.path || !ext.version)
      throw Error('Enable an extension with the privacy permission first.')
    if (!declares(ext)) {
      const earlier = optional?.privacy(ext)
      if (!optional || !earlier) throw Error('This extension requires the privacy permission.')
      optional.setPrivacy(ext, earlier.values, upgrades[op])
      refresh()
      return
    }
    const earlier = find(ext)
    if (earlier) {
      // Upgrading one setting never grants the other or changes priority.
      const field = upgrades[op]
      if (!earlier[field]) save([...rest, { ...earlier, [field]: true }])
      return
    }
    if (op !== 'grantPrivacy') throw Error('Allow privacy settings first.')
    save([
      ...rest,
      {
        id,
        path: ext.path,
        version: ext.version,
        values: {},
        grantedAt: Date.now(),
        ...privacyControls,
      },
    ])
  }
  controls.set(ses, {
    permissionsChanged: () => refresh(false),
    read: find,
    searchSignal: () => suggestions.signal,
    rtc: () => rtcState(profile() ?? {}, active),
    change,
    restricted,
    excludesFill,
    // Settings must name the extension that has control, even when
    // several set the same restriction and are listed alphabetically.
    restrictedBy: (id) =>
      privacyKeys.filter((key) => {
        const current = before.get(key)
        return current?.owner === id && isRestriction(key, current.value)
      }),
  })
  whenExtensionLoads(ses, (ext) => {
    installed.set(ext.id, ext)
    const previous = grants.find((row) => row.id === ext.id)
    if (previous && (!declares(ext) || !same(previous, ext))) change(ext.id, 'revokePrivacy')
    else if (previous || optional?.privacy(ext)) refresh()
  })
  whenExtensionUnloads(ses, (ext) => {
    installed.delete(ext.id)
    if (find(ext) && !storeRootFor(ses, ext.path)) change(ext.id, 'revokePrivacy')
    else if (active.some((row) => row.id === ext.id)) refresh()
  })
  refresh(false)
  shared.watchProfile(profileId, () => {
    if (active.length) refresh(false)
  })

  function commit(ext: Extension, values: PrivacyChoice['values']) {
    if (declares(ext)) save(grants.map((row) => (same(row, ext) ? { ...row, values } : row)))
    else {
      optional!.setPrivacy(ext, values)
      refresh(false)
    }
  }

  for (const action of ['get', 'set', 'clear'] as const) {
    addExtensionMethod(ses, 'privacy.' + action, (ext, field, input) => {
      const loaded = ses.extensions.getExtension(ext.id)
      const grant = active.find((row) => same(row, ext))
      if (!loaded || !grant || !same(grant, loaded) || (!declares(loaded) && !optional?.privacy(loaded)))
        throw Error(
          'Allow privacy settings in Extensions → Details or grant the optional privacy permission first.',
        )
      const base = profile()
      if (!base) throw Error('This Profile is no longer available.')
      if (field !== 'autofillSettings' && !isPrivacyKey(field))
        throw Error('Unsupported privacy setting.')
      const missing = privacyApproval(grant, field)
      if (missing) throw Error('Allow ' + missing + ' in Extensions → Details first.')
      const value = privacyEdit(action, input, field)
      if (field === 'autofillSettings') {
        // Each extension can inspect and release only the rules it wrote.
        // Never send the user's exception list or other extensions' sites.
        const details = (rules: ExtensionFillRule[] | undefined) => ({
          value: rules ?? [],
          levelOfControl: rules ? 'controlled_by_this_extension' : 'controllable_by_this_extension',
        })
        const previous = grant.values.autofillSettings
        if (action === 'get') return details(previous)
        if (value !== undefined && !Array.isArray(value)) throw Error('Expected autofill rules.')
        if (JSON.stringify(value) === JSON.stringify(previous)) return
        const values = { ...grant.values }
        if (value) values.autofillSettings = value
        else delete values.autofillSettings
        commit(loaded, values)
        try {
          router!.sendEvent(ext.id, 'privacy.autofillSettings.onChange', details(value))
        } catch {
          // A stopped worker can read its rules the next time it runs.
        }
        return
      }
      if (action === 'get') return privacyDetails(privacyState(base, active, field), ext.id)
      // A set on the legacy API writes all three preferences. Check
      // the complete change before saving any of it. A clear only
      // releases the named preference, even after a combined write.
      const fields = field === 'autofillEnabled' && value !== undefined ? autofillKeys : [field]
      if (value !== undefined) {
        const others = active.filter((row) => row.id !== ext.id)
        if (
          typeof value === 'boolean' &&
          fields.some(
            (key) =>
              !isRestriction(key, value) && isRestriction(key, privacyState(base, others, key).value),
          )
        ) {
          if (field === 'doNotTrackEnabled')
            throw Error('An extension cannot turn off Do Not Track for this Profile.')
          throw Error('This setting is off in this Profile. An extension cannot turn it on.')
        }
        if (
          typeof value === 'string' &&
          rtcPolicies.indexOf(value) < rtcPolicies.indexOf(rtcState(base, others).value)
        )
          throw Error('An extension cannot weaken this Profile’s WebRTC routing restriction.')
      }
      if (fields.every((key) => grant.values[key] === value)) return
      const values = { ...grant.values }
      if (value === undefined) delete values[field]
      else if (field === 'webRTCIPHandlingPolicy' && typeof value === 'string') values[field] = value
      else if (typeof value === 'boolean') {
        for (const key of fields) if (key !== 'webRTCIPHandlingPolicy') values[key] = value
      }
      commit(loaded, values)
      return undefined
    })
  }
}
