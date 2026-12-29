import type { BaseWindow, Session } from 'electron'
import type { WindowContext } from './windows'
import { extensionHost, handleBrowserRequest, type ExtensionCaller } from './extensionHost'

const popups = new WeakSet<BaseWindow>()
export function markPopup(win: BaseWindow) {
  popups.add(win)
}
export function extensionWindowType(win: BaseWindow) {
  return popups.has(win) ? 'popup' : 'normal'
}

// Chromium's "current" window is the window that hosts the calling
// extension tab. A worker or separate settings page has no such tab.
export function callingTab(ses: Session, event: ExtensionCaller) {
  if (event.type !== 'frame') return
  const tab = event.sender
  if (tab.isDestroyed() || tab.session !== ses) return
  const store = extensionHost(ses)?.ctx?.store
  return store?.tabs.has(tab) ? tab : undefined
}

export function callingWindow(ses: Session, event: ExtensionCaller) {
  const guest = callingTab(ses, event)
  const win = guest && extensionHost(ses)?.ctx?.store.tabToWindow.get(guest)
  return win && !win.isDestroyed() ? win : undefined
}

function windowInfo(win: chrome.windows.Window, query: chrome.windows.QueryOptions) {
  if (query.windowTypes && !query.windowTypes.includes(win.type ?? 'normal')) return
  const result = { ...win }
  if (!query.populate) delete result.tabs
  return result
}

export function bindWindowQueries(ses: Session, candidates: () => WindowContext[]) {
  const host = extensionHost(ses)?.ctx
  if (!host) return
  const { store, router } = host
  const currentId = (event: ExtensionCaller) =>
    callingWindow(ses, event)?.id ?? store.lastFocusedWindowId
  const get = router.handlers.get('windows.get')?.callback
  for (const name of ['windows.get', 'windows.getAll', 'windows.getLastFocused', 'windows.getCurrent']) {
    handleBrowserRequest(ses, name, async (original, event, ...args) => {
      // The active tab, position and focus can all change independently.
      store.windowDetailsCache.clear()
      const query = ((name === 'windows.get' ? args[1] : args[0]) ?? {}) as chrome.windows.QueryOptions
      if (
        query.windowTypes !== undefined &&
        (!Array.isArray(query.windowTypes) ||
          query.windowTypes.some(
            (type) => !['normal', 'popup', 'panel', 'app', 'devtools'].includes(type),
          ))
      )
        throw Error('Expected an array of window types.')
      if (query.populate !== undefined && typeof query.populate !== 'boolean')
        throw Error('Expected a boolean populate value.')
      if (name === 'windows.getAll') {
        const list = (await original(event)) as chrome.windows.Window[]
        return list.flatMap((win) => windowInfo(win, query) ?? [])
      }
      const current = name === 'windows.getCurrent' || (name === 'windows.get' && args[0] === -2)
      const id = current ? currentId(event) : args[0]
      const win = (await (current && get ? get(event, id) : original(event, ...args))) as
        chrome.windows.Window | undefined
      const result = win && win.id !== -1 && windowInfo(win, query)
      if (result) return result
      // The most recent popup may be behind a focused regular browser or
      // vice versa. Apply the filter before choosing the last window.
      if (name === 'windows.getLastFocused' && get) {
        const match = candidates()
          .filter(
            ({ window }) =>
              store.windows.has(window) &&
              (!query.windowTypes || query.windowTypes.includes(extensionWindowType(window))),
          )
          .sort((a, b) => (b.lastFocus ?? 0) - (a.lastFocus ?? 0))[0]
        if (match) return windowInfo((await get(event, match.window.id)) as chrome.windows.Window, query)
      }
      throw Error('No matching window in this Profile.')
    })
  }
  handleBrowserRequest(ses, 'tabs.getCurrent', (_original, event) => {
    const tab = callingTab(ses, event)
    return tab && store.tabDetailsCache.get(tab.id)
  })
  handleBrowserRequest(ses, 'tabs.getAllInWindow', (original, event, id = -2) =>
    original(event, id === -2 ? currentId(event) : id),
  )
  handleBrowserRequest(ses, 'tabs.query', async (original, event, info) => {
    const query = (info ?? {}) as chrome.tabs.QueryInfo & { splitViewId?: number }
    if (
      query.splitViewId !== undefined &&
      (!Number.isInteger(query.splitViewId) || query.splitViewId < -1)
    )
      throw Error('Invalid split view ID.')
    const current = currentId(event)
    const last = store.lastFocusedWindowId
    const request = query.windowId === -2 ? { ...query, windowId: current } : query
    const result = (await original(event, request)) as chrome.tabs.Tab[]
    return result.filter((tab) => {
      if (
        query.splitViewId !== undefined &&
        query.splitViewId !== (tab as chrome.tabs.Tab & { splitViewId: number }).splitViewId
      )
        return false
      if (query.index !== undefined && query.index !== tab.index) return false
      if (query.windowType !== undefined) {
        const win = store.getWindowById(tab.windowId)
        if (!win || query.windowType !== extensionWindowType(win)) return false
      }
      return (
        (query.currentWindow === undefined || query.currentWindow === (tab.windowId === current)) &&
        (query.lastFocusedWindow === undefined || query.lastFocusedWindow === (tab.windowId === last))
      )
    })
  })
}
