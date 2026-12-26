import type { ID, Space, Workspace } from './types'
import { listedChildren, type FolderLayout } from './folderListing'
import { descendants, pinsCollapsed, profileFor, selectionContents, tabById, tabsIn } from './workspace'

export type RowSelection = { multi: ID[]; multiAnchor?: ID }

// Match the order in SpaceRows and Row. Closing a folder leaves the open
// tab visible underneath it, even when that tab is several levels deep.
function visiblePins(data: Workspace, space: Space, layout: FolderLayout, active?: ID) {
  function rows(ids: ID[], closed = false): ID[] {
    if (closed) return active && descendants(data, ids).includes(active) ? [active] : []
    return ids.flatMap((id) => {
      const item = data.items[id]
      if (!item) return []
      if (item.kind === 'tab') return [id]
      return [id, ...rows(listedChildren(data, item, layout, active))]
    })
  }
  return rows(space.pinned, pinsCollapsed(data, space, layout))
}

export function selectRow(
  data: Workspace,
  space: Space,
  layout: FolderLayout,
  active: ID | undefined,
  previous: RowSelection,
  clicked: ID,
  shift: boolean,
): RowSelection {
  const favorites = profileFor(data, space).favorites
  const pinned = descendants(data, space.pinned)
  const order = [...favorites, ...pinned, ...space.today]
  const selected = new Set(previous.multi)
  // The anchor never follows the sorted first row when a range grows up.
  let anchor = previous.multiAnchor && selected.has(previous.multiAnchor) ? previous.multiAnchor : active
  if (shift) {
    const rows = space.today.includes(clicked)
      ? space.today
      : favorites.includes(clicked)
        ? favorites
        : visiblePins(data, space, layout, active)
    const start = anchor ? rows.indexOf(anchor) : -1
    const end = rows.indexOf(clicked)
    if (start < 0 || end < 0) return { multi: previous.multi, multiAnchor: previous.multiAnchor }
    // Shrink or reverse the existing run around the anchor. A disjoint
    // selection made with Command stays put.
    for (let i = start - 1; i >= 0 && selected.has(rows[i]); --i) selected.delete(rows[i])
    for (let i = start + 1; i < rows.length && selected.has(rows[i]); ++i) selected.delete(rows[i])
    for (let i = Math.min(start, end); i <= Math.max(start, end); ++i) selected.add(rows[i])
  } else {
    if (!selected.size && active) selected.add(active)
    if (selected.has(clicked) && clicked !== active) {
      selected.delete(clicked)
      if (anchor === clicked) anchor = active
    } else {
      selected.add(clicked)
      anchor = clicked
    }
  }
  const multi = order.filter((id) => selected.has(id))
  if (!multi.length || (multi.length === 1 && multi[0] === active))
    return { multi: [], multiAnchor: undefined }
  return { multi, multiAnchor: anchor }
}

export function selectedPages(data: Workspace, ids: ID[]) {
  return selectionContents(data, ids).flatMap((id) => tabById(data, id)?.pages ?? [])
}

// Moving a folder into Today would dismantle it. On a mixed selection
// leave existing pins (including Favorites and nested tabs) in place.
export function selectionPins(data: Workspace, spaceId: ID, multi: ID[]) {
  const space = data.spaces.find((space) => space.id === spaceId)
  if (!multi.length || !space) return
  const tabs = new Set(tabsIn(data, space))
  if (!multi.every((id) => tabs.has(id))) return
  const today = new Set(space.today)
  const ids = multi.filter((id) => today.has(id))
  return ids.length ? { action: 'pin' as const, ids } : { action: 'unpin' as const, ids: multi }
}
