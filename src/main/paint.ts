import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents, Rectangle } from 'electron'

// Chromium uses the first explicit capture rectangle as the preferred
// size for a captured tab entering HTML fullscreen. While any other
// capturer is attached (e.g. sharing), that preference survives after
// the one-shot capture resolves. Keep small crops local in that case.
export async function pageRegion(guest: WebContents, rect: Rectangle) {
  if (!guest.isBeingCaptured()) return guest.capturePage(rect)
  const frame = await guest.capturePage()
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
export async function paintedFrame(guest: WebContents, allowed: () => boolean = () => true) {
  const frame = guest.mainFrame
  const url = guest.getURL()
  function verify() {
    if (guest.isDestroyed() || guest.mainFrame !== frame || guest.getURL() !== url || !allowed())
      throw Error('The tab changed during the capture.')
  }
  for (const delay of [0, 32, 64, 128, 256, 512]) {
    if (delay) await wait(delay)
    verify()
    try {
      const image = await guest.capturePage()
      verify()
      if (!image.isEmpty()) return image
    } catch (error) {
      if (!/UnknownVizError|EmptyBitmap|SurfaceUnavailable|NoSurface|EmptyResult/i.test(String(error)))
        throw error
    }
    verify()
    guest.invalidate()
  }
  throw Error('The page is still drawing. Try the capture again.')
}
