import { screen } from 'electron'
import { confirmProfileMove } from './sheets'
import { confirmPages } from './unload'
import { produceWithPatches } from 'immer'
import type { Requests, WindowOptions } from '../shared/bridge'
import {
  acceptsDrop,
  dropGap,
  type DropGap,
  transferPlan,
  receiveTabs,
  finishTransfer,
  tearOffBounds,
} from '../shared/standalone'
import {
  addTab,
  findPage,
  moveItems,
  pageFor,
  selectTab,
  tabById,
  validateWorkspace,
} from '../shared/workspace'
import type { TodayGroup, Workspace } from '../shared/types'
import { localFile } from '../shared/localFile'
import { documentURL, internalURL, littleArchivePage, restoreInLittle } from '../shared/urls'
import { archivePatches, readArchive } from '../shared/archivePatches'
import { canMovePage, stagePages } from './ownership'
import { expectWindowTab } from './windowPicture'
import { broadcast, send, windows, type WindowContext } from './windows'
import { previewTransfer, readDestination, windowUnderDrag } from './tabTransferTarget'

type Open = (options: WindowOptions) => WindowContext

// The menu can ask for a particular archive entry, never for a page ID
// to take over. Recover its navigation stack only in its original Profile.
export function restoreLittle(source: WindowContext, id: string, open: Open) {
  const { store } = source
  if (source.options.mode !== 'browser' || source.window.isDestroyed()) return null
  const space = store.data.spaces.find((space) => space.id === source.state.spaceId)
  const entry = store.data.archive.find((a) => a.id === id)
  const page = entry?.tab.pages[0]
  if (
    !space ||
    !entry ||
    !page ||
    entry.profileId !== space.profileId ||
    entry.tab.pages.length !== 1 ||
    findPage(store.data, page.id) ||
    (!littleArchivePage(entry) && !restoreInLittle(store.data, page.url, space.profileId))
  )
    return null

  const [next, edits] = produceWithPatches(store.data, (data) => {
    data.archive = readArchive(data).filter((row) => row.id !== id)
  })
  const patches = archivePatches(store.data, next, edits)
  const revision = store.revision
  const target = open({ mode: 'little', profileId: space.profileId, spaceId: space.id, url: page.url })
  if (target.window.isDestroyed()) return null
  if (store.commit(revision, patches)) {
    target.promoted = true
    target.window.destroy()
    return null
  }
  target.restoredLittle = { pageId: page.id, muted: page.muted, source: source.window.webContents.id }
  // The new renderer has not bootstrapped yet and will read the new snapshot.
  broadcast(store, 'patch', { revision: store.revision, patches }, target)
  return target.window.webContents.id
}

export function focusRestoredLittle(source: WindowContext, id: number) {
  const target = windows.get(id)
  if (
    !target ||
    target.store !== source.store ||
    target.options.mode !== 'little' ||
    target.restoredLittle?.source !== source.window.webContents.id ||
    target.window.isDestroyed() ||
    target.promoted
  )
    return false
  if (target.window.isMinimized()) target.window.restore()
  target.window.show()
  target.window.focus()
  return true
}

export async function promoteLittle(
  source: WindowContext,
  { pageId, spaceId }: Requests['promoteLittle'][0],
  main: (spaceId?: string) => WindowContext,
) {
  const { store } = source
  const page = source.state.little
  const targetSpace = () => store.data.spaces.find((s) => s.id === spaceId)
  const space = targetSpace()
  if (
    source.options.mode !== 'little' ||
    source.promoted ||
    !space ||
    !page ||
    page.id !== pageId ||
    (!documentURL(page.url) && !internalURL(page.url)) ||
    findPage(store.data, pageId)
  )
    return false
  const profileId = space.profileId
  const sameProfile = source.options.profileId === profileId
  if (!sameProfile && localFile(page.url)) {
    send(source, 'toast', 'Open this file again in the destination Profile.')
    return false
  }
  const request = { pageId, url: page.url, profileId }
  const live = sameProfile && store.data.onboarded && canMovePage(source, request)
  const original = source.options.profileId
  const choice = sameProfile
    ? 'accept'
    : await confirmProfileMove(source, { name: space.name, count: 1 })
  if (!live) {
    const current = () =>
      !source.window.isDestroyed() &&
      !source.promoted &&
      source.options.profileId === original &&
      source.state.little?.id === pageId &&
      source.state.little.url === page.url &&
      targetSpace()?.profileId === profileId &&
      targetSpace()?.name === space.name &&
      !findPage(store.data, pageId)
    if (choice === 'cancel' || !current() || !(await confirmPages(source, [pageId])) || !current())
      return false
  }
  const target = main(spaceId)
  if (target.store !== store || target.window.isDestroyed()) return false
  const entry = live ? { ...page } : pageFor(page.url)
  let focus = ''
  const [, patches, undo] = produceWithPatches(store.data, (d) => {
    focus = addTab(d, entry, { spaceId, zone: 'today' }).id
    if (choice === 'suppress') d.settings.warnBeforeProfileMove = false
  })
  if (store.commit(store.revision, patches)) return false
  if (live && !stagePages(source, target, [request])) {
    // A closing window cannot take a running document. Leave the original intact.
    store.commit(store.revision, undo)
    send(source, 'toast', 'Couldn’t move this page. Try again.')
    return false
  }
  source.promoted = true
  broadcast(store, 'patch', { revision: store.revision, patches }, source)
  send(target, 'arrivedTabs', { focus, live: live ? [pageId] : [], profileId })
  source.window.close()
  return true
}

export async function transferTabs(
  source: WindowContext,
  options: Requests['transferTabs'][0],
  open: Open,
  main: (spaceId?: string) => WindowContext,
) {
  const { mode } = source.options
  if (mode !== 'browser' && mode !== 'blank') return false
  const from = source.store
  const origin = source.state.spaceId
  const initial = from.data.spaces.find((s) => s.id === origin)
  if (!initial) return false
  const ids = options.ids ?? (mode === 'blank' ? [...initial.today] : [])
  if (!ids.length) return false
  // Resolve the actual destination before asking to leave any page. A
  // reparented page does not unload. A navigation into a different
  // Profile does, and may still be cancelled by the page.
  const point = options.point ?? screen.getCursorScreenPoint()
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false
  const cursor = { x: Math.round(point.x), y: Math.round(point.y) }
  const requested = options.spaceId
  if (requested && mode !== 'blank') return false
  const dropped = requested ? undefined : windowUnderDrag(source, cursor)
  if (!dropped) previewTransfer(source, null)
  const visibleSpace = dropped?.state.spaceId
  const landing = dropped
    ? await readDestination(source, dropped, {
        point: cursor,
        count: ids.length,
        single: ids.length === 1 ? ids[0] : undefined,
      })
    : undefined
  if (
    dropped &&
    (!landing ||
      dropped.window.isDestroyed() ||
      dropped.state.spaceId !== visibleSpace ||
      windowUnderDrag(source, cursor) !== dropped)
  )
    return false
  const space = from.data.spaces.find((s) => s.id === origin)
  if (
    source.window.isDestroyed() ||
    source.state.spaceId !== origin ||
    !space ||
    space.profileId !== initial.profileId
  )
    return false
  let plan = transferPlan(from.data, space.id, ids)
  if (!plan.tabs.length || plan.tabs.length !== new Set(ids).size) return false
  const gap = landing?.gap
  const spaceAtDrop = requested ?? gap?.position.spaceId ?? visibleSpace
  const receiver = requested ? source.shared : dropped?.store
  const destination = () => receiver?.data.spaces.find((v) => v.id === spaceAtDrop)
  const profileId = receiver ? destination()?.profileId : plan.profileId
  if (!profileId) return false
  const fits = () =>
    !gap ||
    !!(
      receiver &&
      acceptsDrop(receiver.data, gap, receiver === from ? ids : plan.tabs.map((tab) => tab.id))
    )
  if (!fits()) {
    send(source, 'toast', 'The destination changed. Your tabs stayed in place.')
    return false
  }

  const leaving = (proposal: typeof plan) =>
    proposal.originals
      .filter((id) => proposal.remove.includes(id) || (receiver === from && spaceAtDrop !== space.id))
      .map((id) => from.data.items[id])
      .filter((t) => t.kind === 'tab')
      .flatMap((t) => t.pages.map((page) => ({ pageId: page.id, url: page.url, profileId })))
  const movable = (page: Requests['prepareGuest'][0]) =>
    profileId === plan.profileId && canMovePage(source, page)
  const pages = leaving(plan)
  if (profileId !== plan.profileId && plan.tabs.some((tab) => tab.pages.some((p) => localFile(p.url)))) {
    send(source, 'toast', 'Open this file again in the destination Profile.')
    return false
  }
  const closing = pages.filter((page) => !movable(page)).map((p) => p.pageId)
  const changing = profileId !== plan.profileId
  const name = destination()?.name ?? ''
  const choice = changing
    ? await confirmProfileMove(source, { name, count: plan.tabs.length })
    : 'accept'
  if (closing.length || changing) {
    const valid = () =>
      !source.window.isDestroyed() &&
      source.state.spaceId === space.id &&
      (!dropped || (!dropped.window.isDestroyed() && dropped.state.spaceId === visibleSpace)) &&
      fits() &&
      (!receiver || (destination()?.profileId === profileId && destination()?.name === name))
    if (
      choice === 'cancel' ||
      !valid() ||
      (closing.length && !(await confirmPages(source, closing))) ||
      !valid()
    )
      return false
    // A dialog must not authorize the loss of a pane or URL which
    // replaced the original while the decision was pending.
    const fresh = transferPlan(from.data, space.id, ids)
    const updated = leaving(fresh)
    if (
      fresh.tabs.length !== plan.tabs.length ||
      fresh.originals.some((id, i) => id !== plan.originals[i]) ||
      fresh.profileId !== plan.profileId ||
      (changing &&
        fresh.tabs.some(
          (tab, i) =>
            tab.pages.length !== plan.tabs[i].pages.length ||
            tab.pages.some((page, j) => page.url !== plan.tabs[i].pages[j].url),
        )) ||
      updated.length !== pages.length ||
      updated.some((p, i) => p.pageId !== pages[i].pageId || p.url !== pages[i].url) ||
      updated.some((p) => !closing.includes(p.pageId) && !movable(p))
    )
      return false
    plan = fresh
  }
  let target = requested ? main(requested) : dropped
  if (!target) {
    const rect = tearOffBounds(
      source.window.getBounds(),
      cursor,
      screen.getDisplayNearestPoint(cursor).workArea,
    )
    target = open({ mode: 'blank', profileId })
    target.window.setBounds(rect)
  }
  const moved = finishDrop({
    source,
    target,
    plan,
    profileId,
    sourceId: space.id,
    targetId: spaceAtDrop ?? target.state.spaceId,
    active: options.active,
    gap,
    moving: pages.filter((p) => !closing.includes(p.pageId)),
    freshWindow: !dropped && !requested,
  })
  if (moved && choice === 'suppress') {
    // A Blank Window's private sidebar is discarded after its last tab
    // moves. Keep this explicit decision in the user's regular settings.
    const store = source.shared
    const [, patches] = produceWithPatches(store.data, (d) => {
      d.settings.warnBeforeProfileMove = false
    })
    if (patches.length && !store.commit(store.revision, patches))
      broadcast(store, 'patch', { revision: store.revision, patches })
  }
  return moved
}

type GroupMove = {
  group: TodayGroup
  collapsed: boolean
  active?: string
}

function keepGroup(data: Workspace, tabs: string[], move?: GroupMove) {
  if (move) for (const id of tabs) tabById(data, id)!.todayGroup = { ...move.group }
}

// A Chrome window-to-window move promises to keep the very same tab
// IDs. Only commit if every document can be attached without reloading.
// In particular a sidebar pin would make a copy on tear-off.
export function moveLiveTabs(
  source: WindowContext,
  target: WindowContext,
  ids: string[],
  profileId: string,
  index: number,
  groupMove?: GroupMove,
) {
  const sourceId = source.state.spaceId,
    targetId = target.state.spaceId
  if (
    !sourceId ||
    !targetId ||
    source === target ||
    !ids.length ||
    source.shared !== target.shared ||
    source.window.isDestroyed() ||
    target.window.isDestroyed()
  )
    return false
  const from = source.store.data.spaces.find((s) => s.id === sourceId)
  const to = target.store.data.spaces.find((s) => s.id === targetId)
  if (
    from?.profileId !== profileId ||
    to?.profileId !== profileId ||
    !ids.every((id) => from.today.includes(id))
  )
    return false
  const plan = transferPlan(source.store.data, sourceId, ids)
  if (plan.tabs.length !== ids.length || plan.copies.length) return false
  const gap = dropGap(target.store.data, { spaceId: targetId, zone: 'today', index })
  if (!gap || !acceptsDrop(target.store.data, gap, ids)) return false
  const moving = plan.tabs.flatMap((tab) =>
    tab.pages.map((page) => ({ pageId: page.id, url: page.url, profileId })),
  )
  if (!moving.every((page) => canMovePage(source, page))) return false
  return finishDrop({
    source,
    target,
    plan,
    sourceId,
    targetId,
    profileId,
    gap,
    moving,
    adoptShared: true,
    active: groupMove?.active,
    groupMove,
  })
}

function finishDrop({
  source,
  target,
  plan,
  sourceId,
  targetId,
  profileId,
  active,
  gap,
  moving,
  freshWindow,
  adoptShared,
  groupMove,
}: {
  source: WindowContext
  target: WindowContext
  plan: ReturnType<typeof transferPlan>
  sourceId: string
  targetId: string
  profileId: string
  active?: string
  gap?: DropGap
  moving: Requests['prepareGuest'][0][]
  freshWindow?: boolean
  adoptShared?: boolean
  groupMove?: GroupMove
}) {
  const from = source.store
  const to = target.store
  const ids = plan.originals
  if (
    target.window.isDestroyed() ||
    target.shared !== source.shared ||
    !to.data.spaces.some((v) => v.id === targetId && v.profileId === profileId)
  )
    return false
  const live: string[] = []
  const background = groupMove && !active
  let focus = active && ids.includes(active) ? active : ids[0]
  if (to === from) {
    let moved = true
    const [, changes, undo] = produceWithPatches(to.data, (d) => {
      if (gap) moved = moveItems(d, ids, gap.position, false)
      else if (sourceId !== targetId) moved = moveItems(d, ids, { spaceId: targetId, zone: 'today' })
      if (moved) {
        keepGroup(d, ids, groupMove)
        if (!background) selectTab(d, focus, targetId)
      }
    })
    if (!moved) return false
    if (changes.length && to.commit(to.revision, changes)) return false
    if (adoptShared) {
      if (!stagePages(source, target, moving)) {
        if (changes.length) to.commit(to.revision, undo)
        return false
      }
      for (const page of moving) {
        live.push(page.pageId)
        send(source, 'yieldPage', { id: page.pageId, profileId })
      }
    }
    if (changes.length) broadcast(to, 'patch', { revision: to.revision, patches: changes })
  } else {
    const [arrived, added, undo] = produceWithPatches(to.data, (d) => {
      if (receiveTabs(d, targetId, plan, background ? null : active, gap)) keepGroup(d, ids, groupMove)
    })
    if (!added.length) return false
    const [left, removed] = produceWithPatches(from.data, (d) =>
      finishTransfer(d, sourceId, plan.remove),
    )
    validateWorkspace(arrived)
    validateWorkspace(left)
    // Both trees have been checked. No asynchronous work or input can run
    // between the two commits. The destination always receives a tab first.
    if (to.commit(to.revision, added)) return false
    if (profileId === plan.profileId) {
      if (!stagePages(source, target, moving)) {
        to.commit(to.revision, undo)
        if (freshWindow) target.window.close()
        send(source, 'toast', 'Couldn’t move these tabs. Try again.')
        return false
      }
      live.push(...moving.map((p) => p.pageId))
      for (const pair of plan.copies) source.library.copyNavigation(plan.profileId, pair.from, pair.to)
    }
    broadcast(to, 'patch', { revision: to.revision, patches: added })
    if (removed.length && !from.commit(from.revision, removed))
      broadcast(from, 'patch', { revision: from.revision, patches: removed })
    focus = arrived.spaces.find((v) => v.id === targetId)?.activeId ?? plan.tabs[0].id
  }
  send(target, 'arrivedTabs', {
    focus: background ? undefined : focus,
    live,
    profileId,
    spaceId: targetId,
    group: groupMove && { id: groupMove.group.id, collapsed: groupMove.collapsed },
  })
  if (target.ready && !background) {
    expectWindowTab(target)
    target.window.show()
    target.window.focus()
  }
  if (source.options.mode === 'blank' && !from.data.spaces[0].today.length) source.window.close()
  return true
}
