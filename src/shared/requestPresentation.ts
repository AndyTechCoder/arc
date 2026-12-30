import type { Profile } from './types'

export const requestKinds = ['notifications', 'geolocation'] as const
export type RequestKind = (typeof requestKinds)[number]
export type Presentation = 'quiet' | 'adaptive' | 'expand'
export type RequestPresentation = Partial<Record<RequestKind, Exclude<Presentation, 'adaptive'>>>

export function hasPresentation(key: string): key is RequestKind {
  return key === 'notifications' || key === 'geolocation'
}

export function presentationFor(p: Profile | undefined, key: RequestKind): Presentation {
  const value = p?.requestPresentation?.[key]
  return value === 'quiet' || value === 'expand' ? value : 'adaptive'
}

export function changePresentation(profile: Profile, key: RequestKind, value: Presentation) {
  if (value !== 'adaptive') (profile.requestPresentation ??= {})[key] = value
  else if (profile.requestPresentation) {
    delete profile.requestPresentation[key]
    if (!Object.keys(profile.requestPresentation).length) delete profile.requestPresentation
  }
}

// Chromium uses two independent boolean preferences per permission.
// Both true is inconsistent. An absent pair uses the adaptive default.
export function readPresentation(quiet: unknown, prediction: unknown): Presentation | undefined {
  if (
    (quiet !== undefined && typeof quiet !== 'boolean') ||
    (prediction !== undefined && typeof prediction !== 'boolean') ||
    (quiet && prediction)
  )
    return
  if (quiet) return 'quiet'
  if (prediction === false) return 'expand'
  return 'adaptive'
}
