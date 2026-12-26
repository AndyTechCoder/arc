import type { Extension, Session, WebContents } from 'electron'
import { changeTabWindow, planExtensionMove } from './extensionTabs'
import type { TabChange } from '../shared/bridge'
import { extensionAccess } from '../shared/extensionActions'
import { addTabMethod, extensionHost } from './extensionHost'
import { fromGuest, type WindowContext } from './windows'

function readable(ext: Extension, url: string) {
  const strings = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((value) => typeof value === 'string') : []
  const permissions = strings(ext.manifest.permissions)
  const hosts = [
    ...permissions.filter((p) => p.includes('://') || p === '<all_urls>'),
    ...strings(ext.manifest.host_permissions),
  ]
  return permissions.includes('tabs') || extensionAccess({ hosts }, url) !== 'none'
}

export function bindTabMethods(
  ses: Session,
  candidates: () => WindowContext[],
  change: (guest: WebContents, details: TabChange) => Promise<void>,
  duplicate: (context: WindowContext, guest: WebContents) => Promise<WebContents>,
) {
  const store = extensionHost(ses)?.ctx?.store
  if (!store) return
  const liveTab = (id: unknown) => {
    const guest = typeof id === 'number' && Number.isSafeInteger(id) ? store.getTabById(id) : undefined
    const context = guest && !guest.isDestroyed() && guest.session === ses ? fromGuest(guest) : undefined
    if (!guest || !context || !candidates().includes(context)) throw Error('Tab is no longer available.')
    return { guest, context }
  }
  const describe = (guest: WebContents, ext: Extension) => {
    const details = store.tabDetailsCache.get(guest.id)
    if (!details || guest.isDestroyed()) throw Error('Tab is no longer available.')
    const tab = { ...details }
    if (!readable(ext, guest.getURL())) {
      delete tab.url
      delete tab.pendingUrl
      delete tab.favIconUrl
      delete tab.title
    }
    return tab
  }
  // Indices for the next move must be based on the completed sidebar
  // mutation, including when two requests name different leading tabs.
  let previous = Promise.resolve()
  addTabMethod(ses, 'tabs.move', (extension, ids, options) => {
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
      const moved = guests.map((guest) => describe(guest, extension))
      return Array.isArray(ids) ? moved : moved[0]
    }
    const result = previous.then(run)
    previous = result.then(
      () => {},
      () => {},
    )
    return result
  })
  addTabMethod(ses, 'tabs.duplicate', async (extension, id) => {
    const { guest, context } = liveTab(id)
    const created = await duplicate(context, guest)
    return describe(created, extension)
  })
}
