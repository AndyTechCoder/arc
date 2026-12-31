import type { Entry } from 'yauzl'
import { MB, regularComponent } from './files'
import type { AttachPNG } from './noteHTML'
import { staticPNG } from './notePNG'

// Treat a relative image name as a key inside the selected ZIP, never as
// a URL or an OS path. Resolve each segment once so escaped separators,
// schemes and parent directories cannot introduce a different boundary.
function pictureName(folder: string, source: string) {
  if (source.length > 3072 || /[?#]/.test(source)) return
  const path = source.replace(/^\.\//, '')
  let parts: string[]
  try {
    parts = path.split('/').map(decodeURIComponent)
  } catch {
    return
  }
  if (!parts.every((part) => regularComponent(part) && !part.startsWith('.'))) return
  return (folder + parts.join('/')).normalize('NFC')
}

export function noteAttachments(read: (entry: Entry) => Promise<Buffer>) {
  const members = new Map<string, Entry | undefined>()
  const pictures = new Map<Entry, string | undefined>()
  const used = new Set<Entry>()
  // Bound both the work to inspect each distinct image and the final
  // workspace cost when many Notes refer to the same compressed member.
  let remaining = 12 * MB
  let encoded = 16 * MB

  return {
    used,
    index(entry: Entry, regular: boolean) {
      const key = entry.fileName.normalize('NFC')
      const size = entry.uncompressedSize
      const valid = regular && Number.isSafeInteger(size) && size > 0 && size <= 1.5 * MB
      // An ambiguous filename never selects one of several different files.
      members.set(key, valid && !members.has(key) ? entry : undefined)
    },

    async resolve<T>(name: string, parse: (attach?: AttachPNG) => T) {
      if (!members.size || !/\.html?$/i.test(name)) return parse()
      const folder = name.slice(0, name.lastIndexOf('/') + 1)
      const pending = new Set<Entry>()
      // Reuse the inert reader's visibility and markup rules. Don't expand
      // arbitrary unreferenced images, hidden fields or template content.
      const plain = parse((source) => {
        const key = pictureName(folder, source)
        const entry = key && members.get(key)
        if (entry) pending.add(entry)
        return false
      })
      if (!pending.size) return plain
      for (const entry of pending) {
        if (pictures.has(entry)) continue
        let png: string | undefined
        if (entry.uncompressedSize <= remaining) {
          remaining -= entry.uncompressedSize
          png = staticPNG((await read(entry)).toString('base64'))
        }
        pictures.set(entry, png)
      }
      return parse((source, add) => {
        const key = pictureName(folder, source)
        const entry = key && members.get(key)
        if (!entry) return false
        const png = pictures.get(entry)
        if (!png || png.length > encoded || !add(png)) return false
        encoded -= png.length
        used.add(entry)
        return true
      })
    },
  }
}
