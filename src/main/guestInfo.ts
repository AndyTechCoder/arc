import type { WebContents } from 'electron'
import type { Requests } from '../shared/bridge'

// A page keeps its launch identity during a native handoff. Its active
// and visible flags are specific to its current window.
export type Launch = Requests['prepareGuest'][0]
export const launches = new WeakMap<WebContents, Launch>()
export const guestPreferences = new Map<number, Requests['guestInfo'][0]>()

export function taskDocument(guest: WebContents) {
  const source = launches.get(guest)
  if (!source) return
  const state = guestPreferences.get(guest.id)
  return { pageId: source.pageId, profileId: source.profileId, active: !!state?.active && state.visible }
}
