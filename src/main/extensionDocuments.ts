import type { Session, WebContents } from 'electron'
import { optionsId, optionsAddress } from '../shared/extensionOptions'
import { extensionPage, panelURL } from '../shared/extensionPanel'
import { fromGuest, send, whenDestroyed } from './windows'

const tabs = new WeakMap<WebContents, string>()

export function optionsURL(ses: Session, id: string) {
  const item = ses.extensions.getExtension(id)
  if (!item) return
  const { options_ui, options_page } = item.manifest
  return panelURL(id, options_ui?.page ?? options_page)
}

export function hasOptionsPage(tab: WebContents, id?: string) {
  const current = tabs.get(tab)
  return current !== undefined && (!id || id === current)
}

export function currentOptions(guest: WebContents) {
  const id = tabs.get(guest)
  if (!id || !extensionPage(id, URL.parse(guest.getURL()))) return
  const name = guest.session.extensions.getExtension(id)?.name
  return name ? { address: optionsAddress(id), name } : undefined
}

// An options tab receives the installed package's own session and its
// declared entry point. Reloading, updating or disabling the extension
// must release the old document and listeners.
export function launchOptions(tab: WebContents, address: string) {
  const id = optionsId(address)
  if (!id) return false
  const ses = tab.session
  const url = optionsURL(ses, id)
  if (!url) throw Error('This extension is unavailable in this Profile.')
  tabs.set(tab, id)
  const unloaded = (_event: Electron.Event, ext: Electron.Extension) => {
    if (ext.id !== id || tab.isDestroyed()) return
    const owner = fromGuest(tab)
    if (owner) send(owner, 'closeGuest', tab.id)
  }
  ses.extensions.on('extension-unloaded', unloaded)
  whenDestroyed(tab, () => {
    tabs.delete(tab)
    ses.extensions.off('extension-unloaded', unloaded)
  })
  void tab.loadURL(url.href).catch(() => {})
  return true
}
