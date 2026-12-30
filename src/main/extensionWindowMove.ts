import type { Session, WebContents } from 'electron'
import { current } from 'immer'
import { applyExtensionMove, departureOrder, extensionMove } from '../shared/extensionMove'
import { tabById } from '../shared/workspace'
import { groupRows } from './extensionGroupRows'
import { extensionHost } from './extensionHost'
import { extensionRows, transferExtensionTabs } from './extensionTabs'
import { moveLiveTabs } from './liveTabs'
import { send, type WindowContext } from './windows'

type Row = ReturnType<typeof extensionRows>[number]
interface Origin {
  source: WindowContext
  windowId: number
  byPage: Map<string, Row>
  detach: ReturnType<typeof departureOrder>
}

// A single request can alternate between several sending windows, tabs
// already in the destination and tabs that were attached earlier in that
// same request. Each native view still changes hands at most once.
export function moveWindowTabs(
  ses: Session,
  target: WindowContext,
  tabs: { guest: WebContents; context: WindowContext }[],
  index: number,
) {
  const host = extensionHost(ses)?.ctx
  const spaceId = target.state.spaceId
  const space = target.store.data.spaces.find((s) => s.id === spaceId)
  if (!space || !host || target.window.isDestroyed()) return
  const { store, router } = host
  const origins = new Map<WindowContext, Origin>()
  const byGuest = new Map<WebContents, Row>()
  const local = extensionRows(ses, target)
  for (const row of local) byGuest.set(row.guest, row)
  const ids: number[] = []
  for (const { guest, context: source } of tabs) {
    if (source === target) continue
    ids.push(guest.id)
    if (origins.has(source)) continue
    const order = extensionRows(ses, source)
    const selected = store.getActiveTabFromWindow(source.window)
    for (const row of order) byGuest.set(row.guest, row)
    origins.set(source, {
      source,
      windowId: source.window.id,
      byPage: new Map(order.map((row) => [row.pageId, row])),
      detach: departureOrder(
        order,
        source.state.spaceId,
        order.find((row) => row.guest === selected)?.pageId,
      ),
    })
  }
  const pages = tabs.map(({ guest }) => {
    const row = byGuest.get(guest)
    if (!row || row.profileId !== space.profileId) throw Error('Choose a window in the same Profile.')
    return row.pageId
  })
  const rows = groupRows(ses, [...origins.keys()], ids, 'move')
  const incoming: Row[] = []
  const departures = new Map<string, Origin>()
  for (const { source, id, spaceId: from } of rows) {
    const origin = origins.get(source)!
    if (from !== source.state.spaceId) return
    for (const page of tabById(source.store.data, id)!.pages) {
      const row = origin.byPage.get(page.id)
      if (!row || departures.has(page.id)) return
      incoming.push(row)
      departures.set(page.id, origin)
    }
  }

  // Events use intermediate positions even when a later move in the
  // request changes the final index of the same guest.
  const attach = (pageId: string, newPosition: number) => {
    const { source, windowId: oldWindowId, byPage, detach } = departures.get(pageId)!
    const id = byPage.get(pageId)!.guest.id
    const { oldPosition, grouped, activate } = detach(pageId)!
    if (grouped) {
      const tab = store.tabDetailsCache.get(id)
      if (tab)
        router.broadcastEvent('tabs.onUpdated', id, { groupId: -1 }, { ...tab, groupId: -1, index: -1 })
    }
    router.broadcastEvent('tabs.onDetached', id, { oldWindowId, oldPosition })
    if (activate) {
      const next = byPage.get(activate)!
      // Publish the final selection in the host before refreshing its
      // details. A query in the move callback must see one active tab.
      if (!departures.has(activate) && !source.window.isDestroyed()) {
        store.windowToActiveTab.set(source.window, next.guest)
        send(source, 'selectGuest', next.guest.id)
      }
      router.broadcastEvent('tabs.onActivated', { tabId: next.guest.id, windowId: oldWindowId })
    }
    router.broadcastEvent('tabs.onAttached', id, { newWindowId: target.window.id, newPosition })
  }
  const active = store.getActiveTabFromWindow(target.window)
  let plan: ReturnType<typeof extensionMove>
  const ok = transferExtensionTabs(
    ses,
    target,
    incoming,
    () => {
      const moved = moveLiveTabs(rows, target, space.profileId, {
        focus: active || local.length ? undefined : rows[0].id,
        place(data) {
          const staged = current(data)
          plan = extensionMove(
            staged,
            local.map((s) => s.pageId),
            pages,
            index,
            space.profileId,
            spaceId,
            new Set(rows.map((r) => r.id)),
          )
          return !!plan && applyExtensionMove(data, plan.move, staged)
        },
      })
      return moved ? plan?.move.moved.steps : undefined
    },
    attach,
  )
  if (!ok || !plan) return
  return plan.results
}
