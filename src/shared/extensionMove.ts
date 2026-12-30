import { isDraft, original } from 'immer'
import type { ID, Position, TodayGroup, Workspace } from './types'
import { sameGroup } from './extensionGroups'
import { listAt, locate, spaceById, tabById } from './workspace'

interface Parent {
  position: Position
  initial: ID[]
  rows: ID[]
  live: ID[]
}

// Walk the active Profile once per request. A 30,000-row workspace may
// have only a handful of live tabs. Only those contribute to API indices.
function indexRows(data: Workspace, ordered: ID[], profileId: ID, preferredSpace: ID) {
  const remaining = new Set(ordered)
  const sizes = new Map<ID, number>()
  const byPage = new Map<ID, { id: ID; parent: Parent; documents: ID[] }>()
  function visit(initial: ID[], position: Position): number {
    const parent: Parent = { position, initial, rows: initial, live: [] }
    let total = 0
    for (const id of initial) {
      if (!remaining.size) break
      const item = data.items[id]
      if (!item) continue
      let length = 0
      if (item.kind === 'folder') length = visit(item.children, { ...position, folderId: id })
      else {
        const documents: ID[] = []
        for (const page of item.pages) if (remaining.delete(page.id)) documents.push(page.id)
        length = documents.length
        for (const page of documents) byPage.set(page, { id, parent, documents })
      }
      if (length) {
        sizes.set(id, length)
        parent.live.push(id)
        total += length
      }
    }
    return total
  }
  const profile = data.profiles.find((p) => p.id === profileId)
  const spaces = data.spaces.filter((s) => s.profileId === profileId)
  if (profile && spaces.length) {
    const space = spaces.find((s) => s.id === preferredSpace) ?? spaces[0]
    visit(profile.favorites, { spaceId: space.id, zone: 'favorites' })
    for (const { id, pinned, today } of spaces) {
      visit(pinned, { spaceId: id, zone: 'pinned' })
      visit(today, { spaceId: id, zone: 'today' })
    }
  }
  return { byPage, sizes }
}

interface ListChange {
  position: Position
  start: number
  before: ID[]
  after: ID[]
  groups?: (ID | undefined)[]
}
interface GroupChange {
  id: ID
  before?: TodayGroup
  after?: TodayGroup
}
export interface MoveSequence {
  ids: ID[]
  steps: { pageId: ID; fromIndex: number; toIndex: number; group?: ID | null }[]
}
export type MovedRows = ID[] | MoveSequence
export interface ExtensionMove {
  profileId: ID
  lists: ListChange[]
  groups: GroupChange[]
  moved: MoveSequence
}

// Chromium places the next requested tab one slot after the actual index
// reached by the previous one. An earlier tab may shift again. Simulate
// those steps here, but publish one sidebar edit so a single Undo works.
export function extensionMove(
  data: Workspace,
  ordered: ID[],
  pages: ID[],
  index: number,
  profileId: ID,
  preferredSpace: ID,
) {
  if (!Number.isSafeInteger(index) || index < -1 || !pages.length) return
  const { byPage, sizes } = indexRows(data, ordered, profileId, preferredSpace)
  const order = ordered.slice()
  const lists = new Set<Parent>()
  const changes = new Map<ID, GroupChange>()
  const moving = new Set<ID>()
  const steps: MoveSequence['steps'] = []
  const results: { index: number; group?: ID }[] = []

  function group(id: ID) {
    const changed = changes.get(id)
    return changed ? changed.after : tabById(data, id)?.todayGroup
  }

  for (const pageId of pages) {
    const row = byPage.get(pageId)
    if (!row) return
    const { parent, id, documents } = row
    const from = order.indexOf(documents[0])
    if (from < 0 || documents.some((id, i) => order[from + i] !== id)) return

    // A folder and a split are indivisible in the containing list. A
    // request naming two panes still moves the split as one row.
    if (documents.length === 1 || !moving.has(id)) {
      const { live } = parent
      const origin = live.indexOf(id)
      let to = from
      for (let i = 0; i < origin; i++) to -= sizes.get(live[i])!
      live.splice(origin, 1)
      // Stay in the original folder, Space and section, even when the
      // request names an index in a different one.
      let offset = 0
      const limit = index < 0 ? order.length : index
      while (offset < live.length && to + sizes.get(live[offset])! <= limit)
        to += sizes.get(live[offset++])!
      if (to !== from) {
        if (!lists.has(parent)) {
          parent.rows = parent.initial.slice()
          lists.add(parent)
        }
        const rows = parent.rows
        const at = rows.indexOf(id)
        const old = group(id)
        const alone = old && group(rows[at - 1])?.id !== old.id && group(rows[at + 1])?.id !== old.id
        rows.splice(at, 1)
        // Cross only the live rows needed to reach the new index. Put a
        // rightward move just past its new left neighbor, or a leftward
        // one just before its right neighbor. This preserves sleeping
        // rows at the ends and in the gap between two visible documents.
        let dest = to > from ? rows.indexOf(live[offset - 1]) + 1 : rows.indexOf(live[offset])
        const preceding = group(rows[dest - 1]),
          following = group(rows[dest])
        if (preceding && preceding.id === following?.id && preceding.id !== old?.id) {
          if (group(live[offset - 1])?.id !== preceding.id) {
            while (dest > 0 && group(rows[dest - 1])?.id === preceding.id) dest--
          } else if (group(live[offset])?.id !== preceding.id) {
            while (dest < rows.length && group(rows[dest])?.id === preceding.id) dest++
          }
        }
        const left = group(rows[dest - 1]),
          right = group(rows[dest])
        // Dropping inside a group joins it. At a boundary keep the
        // original group only if adjacent or moving its sole member.
        const next =
          left && left.id === right?.id
            ? left
            : old && (alone || old.id === left?.id || old.id === right?.id)
              ? old
              : undefined
        const membershipChanged = !sameGroup(old, next)
        if (membershipChanged)
          changes.set(id, { id, before: tabById(data, id)?.todayGroup, after: next })
        rows.splice(dest, 0, id)
        order.splice(from, documents.length)
        order.splice(to, 0, ...documents)
        documents.forEach((pageId, i) =>
          steps.push({
            pageId,
            fromIndex: from + i,
            toIndex: to + i,
            ...(membershipChanged && { group: next?.id ?? null }),
          }),
        )
      }
      live.splice(offset, 0, id)
      moving.add(id)
      index = to + documents.length
    }
    results.push({ index: order.indexOf(pageId), group: group(id)?.id })
  }
  for (const [id, change] of changes) if (sameGroup(change.before, change.after)) changes.delete(id)
  const edits: ListChange[] = []
  for (const { initial, position, rows } of lists) {
    let start = 0,
      end = rows.length
    const untouched = (i: number) => initial[i] === rows[i] && !changes.has(initial[i])
    while (start < end && untouched(start)) start++
    if (start === end) continue
    while (end > start && untouched(end - 1)) end--
    // Check both neighbors too, in case a header moved across the gap.
    start = Math.max(0, start - 1)
    end = Math.min(rows.length, end + 1)
    const before = initial.slice(start, end)
    edits.push({
      position,
      start,
      before,
      after: rows.slice(start, end),
      groups:
        position.zone === 'today' ? before.map((id) => tabById(data, id)?.todayGroup?.id) : undefined,
    })
  }
  const move: ExtensionMove = {
    profileId,
    lists: edits,
    groups: [...changes.values()],
    moved: { ids: [...moving], steps },
  }
  return { move, results }
}

// Resolve every affected list before writing any. A concurrent sidebar
// edit should never cause the request to move another row or Profile.
export function applyExtensionMove(data: Workspace, move: ExtensionMove) {
  // This is the first operation of a new organize transaction. Inspect
  // its immutable input to avoid drafting every sleeping tab in a range.
  const base = isDraft(data) ? original(data)! : data
  const headers = new Map<ID, TodayGroup>()
  for (const { position, start, before, groups } of move.lists) {
    const { spaceId, folderId } = position
    if (!base.spaces.some((s) => s.id === spaceId && s.profileId === move.profileId)) return false
    if (folderId && locate(base, folderId, spaceId)?.spaceId !== spaceId) return false
    const list = listAt(base, position)
    if (!list) return false
    for (let i = 0; i < before.length; i++) {
      const id = before[i]
      if (list[start + i] !== id) return false
      if (groups) {
        const header = tabById(base, id)?.todayGroup
        if (header?.id !== groups[i]) return false
        if (header) headers.set(header.id, header)
      }
    }
  }
  for (const { id, before, after } of move.groups) {
    const tab = tabById(base, id)
    if (!tab || !sameGroup(tab.todayGroup, before)) return false
    if (after && !sameGroup(headers.get(after.id), after)) return false
  }
  for (const { position, start, after, before } of move.lists) {
    // Changing most of a long array cell by cell would generate thousands
    // of patches for every window, and the same number for Undo. Keep
    // small changes local and replace the list when the edit is dense.
    const source = listAt(base, position)!
    let changed = 0
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++
    if (
      isDraft(data) &&
      position.zone !== 'favorites' &&
      changed >= 128 &&
      changed * 2 >= source.length
    ) {
      const next = source.slice()
      for (let i = 0; i < after.length; i++) next[start + i] = after[i]
      if (position.folderId) {
        const folder = data.items[position.folderId]
        if (folder.kind === 'folder') folder.children = next
      } else spaceById(data, position.spaceId)[position.zone] = next
    } else if (changed) {
      const list = listAt(data, position)!
      for (let i = 0; i < after.length; i++) if (before[i] !== after[i]) list[start + i] = after[i]
    }
  }
  for (const { id, after } of move.groups) {
    const tab = tabById(data, id)!
    if (after) tab.todayGroup = { ...after }
    else delete tab.todayGroup
  }
  return true
}
