import type { Extension, Session, WebContents } from 'electron'
import { changeTabWindow, detectTabLanguage, planExtensionMove } from './extensionTabs'
import { zoomSettings, readZoomMode } from '../shared/extensionZoom'
import { tabZoom, watchZoomOwners, zoomHost } from './extensionZoom'
import { bindGroups } from './extensionGroups'
import { bindHighlights } from './extensionSelection'
import { guestPreferences } from './guestInfo'
import { webURL } from '../shared/urls'
import type { TabChange } from '../shared/bridge'
import { extensionAccess } from '../shared/extensionActions'
import { addExtensionMethod, extensionHost } from './extensionHost'
import { fromGuest, type WindowContext } from './windows'

export function readable(ext: Extension, url: string) {
  const strings = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((value) => typeof value === 'string') : []
  const permissions = strings(ext.manifest.permissions)
  const hosts = [
    ...permissions.filter((p) => p.includes('://') || p === '<all_urls>'),
    ...strings(ext.manifest.host_permissions),
  ]
  return permissions.includes('tabs') || extensionAccess({ hosts }, url) !== 'none'
}

export function describeExtensionTab(guest: WebContents, ext: Extension) {
  if (guest.isDestroyed()) throw Error('Tab is no longer available.')
  const details = extensionHost(guest.session)?.ctx?.store.tabDetailsCache.get(guest.id)
  if (!details) throw Error('Tab is no longer available.')
  const tab = { ...details }
  if (!readable(ext, guest.getURL())) {
    delete tab.url
    delete tab.pendingUrl
    delete tab.favIconUrl
    delete tab.title
  }
  return tab
}

export function bindTabMethods(
  ses: Session,
  candidates: () => WindowContext[],
  owner: () => WindowContext | undefined,
  change: (guest: WebContents, details: TabChange) => Promise<void>,
  duplicate: (context: WindowContext, guest: WebContents, caller: Extension) => Promise<WebContents>,
) {
  const store = extensionHost(ses)?.ctx?.store
  if (!store) return
  const liveTab = (id: unknown) => {
    const guest = typeof id === 'number' && Number.isSafeInteger(id) ? store.getTabById(id) : undefined
    const context = guest && !guest.isDestroyed() && guest.session === ses ? fromGuest(guest) : undefined
    if (!guest || !context || !candidates().includes(context)) throw Error('Tab is no longer available.')
    return { guest, context }
  }
  addExtensionMethod(ses, 'tabs.detectLanguage', (_, id) => {
    const guest = liveTab(id === undefined ? store.getActiveTabOfCurrentWindow()?.id : id).guest
    if (!webURL(guest.getURL())) throw Error('Language detection requires a web page.')
    return detectTabLanguage(guest)
  })
  const zoomTarget = (id: unknown) =>
    liveTab(id === undefined || id === -1 ? store.getActiveTabOfCurrentWindow()?.id : id).guest
  addExtensionMethod(ses, 'tabs.getZoom', (_, id) => {
    const guest = zoomTarget(id)
    return guestPreferences.get(guest.id)?.zoom ?? guest.getZoomFactor()
  })
  watchZoomOwners(ses)
  addExtensionMethod(ses, 'tabs.getZoomSettings', (_, id) => {
    const guest = zoomTarget(id)
    return zoomSettings(guestPreferences.get(guest.id)?.defaultZoom, tabZoom(guest))
  })
  addExtensionMethod(ses, 'tabs.setZoomSettings', async (extension, id, settings) => {
    const guest = zoomTarget(id)
    const host = zoomHost(guest)
    if (!host) throw Error('Zoom is unavailable on this page.')
    const mode = readZoomMode(settings)
    await change(guest, { zoom: { host, mode, owner: extension.id } })
    if (guest.isDestroyed() || zoomHost(guest) !== host || (tabZoom(guest)?.mode ?? 'default') !== mode)
      throw Error('The tab changed before zoom settings could be set.')
  })
  addExtensionMethod(ses, 'tabs.setZoom', async (_, id, factor) => {
    const guest = zoomTarget(id)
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
  bindGroups(ses, candidates, owner, change, enqueue)
  addExtensionMethod(ses, 'tabs.move', (extension, ids, options) => {
    const run = async () => {
      const requested = Array.isArray(ids) ? ids : [ids]
      const { windowId, index } = (options ?? {}) as chrome.tabs.MoveProperties
      if (
        !requested.length ||
        requested.length > store.tabs.size ||
        new Set(requested).size !== requested.length ||
        !Number.isSafeInteger(index) ||
        index < -1
      )
        throw Error('Invalid tab move.')
      const tabs = requested.map(liveTab)
      const context = tabs[0].context
      if (tabs.some((t) => t.context !== context)) throw Error('Choose tabs in one window.')
      const guests = tabs.map((t) => t.guest)
      const id = windowId === -2 ? store.lastFocusedWindowId : windowId
      if (windowId === undefined || id === context.window.id) {
        const move = planExtensionMove(context, guests, index)
        if (!move) throw Error('Choose tabs in the same part of the sidebar.')
        await change(guests[0], { move })
      } else {
        const target = candidates().find((c) => c.window.id === id)
        if (!target || !changeTabWindow(context, target, guests, index))
          throw Error('Only live Today tabs can move to another window in the same Profile.')
      }
      const moved = guests.map((guest) => describeExtensionTab(guest, extension))
      return Array.isArray(ids) ? moved : moved[0]
    }
    return enqueue(run)
  })
  addExtensionMethod(ses, 'tabs.duplicate', async (extension, id) => {
    const { guest, context } = liveTab(id)
    const created = await duplicate(context, guest, extension)
    return describeExtensionTab(created, extension)
  })
  return bindHighlights(ses, candidates, owner, change, describeExtensionTab)
}
