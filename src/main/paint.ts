import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents, Rectangle } from 'electron'

// Chromium uses the first explicit capture rectangle as the preferred
// size for a captured tab entering HTML fullscreen. While any other
// capturer is attached (e.g. sharing), that preference survives after
// the one-shot capture resolves. Keep small crops local in that case.
export async function pageRegion(guest: WebContents, rect: Rectangle) {
  if (!guest.isBeingCaptured()) return guest.capturePage(rect, { stayHidden: true })
  const frame = await guest.capturePage(undefined, { stayHidden: true })
  const { width, height } = frame.getSize()
  if (
    frame.isEmpty() ||
    rect.x < 0 ||
    rect.y < 0 ||
    rect.width < 1 ||
    rect.height < 1 ||
    rect.x + rect.width > width ||
    rect.y + rect.height > height
  )
    throw new Error('Tab resized during the capture')
  return frame.crop(rect)
}

// A successful DOM load does not mean that the Mac compositor has a
// surface. Ask for another paint without activating any other guest.
// Revalidate the frame and the caller's ownership on both sides of
// every asynchronous operation.
export async function paintedFrame(
  guest: WebContents,
  allowed: () => boolean = () => true,
  purpose: 'preview' | 'transition' = 'preview',
) {
  const frame = guest.mainFrame
  const url = guest.getURL()
  function verify() {
    if (guest.isDestroyed() || guest.mainFrame !== frame || guest.getURL() !== url || !allowed())
      throw Error('The tab changed during the capture.')
  }
  // A transition needs the first available pixels before the live surface
  // starts. Keep its retries to a few frames, even with a hidden guest.
  const transition = purpose === 'transition'
  for (const delay of transition ? [0, 16, 32] : [0, 32, 64, 128, 256, 512]) {
    if (delay) await wait(delay)
    verify()
    try {
      // The outgoing tab may already be hidden when we refresh its
      // switcher thumbnail. A regular capture can briefly reactivate it,
      // delivering a spurious visibilitychange pair to the document.
      const image = await guest.capturePage(undefined, { stayHidden: true, stayAwake: transition })
      verify()
      if (!image.isEmpty()) return image
    } catch (error) {
      if (
        !/UnknownVizError|EmptyBitmap|SurfaceUnavailable|NoSurface|EmptyResult|display surface not available for capture/i.test(
          String(error),
        )
      )
        throw error
    }
    verify()
    guest.invalidate()
  }
  throw Error('The page is still drawing. Try the capture again.')
}
