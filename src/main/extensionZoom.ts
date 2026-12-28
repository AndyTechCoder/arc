import { whenExtensionUnloads } from './extensionEvents'
import type { WebContents, Session } from 'electron'
import type { Requests } from '../shared/bridge'
import { displayedZoom, type TabZoom } from '../shared/extensionZoom'
import { webURL } from '../shared/urls'
import { fromGuest, send } from './windows'
import { extensionHost } from './extensionHost'
import { notifyPageZoom } from './nativePage'

// A tab moving between two browser windows retains the same WebContents.
// Its ordinary guestPreferences registration is rebuilt during the move.
const overrides = new WeakMap<WebContents, TabZoom>()
export const tabZoom = (guest: WebContents) => overrides.get(guest)

export function zoomHost(guest: WebContents) {
  const host = webURL(guest.getURL())?.hostname
  return host && host !== 'chromewebstore.google.com' ? host : undefined
}

function clear(guest: WebContents, local: TabZoom) {
  const ctx = fromGuest(guest)
  if (ctx) send(ctx, 'clearTabZoom', { id: guest.id, owner: local.owner })
}
export function committedZoom(guest: WebContents) {
  const local = overrides.get(guest)
  // Like Chromium, keep disabled mode on new web documents. Fragment
  // changes and history.pushState never reach this committed page hook.
  if (local && (local.mode !== 'disabled' || !zoomHost(guest))) clear(guest, local)
}
export function watchZoomOwners(ses: Session) {
  whenExtensionUnloads(ses, (ext) => {
    const store = extensionHost(ses)?.ctx?.store
    if (!store) return
    for (const guest of store.tabs) {
      const local = overrides.get(guest)
      if (local?.owner === ext.id && !guest.isDestroyed()) clear(guest, local)
    }
  })
}

export function applyZoomMode(guest: WebContents, settings: Requests['guestInfo'][0]) {
  const { tabZoom: local, zoom, defaultZoom } = settings
  const before = overrides.get(guest)
  if (!local && !before) return
  const factor = displayedZoom(local, zoom, defaultZoom)
  const physicalChange = Math.abs(guest.getZoomFactor() - factor) > 0.0001
  // Electron's manual and disabled modes assume a system zoom of 100%.
  // Use native isolation with the actual Profile default for those modes.
  // This also keeps page coordinates correct when an extension implements
  // manual magnification, while tabs.getZoom returns its requested factor.
  if (local) {
    overrides.set(guest, local)
    if (guest.getZoomMode() !== 'isolated') guest.setZoomMode('isolated')
    if (!guest.session.extensions.getExtension(local.owner)) clear(guest, local)
  } else {
    overrides.delete(guest)
    // Chromium can copy a temporary factor to a host without a saved
    // exception when leaving isolation. Restore the underlying site level
    // before that transition so neighboring tabs never inherit the override.
    guest.setZoomFactor(factor)
    guest.setZoomMode('default')
  }
  if (Math.abs(guest.getZoomFactor() - factor) > 0.0001) guest.setZoomFactor(factor)
  if (
    !local ||
    !before ||
    before.mode !== local.mode ||
    before.factor !== local.factor ||
    physicalChange
  )
    notifyPageZoom(guest)
}
