import { createHash } from 'node:crypto'
import { type ImportItem, type ImportSpace } from '../../shared/transfer'
import { localPNG } from './extras'
import { type SourceFolder, MB } from './files'
import { webURL } from '../../shared/urls'

type Cache = 'SidebarItemsFaviconCache' | 'ArchiveItemsFaviconCache'

// Arc uses the hexadecimal MD5 of an item ID as a legacy filename.
// Match only regular PNG files in the chosen folder. No ID becomes a
// path and no icon is fetched, even when a Profile has no Chromium cache.
export function itemIcons(files: SourceFolder, folder: Cache) {
  const names = new Map<string, string>()
  const entries = files.optional('Tab icons', () => files.filenames([folder])) ?? []
  for (const name of entries) {
    if (/^[a-f\d]{32}(?:\.png)?$/i.test(name)) names.set(name.slice(0, 32).toLowerCase(), name)
  }
  let remaining = 8 * MB
  const referenced = new Map<string, string>()
  const match = (key: string) => names.get(createHash('md5').update(key).digest('hex'))
  return (...ids: string[]) => {
    if (!names.size || remaining <= 0) return
    for (const id of ids) {
      if (!/^[\w-]{1,128}$/.test(id)) continue
      const cached = referenced.get(id)
      if (cached) return cached
      const name =
        match(id) ??
        (/^[\da-f-]{36}$/i.test(id) ? (match(id.toUpperCase()) ?? match(id.toLowerCase())) : undefined)
      if (!name) continue
      const bytes = files.optional('Tab icon', () => files.bytes([folder, name], 32768))
      if (!bytes || !localPNG(bytes) || bytes.readUInt32BE(16) > 128 || bytes.readUInt32BE(20) > 128)
        continue
      const data = 'data:image/png;base64,' + bytes.toString('base64')
      if (data.length > remaining) {
        remaining = 0
        files.problem('Some tab icons exceeded the local import limits.')
        return
      }
      remaining -= data.length
      referenced.set(id, data)
      return data
    }
    return undefined
  }
}

export function assignItemIcons(spaces: ImportSpace[], find: ReturnType<typeof itemIcons>) {
  const urls = new Set<string>()
  function visit(items: ImportItem[]) {
    for (const item of items) {
      if (item.type === 'group') {
        visit(item.children)
        continue
      }
      if (!item.sourceIds?.length) continue
      // A split's first ID is the group. The final IDs correspond to the
      // children which survived URL and document validation, in order.
      const ids = item.sourceIds.slice(-item.pages.length)
      for (const [i, page] of item.pages.entries()) {
        if (page.document || !webURL(page.url)) continue
        const png = find(ids[i])
        if (!png) continue
        page.favicon = png
        urls.add(page.url)
      }
    }
  }
  visit(spaces[0].favorites)
  for (const space of spaces) {
    visit(space.pinned)
    visit(space.today)
  }
  return urls
}
