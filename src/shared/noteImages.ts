import type { NoteImage } from './types'

export const imageSlot = '\ufffc'
export const pngPrefix = 'data:image/png;base64,'
const budget = 2 * 1024 * 1024

// Validate the base64 alphabet before using an image in a CSS value or an
// export, including when reading back a locally edited workspace file.
export function noteImageSize(png: string) {
  if (
    typeof png !== 'string' ||
    png.length < 80 ||
    png.length > budget ||
    png.length % 4 ||
    !png.startsWith('iVBORw0KGgoAAAANSUhEUg') ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(png)
  )
    return
  const head = atob(png.slice(16, 32))
  const bytes = Uint8Array.from(head, (value) => value.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const width = view.getUint32(4),
    height = view.getUint32(8)
  if (width && height && width <= 8192 && height <= 8192 && width * height <= 12_000_000)
    return { width, height }
  return
}

export function noteImages() {
  const values: NoteImage[] = []
  const occupied = new Set<number>()
  let bytes = budget,
    pixels = 24_000_000
  return {
    add(location: number, png: string, alt?: string) {
      if (values.length >= 64 || occupied.has(location) || typeof png !== 'string' || png.length > bytes)
        return false
      const shape = noteImageSize(png)
      if (!shape || shape.width * shape.height > pixels) return false
      const name =
        typeof alt === 'string'
          ? alt
              .slice(0, 255)
              .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
              .trim()
          : ''
      bytes -= png.length
      pixels -= shape.width * shape.height
      occupied.add(location)
      values.push({ location, png, ...(name && { alt: name }) })
      return true
    },
    finish() {
      return values.length ? { images: values.sort((a, b) => a.location - b.location) } : {}
    },
  }
}

export function readNoteImages(text: string, images?: NoteImage[]) {
  if (!Array.isArray(images)) return {}
  const kept = noteImages()
  for (const image of images.slice(0, 64)) {
    const location = image?.location
    if (Number.isSafeInteger(location) && text[location] === imageSlot)
      kept.add(location, image.png, image.alt)
  }
  return kept.finish()
}
