import type { Extension, Session, WebContents } from 'electron'
import { groupIds, announceMoves, detectTabLanguage, planExtensionMove } from './extensionTabs'
import { zoomSettings, readZoomMode } from '../shared/extensionZoom'
import { tabZoom, watchZoomOwners, zoomHost } from './extensionZoom'
import { bindCapture } from './extensionCapture'
import { bindSplits } from './extensionSplits'
import { moveWindowTabs } from './extensionWindowMove'
import { bindGroups } from './extensionGroups'
import { bindHighlights } from './extensionSelection'
import { resumeDiscarded } from './discardedPage'
import { guestPreferences } from './guestInfo'
import { webURL } from '../shared/urls'
import type { TabChange } from '../shared/bridge'
import { describeExtensionTab } from './extensionTabAccess'
import {
  addExtensionMethod,
  addExtensionRequest,
  extensionHost,
  handleBrowserRequest,
  type ExtensionCaller,
} from './extensionHost'
import { callingTab } from './extensionWindowQueries'
import { fromGuest, type WindowContext } from './windows'

export type WindowMethod = (
  name: string,
  run: (extension: Extension, current: WindowContext | undefined, ...args: unknown[]) => unknown,
) => void

export function bindTabMethods(
  ses: Session,
  candidates: () => WindowContext[],
  owner: () => WindowContext | undefined,
  change: (guest: WebContents, details: TabChange, check?: () => void) => Promise<void>,
  duplicate: (context: WindowContext, guest: WebContents, caller: Extension) => Promise<WebContents>,
) {
  const store = extensionHost(ses)?.ctx?.store
  if (!store) return
  // Resolve the calling window before queuing a sidebar edit. A tab in
  // a background window still addresses that window's selected page.
  // Workers and separate extension documents have no containing tab.
  const currentWindow = (event: ExtensionCaller) => {
    const caller = callingTab(ses, event)
    if (!caller) return owner()
    const ctx = fromGuest(caller)
    return ctx && candidates().includes(ctx) ? ctx : undefined
  }
  const inWindow: WindowMethod = (name, run) =>
    addExtensionRequest(ses, name, (event, ...args) =>
      run(event.extension, currentWindow(event), ...args),
    )
  bindCapture(ses, candidates, inWindow)
  const liveTab = (id: unknown) => {
    const guest = typeof id === 'number' && Number.isSafeInteger(id) ? store.getTabById(id) : undefined
    const context = guest && !guest.isDestroyed() && guest.session === ses ? fromGuest(guest) : undefined
    if (!guest || !context || !candidates().includes(context)) throw Error('Tab is no longer available.')
    return { guest, context }
  }
  const target = (current: WindowContext | undefined, id: unknown) =>
    liveTab(id === undefined && current ? store.getActiveTabFromWindow(current.window)?.id : id).guest

  for (const method of ['tabs.reload', 'tabs.goBack', 'tabs.goForward']) {
    handleBrowserRequest(ses, method, (original, event, first, second) => {
      const reload = method === 'tabs.reload'
      const options = reload && typeof first === 'object' && first !== null
      const id = options ? undefined : first
      if (id !== undefined && (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0))
        throw Error('Invalid tab ID.')
      if (typeof id === 'number' && !store.getTabById(id)) throw Error('No tab with id: ' + id + '.')
      const guest = target(currentWindow(event), id)
      if (reload) {
        const properties = options ? first : second
        if (
          properties !== undefined &&
          (!properties ||
            typeof properties !== 'object' ||
            Array.isArray(properties) ||
            Object.entries(properties).some(([k, v]) => k !== 'bypassCache' || typeof v !== 'boolean'))
        )
          throw Error('Expected reload properties.')
        if (resumeDiscarded(guest)) return
        return original(event, guest.id, properties)
      }
      const history = guest.navigationHistory
      if (method === 'tabs.goBack' ? !history.canGoBack() : !history.canGoForward())
        throw Error('Cannot find a next page in history.')
      return original(event, guest.id)
    })
  }
  inWindow('tabs.detectLanguage', (_, current, id) => {
    const guest = target(current, id)
    if (!webURL(guest.getURL())) throw Error('Language detection requires a web page.')
    return detectTabLanguage(guest)
  })
  inWindow('tabs.getZoom', (_, current, id) => {
    const guest = target(current, id)
    return guestPreferences.get(guest.id)?.zoom ?? guest.getZoomFactor()
  })
  watchZoomOwners(ses)
  inWindow('tabs.getZoomSettings', (_, current, id) => {
    const guest = target(current, id)
    return zoomSettings(guestPreferences.get(guest.id)?.defaultZoom, tabZoom(guest))
  })
  inWindow('tabs.setZoomSettings', async (extension, current, id, settings) => {
    const guest = target(current, id)
    const host = zoomHost(guest)
    if (!host) throw Error('Zoom is unavailable on this page.')
    const mode = readZoomMode(settings)
    await change(guest, { zoom: { host, mode, owner: extension.id } })
    if (guest.isDestroyed() || zoomHost(guest) !== host || (tabZoom(guest)?.mode ?? 'default') !== mode)
      throw Error('The tab changed before zoom settings could be set.')
  })
  inWindow('tabs.setZoom', async (_, current, id, factor) => {
    const guest = target(current, id)
    const host = zoomHost(guest)
    if (!host) throw Error('Zoom is unavailable on this page.')
    if (
      typeof factor !== 'number' ||
      !Number.isFinite(factor) ||
      !(factor <= 0 || (factor >= 0.25 && factor <= 5))
    )
      throw Error('Choose a zoom factor from 0.25 to 5, or 0 to reset.')
    await change(guest, { zoom: { host, factor: Math.max(factor, 0) } })
    if (guest.isDestroyed() || webURL(guest.getURL())?.hostname !== host)
      throw Error('The tab changed before zoom could be set.')
  })
  // Indices for the next move must be based on the completed sidebar
  // mutation, including when two requests name different leading tabs.
  let previous = Promise.resolve()
  function enqueue<T>(job: () => Promise<T>) {
    const result = previous.then(job)
    previous = result.then(
      () => {},
      () => {},
    )
    return result
  }
  bindGroups(ses, candidates, inWindow, change, enqueue)
  bindSplits(ses, candidates, change, enqueue)
  inWindow('tabs.move', (extension, current, ids, options) => {
    const run = async () => {
      const requested = Array.isArray(ids) ? ids : [ids]
      const { windowId, index } = (options ?? {}) as chrome.tabs.MoveProperties
      if (
        !requested.length ||
        // Chrome accepts repeated IDs. Keep long, repeated requests bounded.
        requested.length > Math.max(100, store.tabs.size) ||
        !Number.isSafeInteger(index) ||
        index < -1
      )
        throw Error('Invalid tab move.')
      const tabs = requested.map(liveTab)
      const id = windowId === -2 ? (current?.window.id ?? -1) : windowId
      const describe = (
        guests: WebContents[],
        results: { index: number; group?: string }[],
        groups: Map<string, number>,
      ) =>
        guests.map((guest, i) => {
          const tab = describeExtensionTab(guest, extension)
          const { index, group } = results[i]
          return { ...tab, index, groupId: group ? (groups.get(group) ?? tab.groupId) : -1 }
        })
      if (id !== undefined && tabs.some((t) => t.context.window.id !== id)) {
        const target = candidates().find((c) => c.window.id === id)
        if (!target) throw Error('Choose a window in the same Profile.')
        const groups = groupIds(ses, target)
        const results = moveWindowTabs(ses, target, tabs, index)
        if (!results)
          throw Error('Choose live Today tabs in the same Profile and a gap outside a group.')
        const moved = describe(
          tabs.map((t) => t.guest),
          results,
          groups,
        )
        return moved.length === 1 ? moved[0] : moved
      }

      // Without a destination each tab stays in its own window. Carry
      // the actual index forward, even across a change of window. A
      // consecutive run in a single window remains one undoable edit.
      const runs: { context: WindowContext; guests: WebContents[] }[] = []
      for (const { context, guest } of tabs) {
        const last = runs.at(-1)
        if (last?.context === context) last.guests.push(guest)
        else runs.push({ context, guests: [guest] })
      }
      if (runs.length > 1) {
        // Check all sections before the first edit. A sender can still be
        // closed by the user, so recheck ownership as we reach each run.
        const byWindow = new Map<WindowContext, WebContents[]>()
        for (const { context, guests } of runs) {
          if (!byWindow.has(context)) byWindow.set(context, [])
          byWindow.get(context)!.push(...guests)
        }
        for (const [context, guests] of byWindow)
          if (!planExtensionMove(context, guests, index)) throw Error('Choose live tabs in the sidebar.')
      }
      let at = index
      const moved = []
      for (const { context, guests } of runs) {
        const plan = planExtensionMove(context, guests, at)
        if (!plan) throw Error('Choose live tabs in the sidebar.')
        const { move, results, nextIndex } = plan
        const groups = groupIds(ses, context)
        if (move.lists.length || move.groups.length) await change(guests[0], { move })
        else announceMoves(ses, context, move.moved.steps, groups)
        moved.push(...describe(guests, results, groups))
        at = nextIndex
      }
      return moved.length === 1 ? moved[0] : moved
    }
    return enqueue(run)
  })
  addExtensionMethod(ses, 'tabs.duplicate', async (extension, id) => {
    const { guest, context } = liveTab(id)
    const created = await duplicate(context, guest, extension)
    return describeExtensionTab(created, extension)
  })
  return bindHighlights(ses, candidates, inWindow, change, describeExtensionTab)
}
