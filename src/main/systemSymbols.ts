import { nativeImage } from 'electron'
import { systemSymbols, type SystemSymbolName, type SystemMasks } from '../shared/systemSymbols'
import { appKit } from './appKit'

let masks: SystemMasks | undefined
export function systemMasks() {
  if (!appKit?.symbolImage) return
  if (masks) return masks
  masks = {}
  for (const key of Object.keys(systemSymbols) as SystemSymbolName[]) {
    const [name, points, weight] = systemSymbols[key]
    // These masks are cropped and then fit to half-point ink boxes. Sample
    // the toolbar and Command Bar at twice Retina resolution to avoid soft double edges.
    const scale = /^(settings|command|site|space|player|peek|boost|capture|emptyFavorite)/.test(key)
      ? 4
      : 2
    const png = appKit.symbolImage(
      name,
      points,
      { regular: 0, medium: 1, semibold: 2, bold: 3 }[weight],
      scale,
    )
    if (!png) continue
    const image = nativeImage.createFromBuffer(png)
    if (image.isEmpty()) continue
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    let left = width,
      top = height,
      right = -1,
      bottom = -1
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++) {
        if (pixels[4 * (row * width + col) + 3] < 8) continue
        left = Math.min(left, col)
        top = Math.min(top, row)
        right = Math.max(right, col)
        bottom = Math.max(bottom, row)
      }
    if (right < left || bottom < top) continue
    masks[key] = image
      .crop({ x: left, y: top, width: right + 1 - left, height: bottom + 1 - top })
      .toDataURL()
  }
  return masks
}
