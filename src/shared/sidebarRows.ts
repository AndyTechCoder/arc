import type { ID, TodayGroup, Workspace } from './types'
import { listedChildren, type FolderLayout } from './folderListing'

// Rows and Today group headings have the same 36 pt height and 5 pt
// separation. The divider, New Tab and instant search stay in the DOM.
export const sidebarPitch = 41
export const sidebarGap = 5
export const maximumFullList = 128

type Line = {
  id: ID
  parent: number
  depth: number
  end: number
  children: number
  heading?: TodayGroup
}
export function sidebarIndex(
  data: Workspace,
  pinned: readonly ID[],
  today: readonly ID[],
  layout: FolderLayout,
  active?: ID,
  surface: 'sidebar' | 'library' = 'sidebar',
) {
  const lines: Line[] = []
  const byID = new Map<ID, number>()
  function add(id: ID, parent = -1, depth = 0) {
    const item = data.items[id]
    if (!item) return
    const index = lines.length
    const line: Line = { id, parent, depth, end: index + 1, children: 0 }
    lines.push(line)
    byID.set(id, index)
    if (item.kind === 'folder') {
      const shown = listedChildren(data, item, layout, active)
      line.children = shown.length
      for (const child of shown) add(child, index, depth + 1)
      line.end = lines.length
    }
  }
  for (const id of pinned) add(id)
  const divider = lines.length
  let previous: ID | undefined
  for (const id of today) {
    const item = data.items[id]
    if (item?.kind !== 'tab') continue
    const heading = surface === 'library' ? undefined : item.todayGroup
    if (heading && previous !== heading.id)
      lines.push({ id, parent: -1, depth: 0, end: lines.length + 1, children: 0, heading })
    previous = heading?.id
    if (!heading || layout.foldedGroups?.[heading.id] !== true) add(id)
  }
  return { lines, byID, divider }
}

export type SidebarIndex = ReturnType<typeof sidebarIndex>
export type SidebarSlice =
  { line: Line; nested: SidebarSlice[] } | { from: number; count: number; first?: ID; last?: ID }

// Keep every ancestor of a visible, selected or interactive row. Each
// gap replaces siblings in exactly one flex column so the nested clip,
// folder animation, hit region, and total scroll height stay unchanged.
export function sidebarSlice(
  index: SidebarIndex,
  from: number,
  end: number,
  retain: Iterable<ID | null | undefined>,
) {
  const { lines, byID, divider } = index
  const keep = new Set<number>()
  function include(i: number) {
    while (i >= 0 && !keep.has(i)) {
      keep.add(i)
      i = lines[i].parent
    }
  }
  for (let i = Math.max(0, from); i < Math.min(lines.length, end); i++) include(i)
  for (const id of retain) if (id) include(byID.get(id) ?? -1)
  const selected = Array.from(keep).sort((a, b) => a - b)
  let cursor = 0

  function gap(from: number, until: number): SidebarSlice {
    const start = from + Number(!!lines[from].heading)
    const last = until - 1 - Number(!!lines[until - 1].heading)
    return {
      from,
      count: until - from,
      first: start < until ? lines[start].id : undefined,
      last: last >= from ? lines[last].id : undefined,
    }
  }
  function section(start: number, until: number) {
    const result: SidebarSlice[] = []
    while (cursor < selected.length && selected[cursor] < until) {
      const i = selected[cursor++]
      if (i > start) result.push(gap(start, i))
      const line = lines[i]
      result.push({ line, nested: line.children ? section(i + 1, line.end) : [] })
      start = line.end
    }
    if (start < until) result.push(gap(start, until))
    return result
  }
  return { pinned: section(0, divider), today: section(divider, lines.length) }
}
