import type { Extension, Session } from 'electron'
import type { ExtensionInfo } from '../shared/bridge'
import { addExtensionMethod, extensionHost } from './extensionHost'
import { disabledListing } from './extensionListing'

function allowed(ext: Extension | null) {
  const keys = ext?.manifest.permissions
  return Array.isArray(keys) && keys.includes('management')
}

export function bindExtensionManagement(ses: Session, disabled: () => ExtensionInfo[]) {
  // Electron's own management API returns loaded packages. It doesn't
  // know about the disabled packages kept in this Profile's Library.
  addExtensionMethod(ses, 'management.inactive', (ext) => {
    if (!allowed(ext) || !allowed(ses.extensions.getExtension(ext.id)))
      throw Error('Missing management permission.')
    return disabled()
      .filter((item) => !ses.extensions.getExtension(item.id))
      .map(disabledListing)
  })
}

// Electron already reports load/unload through onEnabled/onDisabled.
// Send the separate install and removal events only on a committed change.
export function managementChange(ses: Session, event: 'onInstalled' | 'onUninstalled', id: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const name = 'management.' + event
  const observers = new Set(router.listeners.get(name)?.map((item) => item.extensionId))
  for (const caller of observers) {
    try {
      if (!allowed(ses.extensions.getExtension(caller))) continue
      router.sendEvent(caller, name, id)
    } catch {
      // A listener can close as a change is announced.
    }
  }
}
