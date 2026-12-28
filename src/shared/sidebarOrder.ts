import type { Patch } from 'immer'
import type { ID, Tab, Workspace } from './types'

// Only these edits preserve row order, folder paths, group headings,
// Profile ownership and the position of every pane. Never retain a link
// to the previous snapshot, just an identity for this particular order.
const orders = new WeakMap<Workspace, object>()

export function sidebarOrder(data: Workspace) {
  if (!Object.isFrozen(data)) return {}
  let order = orders.get(data)
  if (!order) orders.set(data, (order = {}))
  return order
}

// Use the complete list of patches from a committed transaction. New
// tabs, moves, restores, bulk edits and unknown paths start fresh.
export function shareSidebarOrder(before: Workspace, after: Workspace, changes: readonly Patch[]) {
  if (
    !Object.isFrozen(before) ||
    !Object.isFrozen(after) ||
    !changes.length ||
    changes.length > 128 ||
    orders.has(after)
  )
    return
  const tabs = new Map<ID, Tab>()
  for (const { path } of changes) {
    const [key, id, field] = path
    if (key === 'tabTimes') continue
    if (key === 'lastSpaceId' && path.length === 1) continue
    if (key === 'spaces' && typeof id === 'number' && field === 'activeId' && path.length === 3) continue
    if (key !== 'items' || typeof id !== 'string' || path.length < 3) return
    if (tabs.has(id)) continue
    const a = before.items[id],
      b = after.items[id]
    if (
      a?.kind !== 'tab' ||
      b?.kind !== 'tab' ||
      a.id !== b.id ||
      a.todayGroup !== b.todayGroup ||
      a.pages.length !== b.pages.length ||
      a.pages.some((page, i) => page.id !== b.pages[i].id)
    )
      return
    tabs.set(id, b)
  }
  orders.set(after, sidebarOrder(before))
  return tabs
}
