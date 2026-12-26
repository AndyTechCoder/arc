import { app, nativeImage } from 'electron'
import { open } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { appKit } from './appKit'

// Quick Look and Finder may be unavailable immediately after login.
// Keep the tray responsive and never wait on them during application quit.
export async function withDeadline<T>(job: Promise<T>, ms = 1500) {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      job,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms)
        timer.unref()
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function iconType(path: string, directory: boolean) {
  if (directory) return 'GenericFolderIcon'
  const ext = extname(path).toLowerCase()
  if (ext === '.pdf') return 'PDFDocumentIcon'
  if (/^\.(txt|md|rtf|csv|log)$/.test(ext)) return 'GenericTextDocumentIcon'
  if (/^\.(gif|jpe?g|png|svg|tiff?|webp|avif|heic|ico)$/.test(ext)) return 'GenericPictureIcon'
  if (/^\.(mp4|mov|m4v|webm|mpg|avi)$/.test(ext)) return 'GenericMovieIcon'
  if (/^\.(mp3|wav|m4a|aac|opus|flac)$/.test(ext)) return 'GenericAudioIcon'
  return 'GenericDocumentIcon'
}

type IconType = ReturnType<typeof iconType>
const icons = new Map<IconType, Promise<string | undefined>>()
const resources = '/System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/'

// Decode the installed Mac resource directly with ImageIO. Only names
// from the fixed list above reach the file system. ImageIO works even
// when Launch Services cannot answer iconForContentType.
async function bundledIcon(kind: IconType) {
  if (!appKit) return
  const folder = kind === 'GenericFolderIcon'
  const names: IconType[] =
    folder || kind === 'GenericDocumentIcon' ? [kind] : [kind, 'GenericDocumentIcon']
  for (const name of names) {
    const handle = await open(resources + name + '.icns', 'r').catch(() => undefined)
    if (!handle) continue
    try {
      const png = await appKit.imagePreview(handle.fd, 64)
      if (png?.length) return 'data:image/png;base64,' + png.toString('base64')
    } finally {
      await handle.close()
    }
  }
  // Some system versions ship only compiled asset catalogs. Use the
  // Mac's own folder and document symbols as a final, scalable fallback.
  const png = appKit.symbolImage(folder ? 'folder.fill' : 'doc.text.fill', 26, 0)
  if (!png?.length) return
  const image = nativeImage.createFromBuffer(png)
  if (image.isEmpty()) return
  const pixels = image.toBitmap()
  const { width, height } = image.getSize()
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3] / 255
    pixels[i] = Math.round(244 * alpha)
    pixels[i + 1] = Math.round((folder ? 173 : 152) * alpha)
    pixels[i + 2] = Math.round((folder ? 67 : 125) * alpha)
  }
  return nativeImage.createFromBitmap(pixels, { width, height }).toDataURL()
}

let offlineUntil = 0
// NSAlert can request an icon synchronously, including when displaying
// a site's JavaScript prompt. Share the existing retry interval so those
// sheets don't wait for an icon provider that just timed out.
export function iconServiceUnavailable() {
  return process.platform === 'darwin' && Date.now() < offlineUntil
}

export async function fileIconURL(path: string, directory = false, size: 'normal' | 'large' = 'normal') {
  const mac = process.platform === 'darwin'
  if (!iconServiceUnavailable()) {
    try {
      const icon = await withDeadline(app.getFileIcon(path, { size }), mac ? 300 : 1500)
      if (icon && !icon.isEmpty()) return icon.toDataURL()
      if (!icon && mac) offlineUntil = Date.now() + 60_000
    } catch {
      // Shell integrations are optional. Keep the document name available.
    }
  }
  if (!mac || !appKit) return
  return systemTypeIcon(iconType(path, directory))
}

function systemTypeIcon(kind: IconType) {
  if (!icons.has(kind))
    icons.set(
      kind,
      bundledIcon(kind).catch(() => undefined),
    )
  return icons.get(kind)
}

const resized = new Map<string, string>()
// Only render trusted type art. A path-based lookup here could expose
// custom Finder icons, previews or data from a replacement file.
export async function extensionTypeIcon(filename: string, size: 16 | 32) {
  const kind = iconType(filename, false)
  const key = kind + size
  const cached = resized.get(key)
  if (cached) return cached
  const system = await systemTypeIcon(kind)
  const icon = system
    ? nativeImage.createFromDataURL(system)
    : nativeImage.createFromPath(join(__dirname, 'file-' + kind + '.png'))
  if (icon.isEmpty()) return
  const { width, height } = icon.getSize()
  const image = icon.resize(width > height ? { width: size } : { height: size })
  const { width: w, height: h } = image.getSize()
  if (!w || !h || w > size || h > size) return
  const data = image.toBitmap()
  const rgba = Buffer.alloc(size * size * 4)
  const x = Math.floor((size - w) / 2),
    y = Math.floor((size - h) / 2)
  for (let row = 0; row < h; row++)
    data.copy(rgba, ((row + y) * size + x) * 4, row * w * 4, (row + 1) * w * 4)
  const png = nativeImage.createFromBitmap(rgba, { width: size, height: size }).toDataURL()
  resized.set(key, png)
  return png
}

export async function dragFileIcon(path: string, folder = false) {
  const url = await fileIconURL(path, folder, 'large')
  if (!url) return
  const icon = nativeImage.createFromDataURL(url)
  return icon.isEmpty() ? undefined : icon
}
