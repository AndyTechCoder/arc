import type { Profile } from './types'

export const privacyKeys = [
  'hyperlinkAuditingEnabled',
  'networkPredictionEnabled',
  'searchSuggestEnabled',
] as const
export type PrivacyKey = (typeof privacyKeys)[number]
export type PrivacyValues = Partial<Record<PrivacyKey, boolean>>
// Older approvals named only auditing and prediction. A missing flag
// must not silently expand what an extension can read or change.
export type PrivacyChoice = { grantedAt: number; values: PrivacyValues; searchControl?: true }
type Controller = { id: string } & PrivacyChoice
type State = { value: boolean; owner?: string }
type Base = Pick<Profile, 'hyperlinkAuditing' | 'preloadPages' | 'suggest'>

export function validPrivacyChoice(input: PrivacyChoice | undefined): input is PrivacyChoice {
  if (!input || !Number.isFinite(input.grantedAt)) return false
  const values = input.values
  return (
    !!values &&
    typeof values === 'object' &&
    !Array.isArray(values) &&
    (input.searchControl === undefined || input.searchControl === true) &&
    (input.searchControl === true || !Object.hasOwn(values, 'searchSuggestEnabled')) &&
    Object.keys(values).every((key) => isPrivacyKey(key) && typeof values[key] === 'boolean')
  )
}

export function isPrivacyKey(key: unknown): key is PrivacyKey {
  return typeof key === 'string' && privacyKeys.some((k) => k === key)
}

function baseline(profile: Base, key: PrivacyKey) {
  if (key === 'searchSuggestEnabled') return profile.suggest === true
  return key === 'hyperlinkAuditingEnabled'
    ? profile.hyperlinkAuditing !== false
    : profile.preloadPages === 'standard' || profile.preloadPages === 'extended'
}

// An extension can stop traffic. It cannot turn on traffic the user or
// another extension blocked. Ties belong to the most recent approval.
export function privacyState(profile: Base, layers: Controller[], key: PrivacyKey): State {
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

export function privacyEdit(action: 'get' | 'set' | 'clear', input: unknown) {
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
    if (typeof record.value !== 'boolean') throw Error('Expected a boolean privacy setting.')
    return record.value
  }
  return undefined
}
