import { constants, DatabaseSync } from 'node:sqlite'
import { lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { uid } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import type { Download, SiteSearch } from '../../shared/types'
import { type SourceFolder, MB, label, SwitchError } from './files'

// Read only named presentation columns. Never query extension-provided
// tables, saved form contents, secrets or authentication state.
export function fromTables<T>(
  path: string,
  tables: Record<string, string[]>,
  read: (db: DatabaseSync) => T,
) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 1024 * MB)
    throw new SwitchError('Choose a regular database under 1 GB.')
  if (lstatSync(path + '-wal', { throwIfNoEntry: false })?.size)
    throw new SwitchError('Quit Arc and try again. This database still has pending changes.')
  const db = new DatabaseSync(pathToFileURL(path).href + '?mode=ro&immutable=1', {
    readOnly: true,
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
  })
  try {
    db.enableDefensive(true)
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
    for (const [table, columns] of Object.entries(tables)) {
      const row = db
        .prepare("SELECT sql FROM main.sqlite_schema WHERE type='table' AND name=?")
        .get(table)
      if (!row) return
      if (typeof row.sql !== 'string' || !/^CREATE TABLE\s/i.test(row.sql))
        throw new SwitchError('Unrecognized table.')
      const fields = db.prepare('PRAGMA main.table_xinfo(' + table + ')').all()
      if (
        fields.some((c) => c.hidden !== 0) ||
        !columns.every((col) => fields.some((c) => c.name === col))
      )
        throw new SwitchError('Unrecognized columns.')
    }
    db.setAuthorizer((action, table, column, source, trigger) => {
      if (trigger) return constants.SQLITE_DENY
      if (action === constants.SQLITE_SELECT) return constants.SQLITE_OK
      if (action === constants.SQLITE_FUNCTION && column && ['substr', 'length'].includes(column))
        return constants.SQLITE_OK
      if (
        action === constants.SQLITE_READ &&
        source === 'main' &&
        table &&
        column &&
        Object.hasOwn(tables, table) &&
        tables[table].includes(column)
      )
        return constants.SQLITE_OK
      return constants.SQLITE_DENY
    })
    return read(db)
  } finally {
    db.close()
  }
}

export function readDownloads(path: string, profileId: string, now = Date.now()) {
  return (
    fromTables(
      path,
      {
        downloads: ['id', 'target_path', 'start_time', 'total_bytes', 'state'],
        downloads_url_chains: ['id', 'chain_index', 'url'],
      },
      (db) => {
        const urls = new Map<number, string>()
        let bytes = 0
        // Keep the address the user requested. Intermediate redirects are
        // neither new downloads nor a reason to start a network request.
        let links = 0,
          files = 0
        const excess = 'More than 100,000 download records. This Profile’s download list was left out.'
        for (const row of db
          .prepare(
            'SELECT id,substr(url,1,4097) AS address FROM main.downloads_url_chains NOT INDEXED WHERE chain_index=0 LIMIT 100001',
          )
          .iterate()) {
          if (++links > 100_000) throw new SwitchError(excess)
          if (typeof row.id !== 'number' || typeof row.address !== 'string' || row.address.length > 4096)
            continue
          const url = webURL(row.address)
          if (!url) continue
          bytes += url.href.length
          if (bytes > 8 * MB) throw new SwitchError('Too many download addresses.')
          urls.set(row.id, url.href)
        }
        const items: Download[] = []
        for (const row of db
          .prepare(
            'SELECT id,substr(target_path,-1024) AS file,start_time/1000 - 11644473600000 AS stamp,total_bytes AS bytes FROM main.downloads NOT INDEXED WHERE state=1 LIMIT 100001',
          )
          .iterate()) {
          if (++files > 100_000) throw new SwitchError(excess)
          const source = typeof row.id === 'number' && urls.get(row.id)
          const name = typeof row.file === 'string' && label(row.file.split(/[/\\]/).at(-1), 255)
          if (!name || !source || typeof row.stamp !== 'number' || row.stamp < 1 || row.stamp > now)
            continue
          const size =
            typeof row.bytes === 'number' && Number.isSafeInteger(row.bytes) && row.bytes > 0
              ? row.bytes
              : 0
          items.push({
            id: uid(),
            profileId,
            name,
            source,
            started: row.stamp,
            path: '',
            bytes: size,
            size,
            state: 'completed',
            imported: true,
          })
        }
        return items.sort((a, b) => b.started - a.started)
      },
    ) ?? []
  )
}

export function siteSearches(path: string) {
  return (
    fromTables(path, { keywords: ['short_name', 'keyword', 'url', 'prepopulate_id'] }, (db) => {
      const entries: SiteSearch[] = []
      const seen = new Set<string>()
      for (const row of db
        .prepare(
          'SELECT substr(short_name,1,80) AS title,substr(keyword,1,81) AS word,substr(url,1,4097) AS template FROM main.keywords NOT INDEXED WHERE prepopulate_id=0 LIMIT 2049',
        )
        .iterate()) {
        const name = label(row.title, 80)
        const keyword = label(row.word, 81).toLowerCase()
        const template =
          typeof row.template === 'string' ? row.template.replaceAll('{searchTerms}', '%s') : ''
        if (
          !name ||
          !keyword ||
          keyword.length > 80 ||
          /\s/.test(keyword) ||
          seen.has(keyword) ||
          !template.includes('%s') ||
          template.length > 4096 ||
          /[{}\p{Cc}\p{Bidi_Control}]/u.test(template)
        )
          continue
        const url = webURL(template.replaceAll('%s', 'placeholder'))
        if (url?.protocol !== 'https:' || url.host.includes('placeholder')) continue
        seen.add(keyword)
        entries.push({ name, keyword, template, id: uid() })
      }
      return entries
    }) ?? []
  )
}

export function savedIcons(path: string, wanted: Set<string>) {
  const icons = new Map<string, string>()
  if (!wanted.size) return icons
  fromTables(
    path,
    { icon_mapping: ['page_url', 'icon_id'], favicon_bitmaps: ['icon_id', 'width', 'image_data'] },
    (db) => {
      const idByURL = new Map<string, number>()
      const ids = new Set<number>()
      for (const { page, icon_id } of db
        .prepare(
          'SELECT substr(page_url,1,4096) AS page,icon_id FROM main.icon_mapping NOT INDEXED LIMIT 300000',
        )
        .iterate()) {
        if (typeof page !== 'string' || typeof icon_id !== 'number' || !wanted.has(page)) continue
        idByURL.set(page, icon_id)
        ids.add(icon_id)
      }
      if (!ids.size) return
      const png = new Map<number, { distance: number; url: string }>()
      let total = 0
      for (const { icon_id, width, image_data } of db
        .prepare(
          'SELECT icon_id,width,image_data FROM main.favicon_bitmaps NOT INDEXED WHERE width BETWEEN 8 AND 128 AND length(image_data) BETWEEN 33 AND 32768 LIMIT 200000',
        )
        .iterate()) {
        if (
          typeof icon_id !== 'number' ||
          !ids.has(icon_id) ||
          typeof width !== 'number' ||
          !(image_data instanceof Uint8Array)
        )
          continue
        const bytes = Buffer.from(image_data.buffer, image_data.byteOffset, image_data.byteLength)
        if (
          bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          bytes.toString('ascii', 12, 16) !== 'IHDR' ||
          bytes.readUInt32BE(16) !== width ||
          bytes.readUInt32BE(20) > 128
        )
          continue
        const distance = Math.abs(width - 32)
        if ((png.get(icon_id)?.distance ?? Infinity) <= distance) continue
        total += bytes.length
        if (total > 12 * MB) break
        png.set(icon_id, { distance, url: 'data:image/png;base64,' + bytes.toString('base64') })
      }
      let size = 0
      for (const [page, id] of idByURL) {
        const data = png.get(id)?.url
        if (data && (size += data.length) <= 12 * MB) icons.set(page, data)
      }
    },
  )
  return icons
}

export function profileTables(files: SourceFolder, dir: string, id: string, pages: Set<string>) {
  function read<T>(label: string, base: string, load: (p: string) => T) {
    return files.optional(dir + ' · ' + label, () => {
      const p = files.path(['User Data', dir, base])
      return p ? load(p) : undefined
    })
  }
  return {
    downloads: read('Download history', 'History', (p) => readDownloads(p, id)) ?? [],
    icons: read('Website icons', 'Favicons', (p) => savedIcons(p, pages)) ?? new Map<string, string>(),
    searches: read('Site Search', 'Web Data', siteSearches) ?? [],
  }
}
