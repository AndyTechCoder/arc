import type { Profile } from './types'
import { type ExtensionFillRule, validFillRules } from './fillBlocks'
import { isRtcPolicy, rtcPolicies, type RtcPolicy } from './rtcPolicy'

// Chromium emits changes to the individual preferences in this order
// before reporting the legacy combined setting.
export const autofillKeys = [
  'autofillCreditCardEnabled',
  'autofillAddressEnabled',
  'autofillEnabled',
] as const

export const privacyKeys = [
  'hyperlinkAuditingEnabled',
  'referrersEnabled',
  'doNotTrackEnabled',
  'networkPredictionEnabled',
  'searchSuggestEnabled',
  'translationServiceEnabled',
  ...autofillKeys,
  'webRTCIPHandlingPolicy',
] as const
export type PrivacyKey = (typeof privacyKeys)[number]
type BooleanKey = Exclude<PrivacyKey, 'webRTCIPHandlingPolicy'>
export type PrivacyValues = Partial<Record<BooleanKey, boolean>> & {
  webRTCIPHandlingPolicy?: RtcPolicy
  autofillSettings?: ExtensionFillRule[]
}
// An existing approval covers only the controls it named. Keep one
// permission check for saved values, reads, changes and event delivery.
export const privacyControls = {
  searchControl: true,
  rtcControl: true,
  fillControl: true,
  translationControl: true,
  referrerControl: true,
  doNotTrackControl: true,
} as const
export type PrivacyControl = keyof typeof privacyControls
export type PrivacyChoice = {
  grantedAt: number
  values: PrivacyValues
} & Partial<typeof privacyControls>

export function fillSetting(section: import('./savedData').ManagerSection) {
  if (section === 'addresses') return 'autofillAddressEnabled'
  if (section === 'cards') return 'autofillCreditCardEnabled'
  return undefined
}

export function privacyApproval(grant: PrivacyChoice, key: PrivacyKey | 'autofillSettings') {
  if (key === 'doNotTrackEnabled' && !grant.doNotTrackControl) return 'Do Not Track controls'
  if (key === 'referrersEnabled' && !grant.referrerControl) return 'referrer controls'
  if (key === 'translationServiceEnabled' && !grant.translationControl) return 'translation controls'
  if (key === 'searchSuggestEnabled' && !grant.searchControl) return 'search suggestion controls'
  if (key === 'webRTCIPHandlingPolicy' && !grant.rtcControl) return 'WebRTC controls'
  if (!grant.fillControl && (key === 'autofillSettings' || autofillKeys.some((name) => name === key)))
    return 'autofill controls'
  return undefined
}

type Controller = { id: string } & PrivacyChoice
type State = { value: boolean | RtcPolicy; owner?: string }
type Base = Pick<
  Profile,
  | 'referrers'
  | 'doNotTrack'
  | 'hyperlinkAuditing'
  | 'preloadPages'
  | 'suggest'
  | 'rtcPolicy'
  | 'disabledFill'
  | 'translation'
>

export function validPrivacyChoice(input: PrivacyChoice | undefined): input is PrivacyChoice {
  if (!input || !Number.isFinite(input.grantedAt)) return false
  const values = input.values
  return (
    !!values &&
    typeof values === 'object' &&
    !Array.isArray(values) &&
    (Object.keys(privacyControls) as PrivacyControl[]).every(
      (field) => input[field] === undefined || input[field] === true,
    ) &&
    Object.keys(values).every((key) => {
      if (key !== 'autofillSettings' && !isPrivacyKey(key)) return false
      if (privacyApproval(input, key)) return false
      if (key === 'autofillSettings') return validFillRules(values[key])
      return key === 'webRTCIPHandlingPolicy'
        ? isRtcPolicy(values[key])
        : typeof values[key] === 'boolean'
    })
  )
}

export function isPrivacyKey(key: unknown): key is PrivacyKey {
  return typeof key === 'string' && privacyKeys.some((k) => k === key)
}

function baseline(profile: Base, key: BooleanKey) {
  if (key === 'doNotTrackEnabled') return profile.doNotTrack === true
  if (key === 'referrersEnabled') return profile.referrers !== false
  if (key === 'translationServiceEnabled') return !profile.translation?.disabled
  if (key === 'searchSuggestEnabled') return profile.suggest === true
  // This is a separate stored preference, even after changing either
  // of the modern per-category switches.
  if (key === 'autofillEnabled') return true
  if (key === 'autofillAddressEnabled') return !profile.disabledFill?.includes('addresses')
  if (key === 'autofillCreditCardEnabled') return !profile.disabledFill?.includes('cards')
  return key === 'hyperlinkAuditingEnabled'
    ? profile.hyperlinkAuditing !== false
    : profile.preloadPages === 'standard' || profile.preloadPages === 'extended'
}

// An extension that requests a weaker route must not override a stricter
// Profile or another extension. Revocation reveals the next active limit.
export function rtcState(profile: Base, layers: Controller[]): { value: RtcPolicy; owner?: string } {
  let value = isRtcPolicy(profile.rtcPolicy) ? profile.rtcPolicy : 'default'
  let winner: Controller | undefined
  for (const layer of layers) {
    const policy = layer.values.webRTCIPHandlingPolicy
    if (!layer.rtcControl || !isRtcPolicy(policy)) continue
    if (rtcPolicies.indexOf(policy) < rtcPolicies.indexOf(value)) continue
    if (policy === value && winner && layer.grantedAt < winner.grantedAt) continue
    value = policy
    winner = layer
  }
  return winner ? { value, owner: winner.id } : { value }
}

// Do Not Track is an opt-out. Sending the signal is the restrictive
// choice. For the other switches, the restriction turns a feature off.
export function isRestriction(key: PrivacyKey, value: unknown) {
  return key !== 'webRTCIPHandlingPolicy' && value === (key === 'doNotTrackEnabled')
}

// An extension cannot weaken a choice made by the user or another
// extension. Ties belong to the most recent approval.
export function privacyState(profile: Base, layers: Controller[], key: PrivacyKey): State {
  if (key === 'webRTCIPHandlingPolicy') return rtcState(profile, layers)
  let newest: Controller | undefined
  for (const layer of layers) {
    const value = layer.values[key]
    if (value === undefined || privacyApproval(layer, key)) continue
    if (
      !newest ||
      (newest.values[key] !== value && isRestriction(key, value)) ||
      (newest.values[key] === value && newest.grantedAt <= layer.grantedAt)
    )
      newest = layer
  }
  const enabled = baseline(profile, key)
  if (!newest || (isRestriction(key, enabled) && enabled !== newest.values[key]))
    return { value: enabled }
  return { value: newest.values[key] === true, owner: newest.id }
}

export function privacyDetails(state: State, id: string) {
  return {
    value: state.value,
    levelOfControl: !state.owner
      ? 'controllable_by_this_extension'
      : state.owner === id
        ? 'controlled_by_this_extension'
        : 'controlled_by_other_extensions',
  }
}

export function privacyEdit(
  action: 'get' | 'set' | 'clear',
  input: unknown,
  key?: PrivacyKey | 'autofillSettings',
) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Expected privacy setting details.')
  const record = input as Record<string, unknown>
  const allowed = action === 'get' ? ['incognito'] : action === 'set' ? ['value', 'scope'] : ['scope']
  if (Object.keys(record).some((key) => !allowed.includes(key)))
    throw Error('Invalid privacy setting details.')
  if (record.incognito !== undefined && record.incognito !== false)
    throw Error('Incognito settings are unavailable.')
  if (record.scope !== undefined && record.scope !== 'regular' && record.scope !== 'regular_only')
    throw Error('Only regular Profile settings are available.')
  if (action === 'set') {
    if (key === 'autofillSettings') {
      if (!validFillRules(record.value)) throw Error('Invalid or oversized autofill rule list.')
      return record.value
    }
    if (key === 'webRTCIPHandlingPolicy') {
      if (!isRtcPolicy(record.value)) throw Error('Expected a WebRTC IP handling policy.')
      return record.value
    }
    if (typeof record.value !== 'boolean') throw Error('Expected a boolean privacy setting.')
    return record.value
  }
  return undefined
}
