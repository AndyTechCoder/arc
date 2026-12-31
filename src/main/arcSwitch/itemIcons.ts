import { createHash } from 'node:crypto'
import { type TabIconReader, unwrap } from '../../shared/arcFormat'
import { bookmarkPNG } from '../../shared/bookmarks'
import { staticPNG } from './notePNG'
import { type SourceFolder, MB } from './files'

type Cache = 'SidebarItemsFaviconCache' | 'ArchiveItemsFaviconCache'

// Arc uses the hexadecimal MD5 of an item ID as a legacy filename.
// Match only regular PNG files in the chosen folder. No ID becomes a
// path and no icon is fetched, even when a Profile has no Chromium cache.
export function itemIcons(files: SourceFolder, folder?: Cache): TabIconReader {
  const names = new Map<string, string>()
  // Sidebar and Archive backups can carry their own PNGs. Resolve IDs
  // against the cache only when reading the corresponding current file.
  const entries = folder ? (files.optional('Tab icons', () => files.filenames([folder])) ?? []) : []
  for (const name of entries) {
    if (/^[a-f\d]{32}(?:\.png)?$/i.test(name)) names.set(name.slice(0, 32).toLowerCase(), name)
  }
  let remaining = 8 * MB
  const referenced = new Map<string, string>()
  const match = (key: string) => names.get(createHash('md5').update(key).digest('hex'))
  const keep = (data: string) => {
    if (data.length > remaining) {
      remaining = 0
      files.problem('Some tab icons exceeded the local import limits.')
      return
    }
    remaining -= data.length
    return data
  }
  function sanitized(raw: string) {
    if (raw.length > 43692 || !bookmarkPNG('data:image/png;base64,' + raw)) return
    if (Buffer.byteLength(raw, 'base64') > 32768) return
    const png = staticPNG(raw)
    if (png) return 'data:image/png;base64,' + png
    return undefined
  }
  return (tab, ...ids) => {
    if (remaining <= 0) return
    // A snapshot can outlive the on-disk cache or have a different icon
    // from today's tab with the same ID. Prefer the tab's own saved PNG.
    const raw = unwrap(tab.savedFaviconPNGData)
    const embedded = typeof raw === 'string' && sanitized(raw)
    if (embedded) return keep(embedded)
    if (!folder || !names.size) return
    for (const id of ids) {
      if (!/^[\w-]{1,128}$/.test(id)) continue
      const cached = referenced.get(id)
      if (cached) return cached
      const name =
        match(id) ??
        (/^[\da-f-]{36}$/i.test(id) ? (match(id.toUpperCase()) ?? match(id.toLowerCase())) : undefined)
      if (!name) continue
      const bytes = files.optional('Tab icon', () => files.bytes([folder, name], 32768))
      if (!bytes) continue
      const data = sanitized(bytes.toString('base64'))
      if (!data) continue
      const saved = keep(data)
      if (saved) referenced.set(id, saved)
      return saved
    }
    return undefined
  }
}
