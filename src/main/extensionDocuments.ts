import { whenExtensionUnloads } from './extensionEvents'
import type { Session, WebContents } from 'electron'
import { resources } from './extensionResources'
import { optionsId, extensionDocumentId } from '../shared/extensionOptions'
import { extensionPage, panelURL } from '../shared/extensionPanel'
import { fromGuest, send, whenDestroyed } from './windows'

const tabs = new WeakMap<WebContents, { id: string; address: string }>()

export function optionsURL(ses: Session, id: string) {
  const item = ses.extensions.getExtension(id)
  if (!item) return
  const { options_ui, options_page } = item.manifest
  return panelURL(id, options_ui?.page ?? options_page)
}

export function hasOptionsPage(tab: WebContents, id: string) {
  const current = tabs.get(tab)
  return !!current && optionsId(current.address) === id
}

export function hasExtensionDocument(tab: WebContents) {
  return tabs.has(tab)
}

export function currentExtensionDocument(guest: WebContents) {
  const current = tabs.get(guest)
  if (!current || !extensionPage(current.id, URL.parse(guest.getURL()))) return
  const name = guest.session.extensions.getExtension(current.id)?.name
  return name ? { address: current.address, name } : undefined
}

export function extensionDocumentURL(ses: Session, address: string) {
  const id = extensionDocumentId(address)
  if (!id || !ses.extensions.getExtension(id)) return
  return optionsId(address) ? optionsURL(ses, id) : resources(ses)?.resolve(address)
}

// Reloading, updating or disabling the extension must release the
// old document and listeners for both settings and package tabs.
export function launchExtensionDocument(tab: WebContents, address: string) {
  const id = extensionDocumentId(address)
  if (!id) return false
  const ses = tab.session
  const url = extensionDocumentURL(ses, address)
  if (!url) throw Error('This extension is unavailable in this Profile.')
  resources(ses)?.opened(address)
  tabs.set(tab, { id, address })
  const unloaded = (ext: Electron.Extension) => {
    if (ext.id !== id || tab.isDestroyed()) return
    const owner = fromGuest(tab)
    if (owner) send(owner, 'closeGuest', tab.id)
  }
  const unsubscribe = whenExtensionUnloads(ses, unloaded)
  whenDestroyed(tab, () => {
    tabs.delete(tab)
    unsubscribe()
  })
  void tab.loadURL(url.href).catch(() => {})
  return true
}
