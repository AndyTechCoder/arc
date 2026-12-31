import type { Profile } from './types'
import { isRtcPolicy, rtcPolicies, type RtcPolicy } from './rtcPolicy'

export const privacyKeys = [
  'hyperlinkAuditingEnabled',
  'networkPredictionEnabled',
  'searchSuggestEnabled',
  'webRTCIPHandlingPolicy',
] as const
export type PrivacyKey = (typeof privacyKeys)[number]
type BooleanKey = Exclude<PrivacyKey, 'webRTCIPHandlingPolicy'>
export type PrivacyValues = Partial<Record<BooleanKey, boolean>> & { webRTCIPHandlingPolicy?: RtcPolicy }
// Older approvals did not include search suggestions or WebRTC. Do not
// expand what an extension can read or change when upgrading the app.
export type PrivacyChoice = {
  grantedAt: number
  values: PrivacyValues
  searchControl?: true
  rtcControl?: true
}
type Controller = { id: string } & PrivacyChoice
type State = { value: boolean | RtcPolicy; owner?: string }
type Base = Pick<Profile, 'hyperlinkAuditing' | 'preloadPages' | 'suggest' | 'rtcPolicy'>

export function validPrivacyChoice(input: PrivacyChoice | undefined): input is PrivacyChoice {
  if (!input || !Number.isFinite(input.grantedAt)) return false
  const values = input.values
  return (
    !!values &&
    typeof values === 'object' &&
    !Array.isArray(values) &&
    (input.searchControl === undefined || input.searchControl === true) &&
    (input.rtcControl === undefined || input.rtcControl === true) &&
    (input.searchControl === true || !Object.hasOwn(values, 'searchSuggestEnabled')) &&
    Object.keys(values).every((key) =>
      key === 'webRTCIPHandlingPolicy'
        ? input.rtcControl === true && isRtcPolicy(values[key])
        : isPrivacyKey(key) && typeof values[key] === 'boolean',
    )
  )
}

export function isPrivacyKey(key: unknown): key is PrivacyKey {
  return typeof key === 'string' && privacyKeys.some((k) => k === key)
}

function baseline(profile: Base, key: BooleanKey) {
  if (key === 'searchSuggestEnabled') return profile.suggest === true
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

// An extension can stop traffic. It cannot turn on traffic the user or
// another extension blocked. Ties belong to the most recent approval.
export function privacyState(profile: Base, layers: Controller[], key: PrivacyKey): State {
  if (key === 'webRTCIPHandlingPolicy') return rtcState(profile, layers)
  let newest: Controller | undefined
  for (const layer of layers) {
    const value = layer.values[key]
    if (value === undefined) continue
    if (
      !newest ||
      (newest.values[key] === true && !value) ||
      (newest.values[key] === value && newest.grantedAt <= layer.grantedAt)
    )
      newest = layer
  }
  const enabled = baseline(profile, key)
  if (!newest || (!enabled && newest.values[key])) return { value: enabled }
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

export function privacyEdit(action: 'get' | 'set' | 'clear', input: unknown, key?: PrivacyKey) {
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
    if (key === 'webRTCIPHandlingPolicy') {
      if (!isRtcPolicy(record.value)) throw Error('Expected a WebRTC IP handling policy.')
      return record.value
    }
    if (typeof record.value !== 'boolean') throw Error('Expected a boolean privacy setting.')
    return record.value
  }
  return undefined
}
