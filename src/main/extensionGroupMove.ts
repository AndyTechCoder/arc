import type { Session } from 'electron'
import { planGroup, sameGroup } from '../shared/extensionGroups'
import { tabById } from '../shared/workspace'
import { extensionHost } from './extensionHost'
import { listedGroups, transferGroup, type ListedGroup } from './extensionGroupIndex'
import { extensionInsertion, extensionRows } from './extensionTabs'
import { moveLiveTabs } from './liveTabs'
import { send, type WindowContext } from './windows'

const middle = 'Cannot move the group to an index that is in the middle of another group.'

// Chrome indexes the strip *after* taking the group out. A live split
// still contributes a separate position for each of its tabs.
export function groupMoveOrder(ses: Session, target: WindowContext, id: number, index: number) {
  if (!Number.isSafeInteger(index) || index < -1) throw Error('Invalid group position.')
  const rows = extensionRows(ses, target)
  const received = rows.filter((row) => row.groupId !== id)
  const before = received[index - 1],
    after = received[index]
  if (after?.pinned)
    throw Error('Cannot move the group to an index that is in the middle of pinned tabs.')
  if ((before?.groupId ?? -1) !== -1 && before?.groupId === after?.groupId) throw Error(middle)
  return rows.map((row) => row.pageId)
}

export function moveGroupToWindow(
  ses: Session,
  entry: ListedGroup,
  target: WindowContext,
  index: number,
) {
  const { context, group, spaceId, info } = entry
  const data = context.store.data
  const from = data.spaces.find((s) => s.id === spaceId)
  const to = target.store.data.spaces.find((s) => s.id === target.state.spaceId)
  if (
    !from ||
    !to ||
    from.id !== context.state.spaceId ||
    !from.profileId ||
    from.profileId !== to.profileId
  )
    throw Error('Choose a window in the same Profile.')
  const members = planGroup(data, from, { action: 'Edit Tab Group', group })
  if (!members || !sameGroup(members.old, group)) throw Error('The tab group changed.')

  // An Arc row can contain a whole split. A partially sleeping group or
  // a group shared by two windows must never move just the live subset.
  const source = extensionRows(ses, context)
  const tabs = source.filter((t) => t.groupId === info.id)
  const pages = new Set(tabs.map((t) => t.pageId))
  if (!members.rows.every((id) => tabById(data, id)!.pages.every((p) => pages.has(p.id))))
    throw Error('Open every tab in the group in this window before moving it.')
  const position =
    index === -1 ? to.today.length : extensionInsertion(target, ses, from.profileId, false, index)
  if (position === undefined) throw Error('Invalid group position.')
  const adjacent = (delta: number) =>
    tabById(target.store.data, to.today[position + delta])?.todayGroup?.id
  const preceding = adjacent(-1)
  if (preceding && preceding !== group.id && preceding === adjacent(0)) throw Error(middle)

  const current = extensionHost(ses)?.ctx?.store.getActiveTabFromWindow(context.window)
  const activePage = tabs.find((t) => t.guest === current)?.pageId
  const active = members.rows.find((id) => tabById(data, id)!.pages.some((p) => p.id === activePage))
  const fallback =
    active &&
    source
      .filter((t) => !pages.has(t.pageId) && t.position?.spaceId === spaceId)
      .sort((a, b) => b.lastAccessed - a.lastAccessed)[0]
  if (
    !transferGroup(ses, entry, target, () =>
      moveLiveTabs(
        members.rows.map((id) => ({ source: context, id })),
        target,
        from.profileId,
        position,
        {
          group,
          collapsed: info.collapsed,
          active,
        },
      ),
    )
  )
    throw Error('Only live Today groups can move between windows in the same Profile.')
  if (fallback) send(context, 'selectGuest', fallback.guest.id)
  const moved = Array.from(listedGroups(ses, target)).find((g) => g.info.id === info.id)
  if (!moved) throw Error('The tab group changed.')
  return moved.info
}
