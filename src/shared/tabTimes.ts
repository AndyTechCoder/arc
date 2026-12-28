import type { ID, Tab, Workspace } from './types'

// Cloning a large item table in both processes just to record a click can
// take several frames. Keep a bounded set of recent times in the same
// revision as the selection. Nothing about the guests or pages is cached.
const capacity = 128

export function lastActive(data: Workspace, tab: Tab) {
  const times = data.tabTimes
  return times && Object.hasOwn(times, tab.id) ? times[tab.id] : tab.lastActive
}

export function forgetVisit(data: Workspace, id: ID) {
  if (data.tabTimes && Object.hasOwn(data.tabTimes, id)) delete data.tabTimes[id]
}

export function recordVisit(data: Workspace, id: ID, now: number) {
  const times = data.tabTimes
  if (times && !Object.hasOwn(times, id) && Object.keys(times).length >= capacity) {
    for (const [key, time] of Object.entries(times)) {
      const row = data.items[key]
      if (row?.kind === 'tab') row.lastActive = time
    }
    data.tabTimes = {}
  }
  data.tabTimes ??= {}
  data.tabTimes[id] = now
}

export function validateTabTimes(data: Workspace) {
  const times = data?.tabTimes
  if (times === undefined) return
  if (
    !times ||
    typeof times !== 'object' ||
    Array.isArray(times) ||
    Object.keys(times).length > capacity ||
    Object.entries(times).some(
      ([id, t]) =>
        !id ||
        id in Object.prototype ||
        data.items?.[id]?.kind !== 'tab' ||
        !Number.isSafeInteger(t) ||
        t < 0,
    )
  )
    throw Error('Invalid tab visit times')
}

// Preserve identity across successive chunked saves of the same visit.
const stamped = new WeakMap<Tab, Tab>()
export function savedVisits(data: Workspace) {
  if (!data.tabTimes) return
  const rows = new Map<ID, Tab>()
  for (const [id, time] of Object.entries(data.tabTimes)) {
    const row = data.items[id]
    if (row?.kind !== 'tab' || row.lastActive === time) continue
    let copy = stamped.get(row)
    if (!copy || copy.lastActive !== time) {
      copy = { ...row, lastActive: time }
      if (Object.isFrozen(row)) stamped.set(row, Object.freeze(copy))
    }
    rows.set(id, copy)
  }
  return rows
}

// Keep files and backups readable by previous releases. Never update a
// tab in place on an immutable revision, including during an async save.
export function withTabTimes(data: Workspace): Workspace {
  if (!data.tabTimes) return data
  const { tabTimes, ...saved } = data
  const rows = savedVisits(data)
  if (rows?.size) {
    saved.items = { ...data.items }
    for (const [id, row] of rows) saved.items[id] = row
  }
  return saved
}
