import type { ID, Position, Workspace } from './types'
import { findPage, listAt, locate, tabById } from './workspace'

// Chrome counts live documents. Arc also has sleeping rows, folders and
// split rows containing several of those documents. Resolve a flat index
// back to the original parent before changing the sidebar.
export interface ExtensionMove {
  ids: ID[]
  destination: Position
}

export function extensionMove(
  data: Workspace,
  ordered: ID[],
  pages: ID[],
  index: number,
  profileId: ID,
  preferredSpace: ID,
): ExtensionMove | undefined {
  if (!Number.isSafeInteger(index) || index < -1 || !pages.length) return
  const live = new Set(ordered)
  const moving = new Set<ID>()
  for (const id of pages) {
    const row = live.has(id) && findPage(data, id)
    if (!row) return
    moving.add(row.tab.id)
  }
  const ids = [...moving]
  const pos = locate(data, ids[0], preferredSpace)
  if (
    !pos ||
    pos.index === undefined ||
    !data.spaces.some((s) => s.id === pos.spaceId && s.profileId === profileId)
  )
    return
  const rows = listAt(data, pos)
  if (!rows) return
  const inParent = new Set(rows)
  if (!ids.every((id) => inParent.has(id))) return

  // Keep a Today group contiguous. A request to its left or right can
  // move an item only as far as the group's own leading or trailing edge.
  const group = (i: number) => tabById(data, rows[i])?.todayGroup?.id
  let start = 0,
    end = rows.length
  if (pos.groupId) {
    start = pos.index
    end = pos.index + 1
    while (start > 0 && group(start - 1) === pos.groupId) start--
    while (end < rows.length && group(end) === pos.groupId) end++
    const inside = new Set(rows.slice(start, end))
    if (!ids.every((id) => inside.has(id))) return
  } else if (ids.some((id) => tabById(data, id)?.todayGroup)) return

  const removed = new Set<ID>()
  for (const id of ids) for (const page of tabById(data, id)!.pages) removed.add(page.id)
  // Target indexes refer to the order after removing the requested
  // documents. If an index lands in a nested row, insert before it.
  const before = new Set(
    ordered.filter((page) => !removed.has(page)).slice(index < 0 ? ordered.length : index),
  )
  function contains(id: ID, visible: Set<ID>): boolean {
    const item = data.items[id]
    return (
      !!item &&
      (item.kind === 'folder'
        ? item.children.some((id) => contains(id, visible))
        : item.pages.some((p) => visible.has(p.id)))
    )
  }
  let at = start
  while (at < end && !contains(rows[at], before)) at++
  if (!pos.groupId && at < end) {
    const adjacent = group(at)
    if (adjacent) while (at > start && group(at - 1) === adjacent) at--
  }
  if (ids.length === 1) {
    // If only sleeping rows would change places, the extension already
    // sees its requested order. Keep the actual sidebar untouched.
    const crossed = at > pos.index ? rows.slice(pos.index + 1, at) : rows.slice(at, pos.index)
    if (!crossed.some((id) => contains(id, live))) at = pos.index
  }
  return { ids, destination: { ...pos, index: at } }
}
