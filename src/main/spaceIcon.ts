import { nativeImage, type MenuItem, type NativeImage } from 'electron'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { macSymbolName, symbolName } from '../shared/symbols'
import { sidebarImage } from './systemSymbols'
import { squareIcon } from './squareIcon'
import { appKit } from './appKit'

let symbols: Record<string, string> | undefined
const images = new Map<string, NativeImage>()

export function spaceImage(icon?: string) {
  if (!icon) return
  const cached = images.get(icon)
  if (cached) return cached
  const mac = macSymbolName(icon)
  const source = mac && sidebarImage(icon)
  let bytes = source ? squareIcon(source, 32)?.toPNG() : undefined
  const name = symbolName(icon) ?? (mac ? 'ellipse' : undefined)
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
  const image = nativeImage.createFromBuffer(bytes, { scaleFactor: 2 })
  if (image.isEmpty()) return
  if (name && process.platform === 'darwin') image.setTemplateImage(true)
  if (images.size >= 96) images.delete(images.keys().next().value!)
  images.set(icon, image)
  return image
}

// Update the actual menu item so the shortcut and the accessible name
// remain identical for emoji, symbols and a Space without an icon.
export function showSpaceImage(item: MenuItem | null, icon?: string) {
  if (!item) return
  const picture = spaceImage(icon)
  if ((item.icon ?? undefined) !== picture) item.icon = picture
}
