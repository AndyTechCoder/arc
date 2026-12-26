import type { ID, Tab, Workspace } from './types'
import { findPage, tabById, tabsIn } from './workspace'

// The extension sees a separate index for each running pane. Like Chrome,
// selecting any pane in a split highlights the whole row. A parked Peek
// has its own page and must not also select its owner.
export function highlightedPages(
  data: Workspace,
  page: ID | undefined,
  row: Tab | undefined,
  multi: ID[],
) {
  const ids = new Set<ID>()
  if (page) {
    ids.add(page)
    if (row?.pages.some((p) => p.id === page)) for (const p of row.pages) ids.add(p.id)
  }
  for (const id of multi) for (const p of tabById(data, id)?.pages ?? []) ids.add(p.id)
  return [...ids]
}

// A Profile's Favorites can join a selection in any of its Spaces. Other
// pins and Today rows must all belong to one Space, including nested pins.
// Resolve again in the renderer in case the user moved a row in transit.
export function extensionHighlight(data: Workspace, pages: ID[], profileId: ID, preferredSpace: ID) {
  if (!pages.length) return
  const rows = new Set<ID>()
  for (const page of pages) {
    const item = findPage(data, page)
    if (!item) return
    rows.add(item.tab.id)
  }
  const ids = [...rows]
  const available = data.spaces.filter((s) => s.profileId === profileId)
  const preferred = available.find((s) => s.id === preferredSpace)
  const spaces = preferred ? [preferred, ...available.filter((s) => s !== preferred)] : available
  for (const space of spaces) {
    const members = new Set(tabsIn(data, space))
    if (ids.every((id) => members.has(id))) return { spaceId: space.id, ids, active: pages[0] }
  }
  return undefined
}
