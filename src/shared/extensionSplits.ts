import type { ID, Page, PaneLabel, Position, Tab, Workspace } from './types'
import {
  addTab,
  bookmark,
  extractPage,
  findPage,
  listAt,
  locate,
  paneLabel,
  restorePaneLabel,
  retainPaneOpener,
  spaceById,
  tabById,
} from './workspace'
import { forgetVisit, lastActive } from './tabTimes'

type Action = 'join' | 'separate' | 'before' | 'after'
interface Participant {
  pageId: ID
  guestId: number
}
export interface SplitEdit {
  action: Action
  profileId: ID
  participants: Participant[]
  rows: ID[]
  labels: (PaneLabel | undefined)[]
  position: Position
}

function managed(tab: Tab) {
  return tab.sleeping || tab.pull || tab.originalPull || tab.savedPull || tab.calendar
}

// Chromium adjacency alone isn't enough. Two live tabs can sit on
// opposite sides of a sleeping row, a folder or even a Space boundary.
export function planSplit(
  data: Workspace,
  profileId: ID,
  action: Action,
  participants: Participant[],
): SplitEdit | undefined {
  const first = participants[0] && findPage(data, participants[0].pageId)?.tab
  if (!first || managed(first)) return
  const position = locate(data, first.id)
  if (
    !position ||
    position.zone === 'favorites' ||
    spaceById(data, position.spaceId).profileId !== profileId
  )
    return
  const rows = [first.id]
  if (action === 'separate') {
    // Don't detach a pane that the caller cannot see.
    if (
      participants.length < 2 ||
      first.pages.length !== participants.length ||
      first.pages.some((p, i) => p.id !== participants[i].pageId)
    )
      return
  } else {
    if (first.pages.length !== 1) return
    if (action === 'join') {
      if (participants.length !== 2) return
      const next = listAt(data, position)?.[position.index! + 1]
      const second = next && tabById(data, next)
      if (
        !second ||
        managed(second) ||
        second.todayGroup?.id !== first.todayGroup?.id ||
        second.pages.length !== 1 ||
        second.activePage !== participants[1].pageId
      )
        return
      rows.push(second.id)
    } else if (participants.length !== 1) return
  }
  const labels = rows.map((id) => paneLabel(tabById(data, id)!))
  return { action, profileId, participants, rows, labels, position }
}

// Recheck the plan in the renderer immediately before editing. The user
// can move, rename, close or regroup a tab while a request is in flight.
export function applySplit(data: Workspace, edit: SplitEdit, selected: ID | null, incoming?: Page) {
  const { action, profileId, participants, position, rows } = edit
  const live = planSplit(data, profileId, action, participants)
  if (
    !live ||
    live.rows.some(
      (id, i) =>
        id !== rows[i] ||
        live.labels[i]?.name !== edit.labels[i]?.name ||
        live.labels[i]?.icon !== edit.labels[i]?.icon,
    ) ||
    live.position.spaceId !== position.spaceId ||
    live.position.zone !== position.zone ||
    live.position.index !== position.index ||
    live.position.folderId !== position.folderId ||
    live.position.groupId !== position.groupId ||
    !!incoming !== (action === 'before' || action === 'after')
  )
    return
  const left = tabById(data, rows[0])!
  const space = spaceById(data, position.spaceId)
  let selection = selected
  if (action === 'separate') {
    // Do not change the active Space, promote background tabs in the
    // switcher or select each new row in turn while unpairing.
    const active = left.activePage
    const time = lastActive(data, left)
    for (let i = 1; i < participants.length; i++) {
      const page = extractPage(left, participants[i].pageId)!
      const tab = addTab(data, page, { ...position, index: position.index! + i }, false)
      restorePaneLabel(tab)
      tab.lastActive = time
      if (left.receivedAt) tab.receivedAt = left.receivedAt
      if (active === page.id) {
        if (space.activeId === left.id) space.activeId = tab.id
        if (selected === left.id) selection = tab.id
      }
    }
  } else {
    retainPaneOpener(data, left)
    if (left.name || left.icon) left.pages[0].pane = paneLabel(left)
    if (incoming) {
      if (action === 'before') {
        delete left.name
        delete left.icon
      }
      if (position.zone === 'pinned') incoming.home = bookmark(incoming)
      left.pages.splice(action === 'before' ? 0 : 1, 0, incoming)
    } else {
      const right = tabById(data, rows[1])!
      retainPaneOpener(data, right)
      if (right.name || right.icon) right.pages[0].pane = paneLabel(right)
      left.pages.push(right.pages[0])
      if (selected === right.id || (selected !== left.id && space.activeId === right.id))
        left.activePage = right.activePage
      if (space.activeId === right.id) space.activeId = left.id
      if (selected === right.id) selection = left.id
      left.lastActive = Math.max(lastActive(data, left), lastActive(data, right))
      if (right.receivedAt) left.receivedAt = Math.max(left.receivedAt ?? 0, right.receivedAt)
      if (!right.unread) delete left.unread
      listAt(data, position)!.splice(position.index! + 1, 1)
      forgetVisit(data, left.id)
      forgetVisit(data, right.id)
      delete data.items[right.id]
    }
    left.weights = [0.5, 0.5]
    left.axis = 'horizontal'
  }
  return { selection }
}
