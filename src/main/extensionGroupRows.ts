import type { Session } from 'electron'
import type { TodayGroup } from '../shared/types'
import { tabById } from '../shared/workspace'
import { extensionHost } from './extensionHost'
import { listedGroups, type ListedGroup } from './extensionGroupIndex'
import { extensionRows, gatheringTabs } from './extensionTabs'
import { moveLiveTabs } from './liveTabs'
import { send, type WindowContext } from './windows'

type Row = ReturnType<typeof extensionRows>[number]

// Resolve all public tab IDs in this session before making any change.
// Chrome deduplicates repeated handles. Two panes of a split also
// correspond to one Arc row, even when only one was requested.
export function groupRows(
  ses: Session,
  contexts: WindowContext[],
  ids: unknown,
  action: 'group' | 'ungroup' | 'move' = 'group',
) {
  const requested = new Set(Array.isArray(ids) ? ids : [ids])
  if (!requested.size || !extensionHost(ses)?.ctx?.store) throw Error('Invalid group selection.')
  const found = new Map<number, Row>()
  for (const context of contexts)
    for (const row of extensionRows(ses, context))
      if (requested.has(row.guest.id)) found.set(row.guest.id, row)
  const seen = new Set<string>()
  const rows = []
  for (const value of requested) {
    if (!Number.isSafeInteger(value)) throw Error('Invalid group selection.')
    const row = found.get(value)
    if (!row) throw Error('No tab with id: ' + value + '.')
    if (action === 'ungroup' && (row.pinned || (row.groupId ?? -1) < 0)) continue
    const { guest, profileId, position, context: source } = row
    const data = source.store.data
    const space = data.spaces.find((s) => s.id === position?.spaceId && s.profileId === profileId)
    if (!position || !space || row.pinned) throw Error('Choose live Today tabs to ' + action + '.')
    const id = space.today[position.index]
    const tab = tabById(data, id)
    if (!tab?.pages.some((p) => p.id === row.pageId)) throw Error('The tab moved.')
    if (seen.has(id)) continue
    seen.add(id)
    rows.push({ source, guest, id, spaceId: space.id, profileId })
  }
  return rows
}

type Selection = ReturnType<typeof groupRows>

export function sameSpace(rows: Selection) {
  const { source: context, guest, spaceId } = rows[0]
  if (rows.some((r) => r.source !== context || r.spaceId !== spaceId))
    throw Error('Choose live Today tabs from a single Space and window.')
  return { context, guest, spaceId, rows: rows.map((r) => r.id) }
}

export function gatherGroup(
  ses: Session,
  target: WindowContext,
  rows: Selection,
  group: TodayGroup,
  existing?: ListedGroup,
) {
  const space = target.store.data.spaces.find((s) => s.id === target.state.spaceId)
  if (!space || rows.some((r) => r.profileId !== space.profileId))
    throw Error('Choose a window in the same Profile.')
  if (
    (existing && existing.spaceId !== space.id) ||
    rows.some((r) => r.spaceId !== r.source.state.spaceId)
  )
    throw Error('Choose live Today tabs in the visible Spaces.')
  const incoming = rows.filter((r) => r.source !== target)
  const local = rows.filter((r) => r.source === target).map((r) => r.id)
  const leaving = new Map<WindowContext, Set<string>>()
  for (const { source, id } of incoming) {
    const pages = leaving.get(source) ?? new Set<string>()
    for (const page of tabById(source.store.data, id)!.pages) pages.add(page.id)
    leaving.set(source, pages)
  }
  const fallback: Row[] = []
  for (const [source, pages] of leaving) {
    const live = extensionRows(ses, source)
    const here = new Set(live.map((r) => r.pageId))
    for (const id of pages)
      if (!here.has(id)) throw Error('Open every pane of the split in one window before moving it.')
    const active = extensionHost(ses)?.ctx?.store.getActiveTabFromWindow(source.window)
    if (!live.some((r) => r.guest === active && pages.has(r.pageId))) continue
    const next = live
      .filter((r) => !pages.has(r.pageId) && r.position?.spaceId === source.state.spaceId)
      .sort((a, b) => b.lastAccessed - a.lastAccessed)[0]
    if (next) fallback.push(next)
  }
  const moved = gatheringTabs(ses, leaving, () =>
    moveLiveTabs(incoming, target, space.profileId, space.today.length, {
      group,
      collapsed: existing?.info.collapsed ?? false,
      join: { local, create: !existing },
    }),
  )
  if (!moved) throw Error('Only live Today tabs can move between windows in the same Profile.')
  for (const row of fallback) send(row.context, 'selectGuest', row.guest.id)
  const result = Array.from(listedGroups(ses, target)).find(
    (g) => g.group.id === group.id && g.spaceId === space.id,
  )
  if (!result) throw Error('The tab group changed.')
  return result.info.id
}
