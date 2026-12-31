import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents, Rectangle } from 'electron'

interface Viewport {
  width: number
  height: number
  content: number
  ratio: number
  zoom: number
}

export async function pageViewport(guest: WebContents): Promise<Viewport> {
  const size = await guest.executeJavaScriptInIsolatedWorld(402, [
    {
      code: `({
        width: window.innerWidth, height: window.innerHeight, ratio: window.devicePixelRatio,
        content: (document.compatMode === 'CSS1Compat' ? document.documentElement : document.body)?.clientWidth || window.innerWidth
      })`,
    },
  ])
  return { ...size, zoom: guest.getZoomFactor() }
}

// capturePage(rect) takes points, but the full capture can be a 1x
// NativeImage carrying the screen's physical pixels. Match the actual
// dimensions before cropping. Ignore frames from another viewport.
export function frameRegion(rect: Rectangle, size: { width: number; height: number }, view: Viewport) {
  const { width, height, zoom, ratio } = view
  const { x, y, width: w, height: h } = rect
  if (
    ![width, height, zoom, ratio, size.width, size.height].every((v) => Number.isFinite(v) && v > 0) ||
    ![x, y, w, h].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    w < 1 ||
    h < 1
  )
    return
  // innerWidth/Height are rounded to whole CSS pixels, even at site zoom.
  const fits = (factor: number) =>
    Math.abs(width * factor - size.width) <= Math.max(1, factor) &&
    Math.abs(height * factor - size.height) <= Math.max(1, factor)
  const scale = fits(zoom) ? 1 : fits(ratio) ? ratio / zoom : 0
  if (!scale || !Number.isFinite(scale)) return
  const left = Math.round(x * scale)
  const top = Math.round(y * scale)
  const right = Math.round((x + w) * scale)
  const bottom = Math.round((y + h) * scale)
  if (right > size.width || bottom > size.height || right <= left || bottom <= top) return
  return { x: left, y: top, width: right - left, height: bottom - top }
}

// Chromium uses the first explicit capture rectangle as the preferred
// size for a captured tab entering HTML fullscreen. While any other
// capturer is attached (e.g. sharing), that preference survives after
// the one-shot capture resolves. Keep small crops local in that case.
export async function pageRegion(guest: WebContents, rect: Rectangle, viewport?: Viewport) {
  if (!guest.isBeingCaptured()) return guest.capturePage(rect, { stayHidden: true })
  const view = viewport ?? (await pageViewport(guest))
  const frame = await guest.capturePage(undefined, { stayHidden: true })
  const crop = frameRegion(rect, frame.getSize(), view)
  if (!crop || frame.isEmpty()) throw new Error('Tab resized during the capture')
  return frame.crop(crop)
}

// capturePage only accepts whole points. Include both partial edges,
// then trim the extra pixels using the actual size of the returned image.
export async function linkImage(guest: WebContents, link: Rectangle) {
  const { x, y, width, height } = link
  const left = Math.floor(x),
    top = Math.floor(y)
  const right = Math.ceil(x + width),
    bottom = Math.ceil(y + height)
  const w = right - left,
    h = bottom - top
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    left < 0 ||
    top < 0 ||
    right > 0x7fffffff ||
    bottom > 0x7fffffff ||
    width <= 0 ||
    height <= 0 ||
    w < 1 ||
    h < 1 ||
    w * h > 3_000_000
  )
    return null
  const image = await pageRegion(guest, { x: left, y: top, width: w, height: h })
  if (image.isEmpty()) return null
  if (x === left && y === top && w === width && h === height) return image.toDataURL()
  const size = image.getSize()
  const dx = Math.round(((x - left) * size.width) / w)
  const dy = Math.round(((y - top) * size.height) / h)
  const cw = Math.round(((x + width - left) * size.width) / w) - dx
  const ch = Math.round(((y + height - top) * size.height) / h) - dy
  if (cw < 1 || ch < 1) return null
  return image.crop({ x: dx, y: dy, width: cw, height: ch }).toDataURL()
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
