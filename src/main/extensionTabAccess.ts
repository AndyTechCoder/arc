import { replacingTab } from './discardedPage'
import { pendingOpener } from './extensionTabs'
import { hasOptional } from './extensionPermissions'
import { offerCapture, revokeCapture } from './extensionCapture'
import { whenExtensionUnloads } from './extensionEvents'
import { whenMainCommit } from './windows'
import type { Extension, Session, WebContents } from 'electron'
import { extensionAccess } from '../shared/extensionActions'
import { extensionCaller, extensionHost, handleBrowserRequest } from './extensionHost'

// A user invocation grants a single tab, not every tab at this origin.
// Keep grants on the live guest so they follow a tab moved between windows.
const clicked = new WeakMap<WebContents, Map<string, string>>()
const strings = (list: unknown): string[] =>
  Array.isArray(list) ? list.filter((value) => typeof value === 'string') : []

function revokeOnNavigation(guest: WebContents, entries: Map<string, string>) {
  whenMainCommit(guest, () => {
    // A source viewer has no site grant, even when it requested the
    // same page that was active when the extension was invoked.
    const current = URL.parse(guest.getURL())?.origin
    for (const [owner, origin] of entries) if (current !== origin) entries.delete(owner)
  })
}

export function grantActiveTab(id: string, guest: WebContents) {
  if (guest.isDestroyed()) return
  const ses = guest.session
  const ext = ses.extensions.getExtension(id)
  if (!ext || !extensionHost(ses)?.ctx?.store.tabs.has(guest)) return
  const permissions = strings(ext.manifest.permissions)
  const url = guest.getURL()
  offerCapture(ext, guest)
  if (extensionAccess({ permissions }, url) !== 'click') return
  let grants = clicked.get(guest)
  if (!grants) {
    const entries = new Map<string, string>()
    clicked.set(guest, entries)
    revokeOnNavigation(guest, entries)
    grants = entries
  }
  grants.set(id, new URL(url).origin)
}

export function hasActiveTabGrant(ext: Extension, guest: WebContents) {
  const grant = clicked.get(guest)?.get(ext.id)
  return !!grant && !guest.isDestroyed() && grant === URL.parse(guest.getURL())?.origin
}

export function readable(
  ext: Extension,
  url: string,
  guest?: WebContents,
  ses = guest && !guest.isDestroyed() ? guest.session : undefined,
) {
  const permissions = strings(ext.manifest.permissions)
  if (
    permissions.includes('tabs') ||
    (ses && hasOptional(ses, ext, 'tabs')) ||
    url.startsWith('chrome-extension://' + ext.id + '/')
  )
    return true
  const hosts = [
    ...permissions.filter((p) => p.includes('://') || p === '<all_urls>'),
    ...strings(ext.manifest.host_permissions),
  ]
  if (extensionAccess({ hosts }, url) !== 'none') return true
  const origin = guest && clicked.get(guest)?.get(ext.id)
  return !!origin && origin === URL.parse(url)?.origin
}

type Tab = Record<string, unknown>
function withoutPage(tab: Tab) {
  const copy = { ...tab }
  delete copy.url
  delete copy.pendingUrl
  delete copy.favIconUrl
  delete copy.title
  return copy
}
function pageAllowed(ext: Extension, tab: Tab, guest?: WebContents) {
  return typeof tab.url === 'string' && readable(ext, tab.url, guest)
}
function forExtension(ext: Extension, tab: Tab, guest?: WebContents) {
  if (!pageAllowed(ext, tab, guest)) return withoutPage(tab)
  const copy = { ...tab }
  if (typeof copy.pendingUrl === 'string' && !readable(ext, copy.pendingUrl, guest))
    delete copy.pendingUrl
  return copy
}

export function describeExtensionTab(guest: WebContents, ext: Extension) {
  if (guest.isDestroyed()) throw Error('Tab is no longer available.')
  const details = extensionHost(guest.session)?.ctx?.store.tabDetailsCache.get(guest.id)
  if (!details) throw Error('Tab is no longer available.')
  return forExtension(ext, details, guest)
}

export function bindTabAccess(ses: Session) {
  const host = extensionHost(ses)?.ctx
  if (!host) return
  const { store, router } = host
  const owner = (tab: Tab) => (typeof tab.id === 'number' ? store.getTabById(tab.id) : undefined)
  const visible = (ext: Extension, tab: Tab) => forExtension(ext, tab, owner(tab))
  whenExtensionUnloads(ses, (ext) => {
    for (const guest of store.tabs) {
      clicked.get(guest)?.delete(ext.id)
      revokeCapture(guest, ext.id)
    }
  })
  // Host snapshots are shared between extensions. Filter copies at the
  // response boundary and never alter the cached tab or change record.
  for (const name of [
    'tabs.get',
    'tabs.getCurrent',
    'tabs.query',
    'tabs.getAllInWindow',
    'tabs.create',
    'tabs.update',
  ]) {
    handleBrowserRequest(ses, name, async (original, event, ...args) => {
      const ext = extensionCaller(event)
      const result = (await original(event, ...args)) as Tab | Tab[] | undefined
      if (!Array.isArray(result)) return result && visible(ext, result)
      const query = name === 'tabs.query' ? (args[0] as chrome.tabs.QueryInfo | undefined) : undefined
      const filter = query?.title !== undefined || query?.url !== undefined
      return result
        .filter((tab) => !filter || pageAllowed(ext, tab, owner(tab)))
        .map((tab) => visible(ext, tab))
    })
  }
  for (const name of [
    'windows.get',
    'windows.getCurrent',
    'windows.getLastFocused',
    'windows.getAll',
    'windows.create',
    'windows.update',
  ]) {
    handleBrowserRequest(ses, name, async (original, event, ...args) => {
      const ext = extensionCaller(event)
      type Info = { tabs?: Tab[] }
      const result = (await original(event, ...args)) as Info | Info[] | undefined
      const window = (win: Info) =>
        win.tabs ? { ...win, tabs: win.tabs.map((tab) => visible(ext, tab)) } : win
      return Array.isArray(result) ? result.map(window) : result && window(result)
    })
  }

  const send = router.sendEvent.bind(router)
  router.sendEvent = (id, name, ...args) => {
    if (name === 'browserAction.onClicked' && args[0]) {
      const ext = ses.extensions.getExtension(id)
      if (ext) send(id, name, visible(ext, args[0] as Tab))
      return
    }
    send(id, name, ...args)
  }
  const broadcast = router.broadcastEvent.bind(router)
  router.broadcastEvent = (name, ...args) => {
    if (replacingTab(ses, name, args)) return
    if (name === 'windows.onCreated' || name === 'windows.onBoundsChanged') {
      const win = { ...(args[0] as Tab) }
      delete win.tabs
      broadcast(name, win)
      return
    }
    if (name !== 'tabs.onUpdated' && name !== 'tabs.onCreated') return broadcast(name, ...args)
    const listeners = router.listeners.get(name)
    if (!listeners?.length) return
    const tab = args[name === 'tabs.onCreated' ? 0 : 2] as Tab
    if (!tab) return
    const guest = owner(tab)
    for (const id of new Set(listeners.map((listener) => listener.extensionId))) {
      const ext = ses.extensions.getExtension(id)
      if (!ext) continue
      const result = forExtension(ext, tab, guest)
      if (name === 'tabs.onCreated') {
        if (guest && pendingOpener(guest)) delete result.openerTabId
        send(id, name, result)
      } else {
        const change = args[1] as Tab
        const safe = pageAllowed(ext, tab, guest) ? change : withoutPage(change)
        if (Object.keys(safe).length) send(id, name, args[0], safe, result)
      }
    }
  }
}
