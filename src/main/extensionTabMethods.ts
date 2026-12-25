import type { Extension, Session, WebContents } from 'electron'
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
  addTabMethod(ses, 'tabs.duplicate', async (extension, id) => {
    const { guest, context } = liveTab(id)
    const created = await duplicate(context, guest)
    return describe(created, extension)
  })
}
