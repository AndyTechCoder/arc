import { nativeImage } from 'electron'
import { trayLimit, trayPitch } from '../shared/downloads'
import { MAX_WIDTH } from '../shared/sidebar'
import type { WindowContext } from './windows'

// Take exactly the highlighted card, including the real Quick Look
// thumbnail, current relative time, truncated name and the Space's tint.
// A renderer may supply a row index, never an arbitrary capture rectangle.
export async function trayDragImage(ctx: WindowContext, order?: number) {
  if (
    order === undefined ||
    !Number.isInteger(order) ||
    order < 0 ||
    order >= trayLimit ||
    ctx.window.isDestroyed() ||
    ctx.window.webContents.isDestroyed()
  )
    return
  const [w, h] = ctx.window.getContentSize()
  const edge = ctx.state.layout.sidebarHidden ? (ctx.window.isFullScreen() ? 5 : 6) : 0
  const width = Math.floor(Math.min(MAX_WIDTH, w / 2, ctx.state.layout.sidebarWidth)) - 16
  const y = h - edge - 67 - 24 - trayPitch * order
  if (!Number.isFinite(width) || width <= 0 || y < 0) return
  try {
    const source = await ctx.window.webContents.capturePage({ x: edge + 4, y, width, height: 48 })
    if (source.isEmpty()) return
    // capturePage can tag a physical-pixel image as 1x even on a Retina
    // screen. Infer the backing scale from the known height of one row.
    const pixels = source.toBitmap({ scaleFactor: source.getScaleFactors().at(-1) ?? 1 })
    const area = pixels.length / 4
    const pxHeight = Math.round(Math.sqrt((area * 48) / width))
    const pxWidth = area / pxHeight
    const scale = pxHeight / 48
    if (!Number.isInteger(pxWidth) || scale < 0.5 || scale > 8 || Math.abs(pxWidth - width * scale) > 4)
      return
    // The page is opaque. Restore the continuous corners that would
    // otherwise carry small triangles of the sidebar into Finder.
    const radius = 12 * 1.362 * scale
    for (let row = 0; row < radius; row++)
      for (let column = 0; column < radius; column++) {
        const x = Math.max(0, radius - column - 0.5) / radius
        const y = Math.max(0, radius - row - 0.5) / radius
        const alpha = Math.max(
          0,
          Math.min(1, (1 - (x ** 2.92 + y ** 2.92) ** (1 / 2.92)) * radius + 0.5),
        )
        if (alpha === 1) continue
        for (const r of [row, pxHeight - 1 - row])
          for (const c of [column, pxWidth - 1 - column]) {
            const offset = 4 * (pxWidth * r + c)
            for (let i = 0; i < 4; i++) pixels[offset + i] = Math.round(pixels[offset + i] * alpha)
          }
      }
    return nativeImage.createFromBitmap(pixels, { width: pxWidth, height: pxHeight, scaleFactor: scale })
  } catch {
    // If the window has moved between screens, the native file icon
    // still allows the drag to begin.
    return undefined
  }
}
