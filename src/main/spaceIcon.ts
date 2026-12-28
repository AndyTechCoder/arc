import { nativeImage, type MenuItem, type NativeImage } from 'electron'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { channels } from '../shared/gamut'
import { macSymbolName, symbolName } from '../shared/symbols'
import { sidebarImage } from './systemSymbols'
import { squareIcon } from './squareIcon'
import { appKit } from './appKit'

let symbols: Record<string, string> | undefined
const images = new Map<string, NativeImage>()

// In the Spaces menu the 14 pt symbol is centered in the same 16 pt
// box as the emoji. Other menus use a template that tracks the text color.
function tintMask(bytes: Buffer, color: string) {
  const source = nativeImage.createFromBuffer(bytes)
  if (source.isEmpty()) return
  const pixels = source.resize({ width: 28, height: 28 }).toBitmap()
  const [red, green, blue] = channels(color)
  const result = Buffer.alloc(32 * 32 * 4)
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      const alpha = pixels[(28 * y + x) * 4 + 3]
      const at = ((y + 2) * 32 + x + 2) * 4
      // Electron uses premultiplied BGRA on the supported desktops.
      result[at] = Math.round(blue * alpha)
      result[at + 1] = Math.round(green * alpha)
      result[at + 2] = Math.round(red * alpha)
      result[at + 3] = alpha
    }
  }
  return nativeImage.createFromBitmap(result, { width: 32, height: 32, scaleFactor: 2 })
}

export function spaceImage(icon?: string, accent?: string) {
  if (!icon) return
  const mac = macSymbolName(icon)
  const name = symbolName(icon) ?? (mac ? 'ellipse' : undefined)
  const tint = name ? accent : undefined
  const key = tint ? icon + ':' + tint : icon
  const cached = images.get(key)
  if (cached) return cached
  const source = mac && sidebarImage(icon)
  let bytes = source ? squareIcon(source, 32)?.toPNG() : undefined
  if (name && !bytes) {
    symbols ??= JSON.parse(readFileSync(join(__dirname, 'menu-symbols.json'), 'utf8')) as Record<
      string,
      string
    >
    if (symbols[name]) bytes = Buffer.from(symbols[name], 'base64')
  } else if (!name) {
    bytes = appKit?.menuEmoji(icon)
  }
  if (!bytes?.length) return
  const image = tint ? tintMask(bytes, tint) : nativeImage.createFromBuffer(bytes, { scaleFactor: 2 })
  if (!image || image.isEmpty()) return
  if (name && !tint && process.platform === 'darwin') image.setTemplateImage(true)
  if (images.size >= 96) images.delete(images.keys().next().value!)
  images.set(key, image)
  return image
}

// Update the actual menu item so the shortcut and the accessible name
// remain identical for emoji, symbols and a Space without an icon.
export function showSpaceImage(item: MenuItem | null, icon?: string) {
  if (!item) return
  const picture = spaceImage(icon)
  if ((item.icon ?? undefined) !== picture) item.icon = picture
}
