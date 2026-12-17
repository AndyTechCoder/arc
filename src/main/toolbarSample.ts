import type { WebContents } from 'electron'
import { stripColor, toolbarStrip } from '../shared/toolbar'
import { pageRegion } from './paint'
import { webURL } from '../shared/urls'

// A small slice of the visible document, never a window or desktop image.
// Ignore replaceState and hash changes, which keep the same document alive.
export async function sampleToolbar(guest: WebContents, dark: boolean) {
  if (guest.isDestroyed() || guest.isLoadingMainFrame() || !webURL(guest.getURL())) return
  const frame = guest.mainFrame
  let stale = false
  const check = () =>
    !stale && !guest.isDestroyed() && guest.mainFrame === frame && !guest.isLoadingMainFrame()
  const navigation = (event: Electron.WebContentsDidStartNavigationEventParams) => {
    if (event.isMainFrame && !event.isSameDocument) stale = true
  }
  guest.on('did-start-navigation', navigation)
  try {
    const size = await guest.executeJavaScriptInIsolatedWorld(402, [
      {
        code: '[window.innerWidth, (document.compatMode === "CSS1Compat" ? document.documentElement : document.body)?.clientWidth || window.innerWidth]',
      },
    ])
    if (!check()) return
    const rect = toolbarStrip(size[0], size[1], guest.getZoomFactor())
    if (!rect) return
    const image = await pageRegion(guest, rect)
    if (!check() || image.isEmpty()) return
    return stripColor(image.toBitmap(), dark)
  } catch {
    // Surface not yet available or the document was replaced.
    return
  } finally {
    guest.off('did-start-navigation', navigation)
  }
}
