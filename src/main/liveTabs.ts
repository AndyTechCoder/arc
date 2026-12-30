import { produceWithPatches, type Patch } from 'immer'
import type { Requests } from '../shared/bridge'
import { applyGroup, planGroup } from '../shared/extensionGroups'
import { finishTransfer, receiveTabs, transferPlan } from '../shared/standalone'
import type { TodayGroup, Workspace } from '../shared/types'
import { moveItems, selectTab, tabById } from '../shared/workspace'
import { announceArrivals, preparePageMoves } from './ownership'
import type { WorkspaceStore } from './storage'
import { expectWindowTab } from './windowPicture'
import { broadcast, send, type WindowContext } from './windows'

type GroupMove = {
  group: TodayGroup
  collapsed: boolean
  active?: string
  join?: { local: string[]; create: boolean }
}

export type LiveRow = { source: WindowContext; id: string }

type TabPlacement = {
  // A tabs.move transfer stages incoming rows at the end of Today,
  // then orders them with the destination's existing live documents.
  focus?: string
  place(data: Workspace): boolean
}

type Edit = { store: WorkspaceStore; patches: Patch[]; undo: Patch[] }

// A tabs API move promises the same tab IDs. Prepare every view and
// sidebar first, including the private sidebars in Blank Windows. No
// guest can unload and no renderer can observe a partially applied edit.
export function moveLiveTabs(
  rows: LiveRow[],
  target: WindowContext,
  profileId: string,
  position: number | TabPlacement,
  groupMove?: GroupMove,
) {
  const to = target.store
  const spaceId = target.state.spaceId
  const space = to.data.spaces.find((s) => s.id === spaceId)
  const index = typeof position === 'number' ? position : (space?.today.length ?? -1)
  if (
    target.window.isDestroyed() ||
    !space ||
    space.profileId !== profileId ||
    !rows.length ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > space.today.length
  )
    return false

  const ids = rows.map((r) => r.id)
  if (new Set(ids).size !== ids.length) return false
  const sources = new Map<WindowContext, string[]>()
  for (const { source, id } of rows) {
    if (source === target || source.shared !== target.shared || source.window.isDestroyed()) return false
    const list = sources.get(source) ?? []
    list.push(id)
    sources.set(source, list)
  }
  const batches: {
    source: WindowContext
    plan: ReturnType<typeof transferPlan>
    pages: Requests['prepareGuest'][0][]
  }[] = []
  const departures = new Map<WorkspaceStore, Map<string, string[]>>()
  for (const [source, selected] of sources) {
    const from = source.store
    const origin = from.data.spaces.find((s) => s.id === source.state.spaceId)
    if (!origin || origin.profileId !== profileId) return false
    const plan = transferPlan(from.data, origin.id, selected)
    if (plan.remove.length !== selected.length || plan.copies.length) return false
    const pages = plan.tabs.flatMap((tab) =>
      tab.pages.map((p) => ({ pageId: p.id, url: p.url, profileId })),
    )
    batches.push({ source, plan, pages })
    if (from !== to) {
      const bySpace = departures.get(from) ?? new Map<string, string[]>()
      bySpace.set(origin.id, (bySpace.get(origin.id) ?? []).concat(selected))
      departures.set(from, bySpace)
    }
  }

  const focus = typeof position !== 'number' ? position.focus : groupMove ? groupMove.active : ids[0]
  let complete = false
  const [arrived, patches, undo] = produceWithPatches(to.data, (d) => {
    // receiveTabs prepends. Account for those temporary rows in the
    // gap, then insert once in request order, interleaving senders.
    let gap = index
    for (const { source, plan } of batches) {
      if (source.store === to) continue
      if (!receiveTabs(d, spaceId, plan, null)) return
      gap += plan.tabs.length
    }
    if (!moveItems(d, ids, { spaceId, zone: 'today', index: gap }, false)) return
    if (typeof position !== 'number') {
      if (!position.place(d)) return
    } else if (groupMove?.join) {
      const { local, create } = groupMove.join
      const destination = d.spaces.find((s) => s.id === spaceId)!
      const edit = planGroup(d, destination, {
        action: 'Group Tabs',
        group: groupMove.group,
        create,
        rows: [...local, ...ids],
      })
      if (!edit || !applyGroup(d, target.state.layout, edit)) return
    } else if (groupMove) {
      for (const id of ids) tabById(d, id)!.todayGroup = { ...groupMove.group }
    }
    if (focus) selectTab(d, focus, spaceId)
    complete = true
  })
  if (!complete) return false
  const attach = preparePageMoves(target, arrived, batches)
  if (!attach) return false

  const edits: Edit[] = [{ store: to, patches, undo }]
  for (const [store, bySpace] of departures) {
    const [, patches, undo] = produceWithPatches(store.data, (d) => {
      for (const [space, ids] of bySpace) finishTransfer(d, space, ids)
    })
    edits.push({ store, patches, undo })
  }
  const applied: Edit[] = []
  for (const edit of edits) {
    if (!edit.patches.length) continue
    if (edit.store.commit(edit.store.revision, edit.patches)) {
      for (const { store, undo } of applied.reverse()) store.commit(store.revision, undo)
      return false
    }
    applied.push(edit)
  }
  attach()
  const live: string[] = []
  for (const { source, pages } of batches)
    for (const { pageId: id } of pages) {
      live.push(id)
      if (source.store === to) send(source, 'yieldPage', { id, profileId })
    }
  for (const { store, patches } of applied)
    broadcast(store, 'patch', { revision: store.revision, patches })
  send(target, 'arrivedTabs', {
    focus,
    live,
    profileId,
    spaceId,
    group: groupMove && { id: groupMove.group.id, collapsed: groupMove.collapsed },
  })
  announceArrivals(target, live)
  if (target.ready && focus) {
    expectWindowTab(target)
    target.window.show()
    target.window.focus()
  }
  for (const source of sources.keys())
    if (source.options.mode === 'blank' && !source.store.data.spaces[0].today.length)
      source.window.close()
  return true
}
