import { optionalRights } from '../shared/extensionRights'
import { BrowserWindow, type Session } from 'electron'
import type { ActionDetails } from '../shared/extensionActions'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { WindowContext } from './windows'

export function selectedExtensionProfile(ctx: WindowContext, profileId: string) {
  if (ctx.window.isDestroyed() || !ctx.ready) return false
  if (ctx.options.mode === 'blank') return ctx.options.profileId === profileId
  return (
    ctx.options.mode === 'browser' &&
    ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)?.profileId === profileId
  )
}

export function extensionFocused(ctx: WindowContext, ses: Session, id: string) {
  if (ctx.window.isDestroyed()) return false
  if (ctx.window.isFocused()) return true
  const page = BrowserWindow.getFocusedWindow()?.webContents
  if (!page || page.isDestroyed() || page.session !== ses) return false
  const url = URL.parse(page.getURL())
  return url?.protocol === 'chrome-extension:' && url.hostname === id
}

type Handler = (event: ExtensionCaller, ...args: unknown[]) => unknown
type ExtensionListener = { extensionId: string } & (
  { type: 'frame'; host: Electron.WebContents } | { type: 'service-worker' }
)
export type ExtensionCaller = { extension: Electron.Extension } & (
  | { type: 'frame'; sender: Electron.WebContents }
  | { type: 'service-worker'; sender: Electron.ServiceWorkerMain }
)

// Adapt the pinned host implementation here. Its public API has no entry
// points for action menus, binding a command or dispatching its event.
export function extensionHost(ses: Session) {
  type Button = ActionDetails & {
    icon?: unknown
    tabs: Record<number, ActionDetails & { icon?: unknown }>
  }
  type Host = {
    ctx?: {
      store: {
        getCurrentWindow(): Electron.BaseWindow | undefined
        getWindowById(id: number): Electron.BaseWindow | undefined
        getActiveTabFromWindow(win: Electron.BaseWindow): Electron.WebContents | undefined
        on(event: 'active-tab-changed', callback: () => void): void
        on(event: 'tab-added', callback: (tab: Electron.WebContents) => void): void
        on(event: 'window-added', callback: (win: Electron.BaseWindow) => void): void
        windows: Set<Electron.BaseWindow>
        getTabById(id: number): Electron.WebContents | undefined
        getActiveTabOfCurrentWindow(): Electron.WebContents | undefined
        lastFocusedWindowId?: number
        tabs: Set<Electron.WebContents>
        windowDetailsCache: Map<number, Record<string, unknown>>
        tabDetailsCache: Map<number, Record<string, unknown>>
        tabToWindow: WeakMap<Electron.WebContents, Electron.BaseWindow>
        windowToActiveTab: WeakMap<Electron.BaseWindow, Electron.WebContents>
        addWindow(win: Electron.BaseWindow): void
      }
      router: {
        handlers: Map<string, { callback: Handler; extensionContext: boolean; allowRemote: boolean }>
        addListener(listener: ExtensionListener, id: string, event: string): void
        filterListeners(predicate: (listener: ExtensionListener) => boolean): void
        listeners: Map<string, ExtensionListener[]>
        handle(
          name: string,
          callback: (event: ExtensionCaller, ...args: unknown[]) => unknown,
          options: { extensionContext: true; allowRemote: false },
        ): void
        broadcastEvent(event: string, ...args: unknown[]): void
        sendEvent(id: string, event: string, ...args: unknown[]): void
      }
    }
    api?: {
      windows?: {
        createWindowDetails(win: Electron.BaseWindow): chrome.windows.Window
        onFocusChanged(id: number): void
        onBoundsChanged(id: number): void
      }
      browserAction?: {
        actionMap: Map<string, Button>
        getAction(id: string): Button
        onUpdate(): void
      }
    }
  }
  return ElectronChromeExtensions.fromSession(ses) as unknown as Host | undefined
}

// A worker's final listener messages can arrive during the gap between
// removeExtension and the next load. The host throws on an unregistered
// ID, turning a routine reload into an uncaught main-process exception.
// Only forward listeners for packages still registered in this Session.
export function bindExtensionListeners(ses: Session) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const pages = new WeakSet<Electron.WebContents>()
  const add = router.addListener.bind(router)
  router.addListener = (listener, id, event) => {
    if (listener.extensionId !== id || typeof event !== 'string') return
    const ext = ses.extensions.getExtension(id)
    if (!ext) return
    for (const permission of [
      'webNavigation',
      'downloads',
      'management',
      'bookmarks',
      'readingList',
      'tts',
      'tabGroups',
      'contextMenus',
    ])
      if (
        event.startsWith(permission + '.') &&
        (!Array.isArray(ext.manifest.permissions) || !ext.manifest.permissions.includes(permission)) &&
        // Workers subscribe at startup. A declared optional listener can
        // stay dormant until approval. Delivery rechecks live access.
        !optionalRights(ext.manifest).includes(permission)
      )
        return
    if (listener.type === 'frame') {
      const page = listener.host
      if (!page || page.isDestroyed() || page.session !== ses) return
      const url = URL.parse(page.getURL())
      if (url?.protocol !== 'chrome-extension:' || url.hostname !== id) return
      if (!pages.has(page)) {
        pages.add(page)
        // The host removes listeners on destruction only. A WebContents
        // can survive its document. Drop subscriptions on a successful
        // top-level commit, never on a canceled link or a fragment change.
        page.on('did-navigate', () => {
          router.filterListeners((entry) => entry.type !== 'frame' || entry.host !== page)
        })
      }
    }
    add(listener, id, event)
  }
}

// The last live page can close while the window remains open in Arc.
// The host forgets the window then, but its event handlers remain bound.
// Rejoin the same registry without adding a second set of listeners.
const observedWindows = new WeakMap<Session, WeakSet<Electron.BaseWindow>>()
export function enterTabWindow(ses: Session, win: Electron.BaseWindow) {
  let seen = observedWindows.get(ses)
  if (!seen) observedWindows.set(ses, (seen = new WeakSet()))
  if (seen.has(win)) {
    const store = extensionHost(ses)?.ctx?.store
    if (!store || store.windows.has(win)) return
    store.windows.add(win)
    store.windowDetailsCache.delete(win.id)
    if (win.isFocused()) store.lastFocusedWindowId = win.id
  } else seen.add(win)
}

// The pinned extension host has no reparent API. Removing and registering
// the same tab a second time would close it and stack navigation observers.
// Keep the tab ID, update the existing record and deliver detach/attach.
export function moveExtensionTab(
  tab: Electron.WebContents,
  win: Electron.BaseWindow,
  reorder?: () => void,
) {
  const context = extensionHost(tab.session)?.ctx
  if (!context) return reorder?.()
  const { store, router } = context
  const prior = store.tabToWindow.get(tab)
  if (!prior || prior === win || prior.isDestroyed() || win.isDestroyed()) return reorder?.()
  const detail = store.tabDetailsCache.get(tab.id)
  const oldPosition = detail?.index ?? -1
  if (store.windowToActiveTab.get(prior) === tab) store.windowToActiveTab.delete(prior)
  enterTabWindow(tab.session, win)
  store.addWindow(win)
  store.tabToWindow.set(tab, win)
  if (detail) Object.assign(detail, { windowId: win.id, active: false, highlighted: false })
  // A batch reorders the windows once, then publishes each intermediate
  // detach and attach in the request's order after all mappings are valid.
  if (!reorder) return
  reorder()
  router.broadcastEvent('tabs.onDetached', tab.id, { oldWindowId: prior.id, oldPosition })
  router.broadcastEvent('tabs.onAttached', tab.id, {
    newWindowId: win.id,
    newPosition: detail?.index ?? 0,
  })
}

// Preserve the host's session, sender and permission checks. Adapt only
// the registered callback, once an extension request has passed them.
export function handleBrowserRequest(
  ses: Session,
  name: string,
  invoke: (original: Handler, ...args: Parameters<Handler>) => unknown,
) {
  const entry = extensionHost(ses)?.ctx?.router.handlers.get(name)
  if (!entry?.extensionContext || entry.allowRemote) return
  const original = entry.callback
  entry.callback = (...args) => invoke(original, ...args)
}

export function extensionCaller(event: unknown) {
  const call = event as ExtensionCaller
  const ext = call.extension
  const source = call.type === 'frame' ? call.sender.getURL() : call.sender.scope
  const url = URL.parse(source)
  if (!ext || url?.protocol !== 'chrome-extension:' || url.hostname !== ext.id)
    throw Error('This command requires an extension page or worker.')
  return ext
}

// For browser methods we add to the host, require an extension document
// or a background worker under that extension's own origin.
export function addExtensionMethod(
  ses: Session,
  name: string,
  run: (extension: Electron.Extension, ...args: unknown[]) => unknown,
) {
  addExtensionRequest(ses, name, (event, ...args) => run(event.extension, ...args))
}

export function addExtensionRequest(ses: Session, name: string, run: Handler) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router || router.handlers.has(name)) return
  router.handle(
    name,
    (event, ...args) => {
      extensionCaller(event)
      return run(event, ...args)
    },
    {
      extensionContext: true,
      allowRemote: false,
    },
  )
}
