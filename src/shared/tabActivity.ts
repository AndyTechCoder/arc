import type { ID } from './types'

// Keep switches in this window only, independently of the keyboard
// switcher's most-recent-first order. No URL or title is retained.
export interface TabActivity {
  profileId: ID
  id: ID
  times: number[]
}

const maxTabs = 80

// The switch creates fresh local tab IDs, so none can overlap live entries.
export function latestActivity(activity: TabActivity[]) {
  return activity.sort((a, b) => b.times[0] - a.times[0]).slice(0, maxTabs)
}

export function recordSwitch(activity: TabActivity[], profileId: ID, id: ID, now: number) {
  const index = activity.findIndex((row) => row.id === id && row.profileId === profileId)
  const times = index < 0 ? [] : activity.splice(index, 1)[0].times.slice(0, 9)
  activity.unshift({ profileId, id, times: [now, ...times] })
  if (activity.length > maxTabs) activity.length = maxTabs
}

// Only break close matches. Never create a result, change the text index,
// or outrank a choice the user has made for this exact query.
export function switchWeights(activity: TabActivity[], profileId: ID, now: number) {
  const weights = new Map<ID, number>()
  for (const entry of activity) {
    if (entry.profileId !== profileId) continue
    const age = (time: number) => Math.max(0, now - time) / 60_000
    const count = entry.times.reduce((sum, t) => sum + 2 ** (-age(t) / 60), 0)
    weights.set(entry.id, 1.5 * 2 ** (-age(entry.times[0]) / 3) + Math.log2(1 + count))
  }
  return weights
}

// An exact pane can have a more recent navigation than its siblings.
// Keep only IDs for this query. No web address or timestamp leaves the
// window, and closing or unloading a guest also drops this signal.
export function recentlyNavigated(
  pages: Readonly<
    Record<ID, { profileId: ID; lastNavigation?: number; elsewhere?: boolean; error?: unknown }>
  >,
  profileId: ID,
  now: number,
) {
  const ids = new Set<ID>()
  for (const id of Object.keys(pages)) {
    const { profileId: owner, lastNavigation, elsewhere, error } = pages[id]
    if (owner !== profileId || elsewhere || error || !lastNavigation) continue
    const age = now - lastNavigation
    if (age >= 0 && age < 3_600_000) ids.add(id)
  }
  return ids
}
