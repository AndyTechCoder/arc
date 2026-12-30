import { hasPresentation, presentationFor, type RequestKind } from '../shared/requestPresentation'
import type { Profile } from '../shared/types'

// Session identity keeps windows of one Profile in sync while separating
// private windows. No URLs, site lists, timestamps or decisions go to disk.
const dismissed = new WeakMap<object, Partial<Record<RequestKind, number>>>()
const threshold = 3

export function quietRequest(session: object, profile: Profile | undefined, key: string) {
  if (!hasPresentation(key)) return false
  switch (presentationFor(profile, key)) {
    case 'quiet':
      return true
    case 'expand':
      return false
    case 'adaptive':
      return (dismissed.get(session)?.[key] ?? 0) >= threshold
  }
}

// Only count a choice made in the browser's own prompt, never a navigation,
// timeout, tab move or policy decision.
export function noteRequestChoice(session: object, key: string, allowed: boolean) {
  if (!hasPresentation(key)) return
  const counters = dismissed.get(session) ?? {}
  if (allowed) delete counters[key]
  else counters[key] = Math.min((counters[key] ?? 0) + 1, threshold)
  if (Object.keys(counters).length) dismissed.set(session, counters)
  else dismissed.delete(session)
}
