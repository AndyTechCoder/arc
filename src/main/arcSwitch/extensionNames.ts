import { dict, type Dict } from '../../shared/arcFormat'
import { staticPNG } from './notePNG'
import { noteImageSize, pngPrefix } from '../../shared/noteImages'
import { label, MB, type SourceFolder } from './files'

const token = /__MSG_([a-z0-9_@-]{1,100}?)__/gi
const localeID = /^[a-z]{2,3}(?:[-_](?:[a-z]{2,4}|[0-9]{3})){0,2}$/i

// Resolve messages one key at a time. Chromium tries regional catalogs
// before their parent languages and the extension's own fallback.
function locales(preferred: unknown, fallback: unknown) {
  const values = new Set<string>()
  if (typeof preferred === 'string' && localeID.test(preferred)) {
    const parts = preferred.split(/[-_]/)
    while (parts.length) {
      values.add(parts.join('_'))
      parts.pop()
    }
  }
  if (typeof fallback === 'string' && localeID.test(fallback)) values.add(fallback)
  return values
}

function translated(name: string, choices: Set<string>, load: (lang: string) => Dict, max: number) {
  const messages = new Map<string, string>()
  const needed = new Set([...name.matchAll(token)].map((m) => m[1].toLowerCase()))
  if (!needed.size) return name
  for (const locale of choices) {
    for (const [key, entry] of Object.entries(load(locale))) {
      const id = key.toLowerCase()
      if (!needed.has(id)) continue
      const value = label(dict(entry).message, max)
      if (value) {
        messages.set(id, value)
        needed.delete(id)
      }
    }
    if (!needed.size) break
  }
  if (needed.size) return
  return label(
    name.replace(token, (_, key: string) => messages.get(key.toLowerCase())!),
    max,
  )
}

function versionFolder(files: SourceFolder, root: string[], path: unknown, id: string, version: string) {
  // A reinstallation of the same version can use suffixes _1 … _99.
  // Never follow a path supplied by the manifest or an unpacked extension.
  const matches = (dir: string) =>
    dir === version ||
    (dir.startsWith(version + '_') && /^(?:0|[1-9]\d?)$/.test(dir.slice(version.length + 1)))
  if (path !== undefined) {
    if (typeof path !== 'string' || path.length > 80) return
    const parts = path.split(/[\\/]/)
    if (parts.length === 2 && parts[0] === id && matches(parts[1])) return parts[1]
    return
  }
  const dirs = files.optional('Extension name', () => files.directories(root))?.filter(matches)
  return dirs?.length === 1 ? dirs[0] : undefined
}

export function savedExtensionTitle(
  files: SourceFolder,
  directory: string,
  id: string,
  manifest: Dict,
  version: string,
  path: unknown,
) {
  const name = label(manifest.name)
  if (!name.match(token)) return name || id
  if (!/^\d+(?:\.\d+){0,3}$/.test(version)) return id
  const root = ['User Data', directory, 'Extensions', id]
  const dir = versionFolder(files, root, path, id, version)
  if (!dir) return id
  return (
    translated(
      name,
      locales(manifest.current_locale, manifest.default_locale ?? 'en'),
      (locale) => files.json([...root, dir, '_locales', locale, 'messages.json'], MB, 'Extension name'),
      120,
    ) || id
  )
}

// The signed download has its own identity and language files. A label
// from the source Profile must never be shown as the new package's name.
export function packageTitle(
  manifest: { name?: unknown; default_locale?: unknown },
  files: Record<string, Uint8Array>,
  preferred: string,
) {
  const name = label(manifest.name, 256)
  return (
    translated(
      name,
      locales(preferred, manifest.default_locale),
      (locale) => {
        const bytes = files['_locales/' + locale + '/messages.json']
        if (bytes && bytes.byteLength <= 2 * MB) {
          try {
            return dict(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          } catch {}
        }
        return {}
      },
      256,
    ) || name
  )
}

// Resolve only bytes in the verified package. Never display art from the
// old installation or fetch a URL to fill a missing icon during review.
export function packageIcon(manifest: unknown, files: Record<string, Uint8Array>) {
  const icons = dict(dict(manifest).icons)
  for (const size of [128, 256, 96, 64, 48, 32, 24, 16]) {
    const path = icons[size]
    if (
      typeof path !== 'string' ||
      !path.toLowerCase().endsWith('.png') ||
      /[:\\]/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      continue
    const bytes = files[path]
    if (!(bytes instanceof Uint8Array) || bytes.length > 256 * 1024) continue
    const image = staticPNG(Buffer.from(bytes).toString('base64'))
    const shape = image && noteImageSize(image)
    if (image && shape && shape.width === shape.height && shape.width <= 512) return pngPrefix + image
  }
  return undefined
}
