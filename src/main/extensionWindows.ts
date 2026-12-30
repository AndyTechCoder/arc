import { screen, webContents, type BaseWindow, type Session, type WebContents } from 'electron'
import { optionsAddress, packageId } from '../shared/extensionOptions'
import { currentExtensionDocument } from './extensionDocuments'
import { bindResources, packagePage, resources } from './extensionResources'
import { bindOptions } from './extensionOptions'
import { searchURL, webURL } from '../shared/urls'
import type { TabChange } from '../shared/bridge'
import { uid } from '../shared/workspace'
import { createWithOpener, extensionInsertion, tabOpenerId } from './extensionTabs'
import { moveWindowTabs } from './extensionWindowMove'
import { splitForNewTab, type TabCreate } from './extensionSplits'
import { hasExtensionPermission } from './extensionPermissions'
import { bindDiscard } from './extensionDiscard'
import { discardedURL, resumeDiscarded } from './discardedPage'
import { bindTabMethods } from './extensionTabMethods'
import { bindWindowQueries, callingTab, callingWindow, markPopup } from './extensionWindowQueries'
import { bindWindowState } from './extensionWindowState'
import { windowEdit } from './extensionWindowFrame'
import { tabZoom } from './extensionZoom'
import { setDiscardable, watchRetention } from './extensionRetention'
import {
  extensionHost,
  extensionCaller,
  handleBrowserRequest,
  addExtensionRequest,
  selectedExtensionProfile,
} from './extensionHost'
import { restoreFrame, type Reopening } from './windowSession'
import { fromGuest, hostOfGuest, send, windows, type WindowContext } from './windows'

type Opener = (
  options: { mode: 'blank'; profileId: string },
  display: Partial<Reopening>,
) => WindowContext
let openWindow: Opener
export function setExtensionOpener(open: Opener) {
  openWindow = open
}

const tickets = new Map<
  string,
  {
    window: WindowContext
    session: Session
    guest?: WebContents
    finish: (tab: WebContents) => void
    cancel: () => void
  }
>()
export function tabReady(ctx: WindowContext, key: string, id: number) {
  const ticket = tickets.get(key)
  const tab = webContents.fromId(id)
  if (
    !ticket ||
    ticket.window !== ctx ||
    !tab ||
    (ticket.guest && ticket.guest !== tab) ||
    tab.session !== ticket.session ||
    hostOfGuest(tab) !== ctx.window.webContents
  )
    return
  ticket.finish(tab)
}

function checkOpener(ses: Session, target: WindowContext | undefined, id: number, child?: WebContents) {
  const parent = Number.isSafeInteger(id) && id > 0 && extensionHost(ses)?.ctx?.store.getTabById(id)
  if (!parent || parent.isDestroyed() || parent.session !== ses)
    throw Error('No tab with id: ' + id + '.')
  if (parent === child) throw Error("Cannot set a tab's opener to itself.")
  if (!target || fromGuest(parent) !== target)
    throw Error('Tab opener must be in the same window as the updated tab.')
}

function openTab(
  target: WindowContext,
  ses: Session,
  profileId: string,
  request: TabCreate,
  duplicate?: number,
) {
  const { url = 'about:blank', active, pinned, index } = request
  if (target.window.isDestroyed() || !(validURL(url) || resources(ses)?.requested(url)))
    throw Error('This tab cannot be opened.')
  const { openerTabId } = request
  if (openerTabId !== undefined) checkOpener(ses, target, openerTabId)
  const split = splitForNewTab(ses, target, request)
  const pin = split
    ? split.position.zone === 'pinned'
    : target.options.mode === 'browser' && pinned === true
  const position = split ? undefined : extensionInsertion(target, ses, profileId, pin, index)
  const create = (pageId?: string) =>
    requestTab(target, ses, (key) =>
      send(target, 'extensionTab', {
        profileId,
        pageId,
        key,
        url,
        active: active !== false,
        pinned: pin,
        index: position,
        split,
        duplicate,
        openerTabId,
      }),
    )
  return openerTabId !== undefined && duplicate === undefined ? createWithOpener(create) : create()
}

export function cancelTabRequest(ctx: WindowContext, key: string) {
  const ticket = tickets.get(key)
  if (ticket?.window === ctx) ticket.cancel()
}

export function requestTab(
  target: WindowContext,
  ses: Session,
  dispatch: (key: string) => void,
  guest?: WebContents,
) {
  const key = uid()
  return new Promise<WebContents>((resolve, reject) => {
    const cancel = () => {
      cleanup()
      reject(Error('Tab could not be opened.'))
    }
    const timeout = setTimeout(cancel, 20_000)
    const cleanup = () => {
      tickets.delete(key)
      clearTimeout(timeout)
      target.window.off('closed', cancel)
      guest?.off('destroyed', cancel)
    }
    tickets.set(key, {
      window: target,
      session: ses,
      guest,
      cancel,
      finish: (wc) => {
        cleanup()
        resolve(wc)
      },
    })
    target.window.once('closed', cancel)
    guest?.once('destroyed', cancel)
    dispatch(key)
  })
}

function isBrowserId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id <= 0x7fffffff
}

// Validate the full patch before pinning a tab, changing the selection,
// or navigating. Older extensions still use selected as an alias for active.
function tabUpdate(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error('Expected tab update properties.')
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (key === 'url') {
      if (typeof value !== 'string') throw Error('Expected a URL.')
    } else if (key === 'openerTabId') {
      if (!isBrowserId(value)) throw Error('Expected an opener tab ID.')
    } else if (
      ['active', 'selected', 'highlighted', 'pinned', 'muted', 'autoDiscardable'].includes(key)
    ) {
      if (typeof value !== 'boolean') throw Error('Expected a boolean ' + key + ' value.')
    } else throw Error('Unexpected tab update property: ' + key + '.')
  }
  return raw as chrome.tabs.UpdateProperties
}

function validURL(url: unknown): url is string {
  return typeof url === 'string' && (url === 'about:blank' || !!webURL(url))
}

export function extensionWindows(ctx: WindowContext, ses: Session, profileId: string) {
  const packages = bindResources(ses, ctx.library, profileId)
  const candidates = () =>
    [...windows.values()].filter(
      (c) =>
        c.shared === ctx.shared &&
        !c.window.isDestroyed() &&
        ((c.options.mode === 'browser' && c.store.data.spaces.some((s) => s.profileId === profileId)) ||
          (c.options.mode === 'blank' && c.options.profileId === profileId)),
    )
  const owner = () => {
    const available = candidates()
    const previous = extensionHost(ses)?.ctx?.store.lastFocusedWindowId
    return (
      available.find((c) => c.window.isFocused()) ??
      available.find((c) => c.window.id === previous) ??
      available[0]
    )
  }
  async function createTab(request: chrome.tabs.CreateProperties): Promise<[WebContents, BaseWindow]> {
    const { windowId } = request
    const target =
      windowId === undefined || windowId === -2
        ? owner()
        : candidates().find((c) => c.window.id === windowId)
    if (!target) throw Error('Window is no longer available.')
    return [await openTab(target, ses, profileId, request), target.window]
  }

  async function replaceExtension(tab: WebContents, url: string) {
    const target = fromGuest(tab)
    if (!target || target.shared !== ctx.shared || tab.session !== ses || !webURL(url))
      throw Error('This address cannot be opened.')
    const oldId = tab.id
    const next = await requestTab(target, ses, (key) =>
      send(target, 'extensionTab', {
        replaceExtension: oldId,
        profileId,
        key,
        url,
        pinned: false,
        active: false,
      }),
    )
    // The new web view starts without any of the extension document's
    // privileges. An extension holding the old tab ID can follow the swap.
    extensionHost(ses)?.ctx?.router.broadcastEvent('tabs.onReplaced', next.id, oldId)
    return next
  }

  async function createWindow(details: chrome.windows.CreateData = {}) {
    const from = owner()
    const urls = Array.isArray(details.url) ? details.url : [details.url ?? 'about:blank']
    if (
      !from ||
      details.incognito ||
      (details.tabId !== undefined &&
        (details.url !== undefined || !Number.isSafeInteger(details.tabId))) ||
      (details.type && details.type !== 'normal' && details.type !== 'popup') ||
      urls.length > 32 ||
      !urls.every((url) => validURL(url) || packages.requested(url))
    )
      throw Error('This window cannot be opened.')
    const guest =
      details.tabId === undefined ? undefined : extensionHost(ses)?.ctx?.store.getTabById(details.tabId)
    const source = guest && !guest.isDestroyed() && guest.session === ses ? fromGuest(guest) : undefined
    if (details.tabId !== undefined && (!source || !candidates().includes(source)))
      throw Error('Tab is no longer available.')
    if (!urls.length) urls.push('about:blank')
    const bounds = from.window.getNormalBounds()
    const { left, top, width, height, state, focused } = details
    const initial = { ...bounds, x: bounds.x + 22, y: bounds.y + 22 }
    const displays = screen.getAllDisplays().map((d) => d.workArea)
    const { frame } = windowEdit({ left, top, width, height, state, focused }, initial, displays, {
      width: 590,
      height: 360,
    })
    // Use the ordinary standalone browser. Its temporary sidebar shares
    // this Profile's browsing session and always keeps the origin visible.
    const target = openWindow(
      { mode: 'blank', profileId },
      {
        frame: frame ?? restoreFrame(initial, displays),
        inactive: focused === false,
        maximized: state === 'maximized',
        minimized: state === 'minimized',
        fullscreen: state === 'fullscreen',
      },
    )
    if (details.type === 'popup') markPopup(target.window)
    if (guest && source) {
      try {
        if (!moveWindowTabs(ses, target, [{ context: source, guest }], 0))
          throw Error('Only a live Today tab can be moved into a new window.')
        return target.window
      } catch (error) {
        if (!target.window.isDestroyed()) target.window.close()
        throw error
      }
    }
    for (const [index, url] of urls.entries())
      await openTab(target, ses, profileId, { url, active: index === 0, index })
    return target.window
  }

  function removeWindow(window: BaseWindow) {
    if (window.isDestroyed()) return
    const target = candidates().find((c) => c.window === window)
    // An ordinary Arc window can contain unrelated Profiles. Only close
    // a standalone window belonging to this Profile. Use the same native
    // close path as the traffic light so beforeunload still has a say.
    if (target?.options.mode === 'blank') target.window.close()
  }

  // guestInfo acknowledges a tab update after React has rendered the
  // new state. Serialize requests per guest to prevent a batched render
  // from swallowing the first acknowledgement.
  const changes = new WeakMap<WebContents, Promise<unknown>>()
  function change(tab: WebContents, details: TabChange, check?: () => void) {
    const job = async () => {
      // The per-tab queue can outlast the permission that submitted this
      // request. Never defer a protected edit into a loading sidebar.
      check?.()
      const context = fromGuest(tab)
      if (check && !context?.ready) throw Error('The sidebar is unavailable.')
      if (!context || context.shared !== ctx.shared || tab.session !== ses) return
      // An earlier setZoomSettings can still be waiting for its render
      // when a worker submits the next zoom request without awaiting it.
      if (details.zoom && 'factor' in details.zoom && tabZoom(tab)?.mode === 'disabled')
        throw Error('Zoom is disabled on this tab.')
      await requestTab(
        context,
        ses,
        (key) => send(context, 'extensionTabState', { key, id: tab.id, ...details }),
        tab,
      )
    }
    const result = (changes.get(tab) ?? Promise.resolve()).then(job, job)
    changes.set(tab, result)
    return result
  }

  function bind() {
    const store = extensionHost(ses)?.ctx?.store
    if (!store) return
    bindDiscard(ses, profileId, candidates, requestTab)
    const highlight = bindTabMethods(ses, candidates, owner, change, async (context, guest, caller) => {
      const openerTabId = tabOpenerId(guest)
      const current = currentExtensionDocument(guest)
      if (!current)
        return openTab(
          context,
          ses,
          profileId,
          { url: discardedURL(guest) ?? guest.getURL(), active: true, openerTabId },
          guest.id,
        )
      if (packageId(current.address) !== caller.id) throw Error('This tab cannot be duplicated.')
      const url = packages.request(caller.id, guest.getURL())
      try {
        return await openTab(context, ses, profileId, { url, active: true, openerTabId }, guest.id)
      } finally {
        packages.release(url)
      }
    })
    bindOptions(ses, profileId, owner, candidates, store.tabs, (target, ext) =>
      requestTab(target, ses, (key) =>
        send(target, 'extensionTab', {
          key,
          profileId,
          url: optionsAddress(ext.id),
          optionsTitle: ext.name,
          active: true,
          pinned: false,
        }),
      ),
    )
    // Resolve package-relative addresses before the host normalizes them.
    // Forward only newly issued handles. A direct arc:// address, even
    // one pointing at another live request, is not a package document.
    for (const method of ['tabs.create', 'windows.create']) {
      handleBrowserRequest(ses, method, async (original, event, raw) => {
        if (method === 'tabs.create') {
          const tab = raw as TabCreate | undefined
          if (
            tab?.splitWithTabId !== undefined &&
            tab.windowId !== undefined &&
            tab.windowId !== -2 &&
            (!Number.isSafeInteger(tab.windowId) || tab.windowId <= 0)
          )
            throw Error('Invalid window ID.')
          const caller = callingWindow(ses, event)
          if (caller && (tab?.windowId === undefined || tab.windowId === -2))
            raw = { ...tab, windowId: caller.id }
        }
        const details = raw as chrome.windows.CreateData | undefined
        const url = details?.url
        if (!url || validURL(url)) return original(event, raw)
        if (Array.isArray(url) && (method !== 'windows.create' || url.length > 32))
          throw Error('Invalid URL list.')
        const { id } = extensionCaller(event)
        if (!ses.extensions.getExtension(id)) throw Error('This extension is unavailable.')
        const issued: string[] = []
        const resolve = (value: string) => {
          if (validURL(value)) return value
          const address = packages.request(id, value)
          issued.push(address)
          return address
        }
        try {
          const addresses = Array.isArray(url) ? url.map(resolve) : resolve(url)
          return await original(event, { ...details, url: addresses })
        } finally {
          for (const address of issued) packages.release(address)
        }
      })
    }
    addExtensionRequest(ses, 'search.query', async (event, raw) => {
      const { extension } = event
      if (!hasExtensionPermission(ses, extension, 'search'))
        throw Error('This extension needs the search permission.')
      const { tabId, disposition, text } = (raw ?? {}) as chrome.search.QueryInfo
      if (typeof text !== 'string' || !text.length) throw Error('Empty text parameter.')
      if (text.length > 65536) throw Error('Search text is too long.')
      if (tabId !== undefined && disposition !== undefined)
        throw Error("Cannot set both 'disposition' and 'tabId'.")
      if (disposition !== undefined && !['CURRENT_TAB', 'NEW_TAB', 'NEW_WINDOW'].includes(disposition))
        throw Error('Invalid search disposition.')
      const profile = ctx.shared.data.profiles.find((p) => p.id === profileId)
      // Use the selected engine with the entire query as literal text.
      // An address-looking term must not turn into a direct navigation.
      const url = profile && searchURL(text, profile)
      if (!url) throw Error('Missing default search provider.')
      if (disposition === 'NEW_WINDOW') {
        await createWindow({ url })
        return
      }
      if (disposition === 'NEW_TAB') {
        await createTab({ url, active: true, windowId: callingWindow(ses, event)?.id })
        return
      }
      // A packaged extension page can issue a query while another tab
      // or window is in front. Only detached pages and workers fall back
      // to the active tab of the last focused browser.
      const sender = callingTab(ses, event)
      const target = sender ? undefined : owner()
      const current = target && selectedExtensionProfile(target, profileId)
      const tab =
        tabId === undefined
          ? (sender ?? (current && store.getActiveTabFromWindow(target.window)))
          : Number.isSafeInteger(tabId) && store.getTabById(tabId)
      if (!tab && tabId === undefined && current) {
        await createTab({ url, windowId: target.window.id, active: true })
        return
      }
      if (
        !tab ||
        tab.isDestroyed() ||
        tab.session !== ses ||
        !store.tabs.has(tab) ||
        fromGuest(tab)?.shared !== ctx.shared
      )
        throw Error(tabId === undefined ? 'No active browser.' : 'No such tab in this Profile.')
      if (currentExtensionDocument(tab)) await replaceExtension(tab, url)
      else await tab.loadURL(url)
    })
    store.on('window-added', (win) => {
      const id = win.id
      if (win.isFocused()) store.lastFocusedWindowId = id
      win.once('closed', () => {
        if (store.lastFocusedWindowId !== id) return
        const next =
          candidates().find((c) => c.window !== win && c.window.isFocused()) ??
          candidates().find((c) => c.window !== win)
        store.lastFocusedWindowId = next?.window.id
      })
    })
    bindWindowQueries(ses, candidates)
    bindWindowState(ses, profileId, candidates)
    watchRetention(ses)
    handleBrowserRequest(ses, 'tabs.get', (original, event, id) => {
      if (!isBrowserId(id)) throw Error('Expected a tab ID.')
      if (!store.getTabById(id)) throw Error('No tab with id: ' + id + '.')
      return original(event, id)
    })
    handleBrowserRequest(ses, 'tabs.update', async (original, event, first, second) => {
      const caller = callingWindow(ses, event)
      const tab =
        typeof first === 'number'
          ? store.getTabById(first)
          : caller
            ? store.getActiveTabFromWindow(caller)
            : store.getActiveTabOfCurrentWindow()
      if (!tab || tab.isDestroyed()) {
        if (typeof first === 'number') throw Error('No tab with id: ' + first + '.')
        throw Error('No active tab.')
      }
      const props = tabUpdate(typeof first === 'number' ? second : first)
      const active = props.active ?? props.selected ?? false
      let url = props.url
      if (url !== undefined && !validURL(url)) {
        const { id } = extensionCaller(event)
        const current = currentExtensionDocument(tab)
        const destination = current && packageId(current.address) === id && packagePage(id, url)
        if (!destination) throw Error('This address cannot be opened.')
        url = destination.href
      }
      const openerTabId = props.openerTabId
      const validate =
        openerTabId === undefined ? undefined : () => checkOpener(ses, fromGuest(tab), openerTabId, tab)
      validate?.()
      if (props.highlighted !== undefined) await highlight?.(tab, props.highlighted)
      const { pinned: pin, muted: mute } = props
      if (pin !== undefined || mute !== undefined || openerTabId !== undefined)
        await change(tab, { pinned: pin, muted: mute, openerTabId }, validate)
      if (tab.isDestroyed()) return
      if (
        props.autoDiscardable !== undefined &&
        tab.session === ses &&
        fromGuest(tab)?.shared === ctx.shared
      ) {
        const { id } = (event as { extension: Electron.Extension }).extension
        if (ses.extensions.getExtension(id)) setDiscardable(tab, id, props.autoDiscardable)
      }
      // The page applies the effective sound policy, including blocked
      // sites. Never override that decision with a direct unmute.
      if (url && webURL(url) && currentExtensionDocument(tab)) {
        const next = await replaceExtension(tab, url)
        return original(event, next.id, { active })
      }
      if (url || active) resumeDiscarded(tab, !!url)
      return original(event, tab.id, { url, active })
    })
    handleBrowserRequest(ses, 'tabs.remove', (_original, _event, ids) => {
      const tabs: unknown[] = Array.isArray(ids) ? Array.from(ids) : [ids]
      // Chrome validates the whole signature before the first close.
      // Once accepted it closes in order up to the first stale ID.
      if (!tabs.every(isBrowserId)) throw Error('Expected tab IDs.')
      const closing = new Set<number>()
      for (const id of tabs) {
        const tab = store.getTabById(id)
        const context = tab && fromGuest(tab)
        if (!context || !tab || context.shared !== ctx.shared || tab.session !== ses || closing.has(id))
          throw Error('No tab with id: ' + id + '.')
        closing.add(id)
        send(context, 'closeGuest', id)
      }
    })
    // The host's default path removes the window from its registry and
    // fires onRemoved before a native close can be confirmed. Leave that
    // to the actual closed event, including when a page vetoes the close.
    handleBrowserRequest(ses, 'windows.remove', (_original, _event, id) => {
      // Unlike windows.get and windows.update, remove requires a concrete ID.
      if (!isBrowserId(id)) throw Error('Expected a window ID.')
      const target = candidates().find((c) => c.window.id === id)
      if (!target) throw Error('No window with id: ' + id + '.')
      removeWindow(target.window)
    })
  }
  return { owner, bind, impl: { createTab, createWindow, removeWindow } }
}
