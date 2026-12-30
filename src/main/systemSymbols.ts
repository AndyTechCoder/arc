import { macSymbolName } from '../shared/symbols'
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
    const scale =
      /^(settings|command|site|space|player|peek|boost|capture|emptyFavorite|developer|extensionPin)/.test(
        key,
      )
        ? 4
        : 2
    const png = appKit.symbolImage(
      name,
      points,
      { regular: 0, medium: 1, semibold: 2, bold: 3 }[weight],
      scale,
    )
    const image = ink(png)
    if (image) masks[key] = image.toDataURL()
  }
  return masks
}

function ink(png?: Buffer) {
  if (!png) return
  const image = nativeImage.createFromBuffer(png)
  if (image.isEmpty()) return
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
  if (right < left || bottom < top) return
  return image.crop({ x: left, y: top, width: right + 1 - left, height: bottom + 1 - top })
}

const sidebarImages = new Map<string, Electron.NativeImage | undefined>()
export function sidebarImage(icon: string) {
  const name = macSymbolName(icon)
  if (!name || !appKit?.symbolImage) return
  if (sidebarImages.has(name)) return sidebarImages.get(name)
  const image = ink(appKit.symbolImage(name, 16, 1, 4))
  if (sidebarImages.size >= 128) sidebarImages.delete(sidebarImages.keys().next().value!)
  sidebarImages.set(name, image)
  return image
}
