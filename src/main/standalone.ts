import { screen } from 'electron'
import { confirmPages } from './unload'
import { produceWithPatches } from 'immer'
import type { Requests, WindowOptions } from '../shared/bridge'
import {
  acceptsDrop,
  transferPlan,
  receiveTabs,
  finishTransfer,
  tearOffBounds,
} from '../shared/standalone'
import { addTab, findPage, moveItems, pageFor, selectTab, validateWorkspace } from '../shared/workspace'
import { localFile } from '../shared/localFile'
import { documentURL, internalURL } from '../shared/urls'
import { canMovePage, stagePages } from './ownership'
import { broadcast, send, type WindowContext } from './windows'
import { previewTransfer, readDestination, windowUnderDrag } from './tabTransferTarget'

type Open = (options: WindowOptions) => WindowContext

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
  if (!live) {
    if (
      !(await confirmPages(source, [pageId])) ||
      source.window.isDestroyed() ||
      source.promoted ||
      source.state.little?.id !== pageId ||
      source.state.little.url !== page.url ||
      targetSpace()?.profileId !== profileId ||
      findPage(store.data, pageId)
    )
      return false
  }
  const target = main(spaceId)
  if (target.store !== store || target.window.isDestroyed()) return false
  const entry = live ? { ...page } : pageFor(page.url)
  let focus = ''
  const [, patches, undo] = produceWithPatches(store.data, (d) => {
    focus = addTab(d, entry, { spaceId, zone: 'today' }).id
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
  if (closing.length) {
    if (
      !(await confirmPages(source, closing)) ||
      source.window.isDestroyed() ||
      source.state.spaceId !== space.id ||
      (dropped && (dropped.window.isDestroyed() || dropped.state.spaceId !== visibleSpace)) ||
      !fits() ||
      (receiver && destination()?.profileId !== profileId)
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
  const to = target.store
  const targetId = spaceAtDrop ?? target.state.spaceId
  if (
    target.window.isDestroyed() ||
    target.shared !== source.shared ||
    !to.data.spaces.some((v) => v.id === targetId && v.profileId === profileId)
  )
    return false
  const live: string[] = []
  let focus = options.active && ids.includes(options.active) ? options.active : ids[0]
  if (to === from) {
    let moved = true
    const [, changes] = produceWithPatches(to.data, (d) => {
      if (gap) moved = moveItems(d, ids, gap.position, false)
      else if (space.id !== targetId) moved = moveItems(d, ids, { spaceId: targetId, zone: 'today' })
      if (moved) selectTab(d, focus, targetId)
    })
    if (!moved) return false
    if (changes.length) {
      if (to.commit(to.revision, changes)) return false
      broadcast(to, 'patch', { revision: to.revision, patches: changes })
    }
  } else {
    const [arrived, added, undo] = produceWithPatches(to.data, (d) => {
      receiveTabs(d, targetId, plan, options.active, gap)
    })
    if (!added.length) return false
    const [left, removed] = produceWithPatches(from.data, (d) =>
      finishTransfer(d, space.id, plan.remove),
    )
    validateWorkspace(arrived)
    validateWorkspace(left)
    // Both trees have been checked. No asynchronous work or input can run
    // between the two commits. The destination always receives a tab first.
    if (to.commit(to.revision, added)) return false
    if (profileId === plan.profileId) {
      const moving = pages.filter((p) => !closing.includes(p.pageId))
      if (!stagePages(source, target, moving)) {
        to.commit(to.revision, undo)
        if (!dropped && !requested) target.window.close()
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
  send(target, 'arrivedTabs', { focus, live, profileId, spaceId: targetId })
  if (target.ready) {
    target.window.show()
    target.window.focus()
  }
  if (mode === 'blank' && !from.data.spaces[0].today.length) source.window.close()
  return true
}
