import type { WindowLayout } from './bridge'
import { setGroupFolded } from './folderListing'
import { groupColor } from './groupColors'
import type { ID, Space, TodayGroup, Workspace } from './types'
import { tabById } from './workspace'

export type GroupRequest =
  | { action: 'Group Tabs'; rows: ID[]; group: TodayGroup; create: boolean }
  | { action: 'Ungroup Tabs'; rows: ID[] }
  | { action: 'Edit Tab Group'; group: TodayGroup; folded?: boolean }
  | { action: 'Move Tab Group'; group: TodayGroup; index: number; ordered: ID[] }

export interface GroupEdit {
  label: GroupRequest['action']
  profileId: ID
  spaceId: ID
  rows: ID[]
  prior: (ID | undefined)[]
  target?: TodayGroup
  old?: TodayGroup
  members: ID[]
  order?: { start: number; before: ID[]; after: ID[] }
  folded?: boolean
}

export function sameGroup(a?: TodayGroup, b?: TodayGroup) {
  return a?.id === b?.id && a?.title === b?.title && a?.color === b?.color && a?.unnamed === b?.unnamed
}

export function changesToGroup(value: unknown, previous: TodayGroup) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid tab group settings.')
  const { color, collapsed, title } = value as chrome.tabGroups.UpdateProperties
  if (
    (color !== undefined && !groupColor(color)) ||
    (collapsed !== undefined && typeof collapsed !== 'boolean') ||
    (title !== undefined &&
      (typeof title !== 'string' ||
        title.length > 160 ||
        /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(title)))
  )
    throw Error('Invalid tab group settings.')
  const group = { ...previous }
  if (title !== undefined) {
    group.title = title.trim() || 'Tab Group'
    if (title.trim()) delete group.unnamed
    else group.unnamed = true
  }
  if (color !== undefined) group.color = color
  return { group, folded: collapsed }
}

// A split is one sidebar row. The extension sees a separate index for
// each live pane, so resolve insertion points *after* taking the whole
// group out, then snap an index inside a neighboring header to its start.
export function planGroup(data: Workspace, space: Space, input: GroupRequest): GroupEdit | undefined {
  const list = space.today
  const at = (id: ID) => tabById(data, id)?.todayGroup
  const target = 'group' in input ? input.group : undefined
  const current = target ? list.filter((id) => at(id)?.id === target.id) : []
  const old = current.length ? at(current[0]) : undefined
  if (target) {
    if (input.action === 'Group Tabs' && input.create) {
      if (current.length) return
    } else if (
      !old ||
      list.indexOf(current[0]) + current.length - 1 !== list.lastIndexOf(current.at(-1)!) ||
      current.some((id) => !sameGroup(old, at(id)))
    )
      return
  }
  const picked = new Set('rows' in input ? input.rows : current)
  const rows = list.filter((id) => picked.has(id))
  if (!rows.length || picked.size !== rows.length) return
  const plan: GroupEdit = {
    label: input.action,
    profileId: space.profileId,
    spaceId: space.id,
    rows,
    prior: rows.map((id) => at(id)?.id),
    target,
    members: current,
    old,
  }
  if (input.action === 'Edit Tab Group') {
    plan.folded = input.folded
    return plan
  }
  let after: ID[] = []
  if (input.action === 'Ungroup Tabs') {
    // Chromium divides the group by its visual children. A split is one
    // child, and an odd group's middle tab leaves through the right edge.
    let start = 0
    while (start < list.length) {
      const key = at(list[start])?.id
      if (!key) {
        after.push(list[start++])
        continue
      }
      let end = start + 1
      while (end < list.length && at(list[end])?.id === key) end++
      const middle = start + Math.floor((end - start) / 2)
      for (let i = start; i < middle; i++) if (picked.has(list[i])) after.push(list[i])
      for (let i = start; i < end; i++) if (!picked.has(list[i])) after.push(list[i])
      for (let i = middle; i < end; i++) if (picked.has(list[i])) after.push(list[i])
      start = end
    }
  } else {
    const already = new Set(current)
    const keep = list.filter((id) => !picked.has(id) && !already.has(id))
    const anchor = old ? current[0] : rows[0]
    let offset = 0
    if (input.action === 'Move Tab Group') {
      if (!Number.isSafeInteger(input.index) || input.index < -1) return
      const moving = new Set(rows.flatMap((id) => tabById(data, id)!.pages.map((page) => page.id)))
      const before = new Set(
        input.ordered
          .filter((id) => !moving.has(id))
          .slice(input.index < 0 ? input.ordered.length : input.index),
      )
      while (
        offset < keep.length &&
        !tabById(data, keep[offset])!.pages.some((page) => before.has(page.id))
      )
        offset++
    } else {
      // A new header cannot split the first tab's previous group. Put
      // the new block immediately after the rest of that group.
      let start = list.indexOf(anchor)
      const previous = !old && at(anchor)?.id
      if (previous) while (start < list.length && at(list[start])?.id === previous) start++
      for (let i = 0; i < start; i++) {
        if (!picked.has(list[i]) && !already.has(list[i])) offset++
      }
    }
    const neighbor = at(keep[offset])
    if (neighbor) while (offset > 0 && at(keep[offset - 1])?.id === neighbor.id) offset--
    // Members added on the left stay on the left, in sidebar order.
    const members = list.filter((id) => picked.has(id) || already.has(id))
    after = keep.slice(0, offset).concat(members, keep.slice(offset))
  }
  let start = 0,
    end = list.length
  while (start < end && list[start] === after[start]) start++
  while (end > start && list[end - 1] === after[end - 1]) end--
  if (end > start) plan.order = { start, before: list.slice(start, end), after: after.slice(start, end) }
  return plan
}

// A renderer may have received a drag, pin or rename since the request.
// Never replace an unrelated row when replaying a planned order.
export function applyGroup(data: Workspace, layout: WindowLayout, edit: GroupEdit) {
  const { target, rows, order } = edit
  const space = data.spaces.find((s) => s.id === edit.spaceId && s.profileId === edit.profileId)
  if (!space) return false
  const here = new Set(space.today)
  if (rows.some((id, i) => !here.has(id) || tabById(data, id)?.todayGroup?.id !== edit.prior[i]))
    return false
  if (order && order.before.some((id, i) => space.today[order.start + i] !== id)) return false
  if (target) {
    const members = space.today.filter((id) => tabById(data, id)?.todayGroup?.id === target.id)
    if (
      edit.members.length !== members.length ||
      members.some(
        (id, i) => edit.members[i] !== id || !sameGroup(tabById(data, id)?.todayGroup, edit.old),
      )
    )
      return false
  }
  if (order) for (const [offset, id] of order.after.entries()) space.today[order.start + offset] = id
  for (const id of rows) {
    const tab = tabById(data, id)!
    if (!target) delete tab.todayGroup
    else if (!sameGroup(target, tab.todayGroup)) tab.todayGroup = { ...target }
  }
  if (target && edit.folded !== undefined) setGroupFolded(layout, target.id, edit.folded)
  return true
}

// Chromium's base::MatchPattern treats "?" as zero or one code point.
// Use a bounded table, never convert a caller's pattern into a RegExp.
export function groupTitleMatches(title: string, pattern: string) {
  if (pattern === '*' || (pattern === title && !/[\\]/.test(pattern))) return true
  if (!/[\\*?]/.test(pattern)) return false
  const chars = Array.from(title),
    tokens = Array.from(pattern)
  const fits = new Uint8Array(chars.length + 1)
  fits[0] = 1
  for (let i = 0; i < tokens.length; i++) {
    const k = tokens[i]
    if (k === '*') {
      for (let j = 1; j <= chars.length; j++) fits[j] |= fits[j - 1]
    } else if (k === '?') {
      for (let j = chars.length; j > 0; j--) fits[j] |= fits[j - 1]
    } else {
      const literal = k === '\\' ? tokens[++i] : k
      for (let j = chars.length; j > 0; j--) fits[j] = chars[j - 1] === literal ? fits[j - 1] : 0
      fits[0] = 0
    }
  }
  return !!fits[chars.length]
}
