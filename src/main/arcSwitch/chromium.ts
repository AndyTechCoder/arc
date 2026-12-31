import { constants, DatabaseSync } from 'node:sqlite'
import { lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { uid } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import { compatibleEngineEdits, installedEngine, shortcutTemplate, type EditedEngine } from './engines'
import { downloadHint, type DownloadHints } from './downloadHints'
import { staticPNG } from './notePNG'
import type { Download, SiteSearch } from '../../shared/types'
import { type SourceFolder, MB, label, SwitchError } from './files'

// Read only named presentation columns. Never query extension-provided
// tables, saved form contents, secrets or authentication state.
export function fromTables<T>(
  path: string,
  tables: Record<string, string[]>,
  read: (db: DatabaseSync, available: (table: string, field: string) => boolean) => T,
  optional: Record<string, string[]> = {},
  integerKeys: Record<string, string> = {},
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
    const allowed = new Map<string, Set<string>>()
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
      // Only run per-visit lookups against a single INTEGER PRIMARY KEY.
      // An unindexed replacement would turn a large import into repeated scans.
      const key = integerKeys[table]
      if (
        key &&
        (fields.filter((c) => c.pk).length !== 1 ||
          !fields.some(
            (c) => c.name === key && c.pk === 1 && String(c.type).toUpperCase() === 'INTEGER',
          ))
      )
        throw new SwitchError('Unrecognized table key.')
      const extras = (optional[table] ?? []).filter((name) => fields.some((c) => c.name === name))
      allowed.set(table, new Set([...columns, ...extras]))
    }
    const available = (table: string, field: string) => allowed.get(table)?.has(field) ?? false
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
        available(table, column)
      )
        return constants.SQLITE_OK
      return constants.SQLITE_DENY
    })
    return read(db, available)
  } finally {
    db.close()
  }
}

export function readDownloads(path: string, profileId: string, now = Date.now(), hints?: DownloadHints) {
  return (
    fromTables(
      path,
      {
        downloads: ['id', 'target_path', 'start_time', 'total_bytes', 'state'],
        downloads_url_chains: ['id', 'chain_index', 'url'],
      },
      (db, available) => {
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
        // A Chromium download may have a raw 32-byte SHA-256 and a
        // completion time. Keep only matching metadata. Never follow
        // target_path or treat it as permission to read the old file.
        const hash = available('downloads', 'hash') ? 'substr(hash,1,33)' : 'NULL'
        const end = available('downloads', 'end_time') ? 'end_time/1000 - 11644473600000' : 'NULL'
        const received = available('downloads', 'received_bytes') ? 'received_bytes' : 'NULL'
        const guid = hints?.size && available('downloads', 'guid') ? 'substr(guid,1,37)' : 'NULL'
        const items: Download[] = []
        for (const row of db
          .prepare(
            'SELECT id,substr(target_path,-1024) AS file,start_time/1000 - 11644473600000 AS stamp,total_bytes AS bytes,' +
              hash +
              ' AS digest,' +
              end +
              ' AS completed,' +
              received +
              ' AS received,' +
              guid +
              ' AS guid FROM main.downloads NOT INDEXED WHERE state=1 LIMIT 100001',
          )
          .iterate()) {
          if (++files > 100_000) throw new SwitchError(excess)
          const source = typeof row.id === 'number' && urls.get(row.id)
          const name = typeof row.file === 'string' && label(row.file.split(/[/\\]/).at(-1), 255)
          if (!name || !source || typeof row.stamp !== 'number' || row.stamp < 1 || row.stamp > now)
            continue
          const size =
            [row.received, row.bytes].find(
              (v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0,
            ) ?? 0
          const sha256 =
            row.digest instanceof Uint8Array && row.digest.byteLength === 32
              ? Buffer.from(row.digest).toString('hex')
              : undefined
          const completed =
            typeof row.completed === 'number' &&
            Number.isSafeInteger(row.completed) &&
            row.completed >= row.stamp &&
            row.completed <= now
              ? row.completed
              : undefined
          const renameHint = sha256 && size ? downloadHint(hints, row.guid, name, row.stamp) : undefined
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
            ...((sha256 || completed) && {
              arcDownload: { sha256, completed, ...(renameHint && { renameHint }) },
            }),
          })
        }
        return items.sort((a, b) => b.started - a.started)
      },
      { downloads: ['hash', 'end_time', 'received_bytes', 'guid'] },
    ) ?? []
  )
}

// A missing table and a valid table with no shortcuts mean different things.
// Only the latter should replace this Profile's default Site Search list.
function siteSearchList(path: string, locale?: string, report?: (message: string) => void) {
  return fromTables(
    path,
    { keywords: ['short_name', 'keyword', 'url', 'prepopulate_id'] },
    (db, available) => {
      // Chromium only matches explicitly activated user keywords. Old
      // databases predate activation and have no is_active column.
      const active = available('keywords', 'is_active') ? 'CASE WHEN is_active=1 THEN 1 ELSE 0 END' : '1'
      const onlyGet = available('keywords', 'search_url_post_params')
        ? " AND (search_url_post_params IS NULL OR search_url_post_params='')"
        : ''
      // Count omitted POST rows separately. Their bodies never leave
      // SQLite and they do not consume the 2,048 usable GET slots.
      let omitted =
        onlyGet && report
          ? db
              .prepare(
                "SELECT 1 FROM main.keywords NOT INDEXED WHERE prepopulate_id=0 AND search_url_post_params<>'' LIMIT 2049",
              )
              .all().length
          : 0
      const entries: SiteSearch[] = []
      const seen = new Map<string, number>()
      let count = 0
      for (const row of db
        .prepare(
          'SELECT ' +
            active +
            ' AS active,substr(short_name,1,80) AS title,substr(keyword,1,81) AS word,substr(url,1,4097) AS template FROM main.keywords NOT INDEXED WHERE prepopulate_id=0' +
            onlyGet +
            ' LIMIT 2049',
        )
        .iterate()) {
        if (++count > 2048) {
          report?.('Site Search exceeded the 2,048 row limit. Some shortcuts were left out.')
          break
        }
        const name = label(row.title, 80)
        const keyword = label(row.word, 81).toLowerCase()
        const template = shortcutTemplate(row.template, keyword, locale)
        if (!name || !keyword || keyword.length > 80 || /\s/.test(keyword) || !template) {
          omitted++
          continue
        }
        // An inactive auto-discovered row must not shadow the user's
        // active shortcut, even when it occurs earlier in Web Data.
        const index = seen.get(keyword)
        if (index !== undefined && (!entries[index].inactive || row.active !== 1)) continue
        const at = index ?? entries.length
        seen.set(keyword, at)
        entries[at] = {
          name,
          keyword,
          template,
          id: uid(),
          ...(row.active === 1 ? {} : { inactive: true }),
        }
      }
      const edits: EditedEngine[] = []
      if (available('keywords', 'safe_for_autoreplace')) {
        // Only edited built-ins. An unmodified regional catalog is not
        // a list of the user's custom shortcuts. The endpoint stays local.
        for (const row of db
          .prepare(
            'SELECT prepopulate_id AS code,substr(short_name,1,81) AS title,substr(keyword,1,81) AS word,substr(url,1,4097) AS template FROM main.keywords NOT INDEXED WHERE prepopulate_id>0 AND safe_for_autoreplace=0' +
              onlyGet +
              ' LIMIT 64',
          )
          .iterate()) {
          const engine = installedEngine(row.template, row.code)
          const name = label(row.title, 81)
          const keyword = label(row.word, 81).toLowerCase()
          if (
            !engine ||
            !name ||
            !keyword ||
            keyword.length > 80 ||
            name.length > 80 ||
            /[\s\p{Bidi_Control}]/u.test(keyword) ||
            /\p{Bidi_Control}/u.test(name) ||
            seen.has(keyword) ||
            edits.some((a) => a.engine === engine || a.keyword === keyword)
          ) {
            omitted++
            continue
          }
          edits.push({ engine, name, keyword })
        }
      }
      const engineAliases = compatibleEngineEdits(edits)
      omitted += edits.length - engineAliases.length
      if (omitted)
        report?.(
          (omitted > 2048 ? 'Over 2,048' : String(omitted)) +
            (omitted === 1 ? ' Site Search shortcut was' : ' Site Search shortcuts were') +
            ' left out. Switch supports shortcuts with valid names and keywords, HTTPS addresses and compatible GET searches.',
        )
      return { entries, engineAliases }
    },
    { keywords: ['is_active', 'search_url_post_params', 'safe_for_autoreplace'] },
  )
}

export function siteSearches(path: string) {
  return siteSearchList(path)?.entries ?? []
}

type IconRequests = {
  wanted: ReadonlySet<string>
  sidebar: ReadonlySet<string>
  archived: ReadonlySet<string>
  visited?: (url: string) => boolean
}

// The origin fallback is strictly for the sidebar. A visit, a bookmark,
// an Archive entry or a Reading List page keeps its own lookup.
function savedIcons(
  path: string,
  { wanted, sidebar, archived, visited }: IconRequests,
  limited?: () => void,
) {
  const icons = new Map<string, string>()
  const sidebarFallback = new Map<string, string>()
  const archiveIcons = new Map<string, string>()
  if (!wanted.size && !archived.size && !visited) return { icons, sidebarFallback, archiveIcons }
  fromTables(
    path,
    { icon_mapping: ['page_url', 'icon_id'], favicon_bitmaps: ['icon_id', 'width', 'image_data'] },
    (db, available) => {
      // Prefer an exact URL. For a sidebar anchor Chromium can have
      // stored the icon against the document without its fragment.
      const pages = new Set([...wanted].map((url) => url.split('#', 1)[0]))
      const matches = new Map<string, number[]>()
      // An icon can serve several categories. Charge its bitmap once
      // against the earliest applicable budget, independent of row order.
      const budgets = { pages: 0, history: 0, fallback: 0, archive: 0 }
      type Bucket = keyof typeof budgets
      const required = new Map<number, Bucket>()
      // Chromium's PageUrlType distinguishes real pages (0) from
      // redirect sources. Only try a fallback when this is known.
      const typed = available('icon_mapping', 'page_url_type')
      const origins = new Set<string>()
      if (typed)
        for (const page of sidebar) {
          const origin = webURL(page)?.origin
          if (origin) origins.add(origin)
        }
      const shared = new Map<string, number | null>()
      let rows = 0
      for (const { page, icon_id, kind } of db
        .prepare(
          'SELECT substr(page_url,1,32769) AS page,icon_id,' +
            (typed ? 'page_url_type' : 'NULL') +
            ' AS kind FROM main.icon_mapping NOT INDEXED LIMIT 300001',
        )
        .iterate()) {
        if (++rows > 300000) {
          // A later row could have made the origin ambiguous.
          shared.clear()
          limited?.()
          break
        }
        if (typeof page !== 'string' || page.length > 32768 || typeof icon_id !== 'number') continue
        if (kind === 0 && origins.size) {
          const origin = webURL(page)?.origin
          if (origin && origins.has(origin)) {
            const previous = shared.get(origin)
            shared.set(origin, previous === undefined || previous === icon_id ? icon_id : null)
          }
        }
        let bucket: Bucket
        if (pages.has(page) || wanted.has(page)) bucket = 'pages'
        else if (visited?.(page)) bucket = 'history'
        else if (archived.has(page)) bucket = 'archive'
        else continue
        // Several bitmaps can refer to an address, including a large
        // touch icon that cannot be used in a browser's sidebar.
        const list = matches.get(page) ?? []
        if (list.length >= 8 || list.includes(icon_id)) continue
        list.push(icon_id)
        matches.set(page, list)
        const previous = required.get(icon_id)
        if (!previous || previous === 'archive' || bucket === 'pages') required.set(icon_id, bucket)
      }
      for (const id of shared.values()) {
        if (id !== null && (!required.has(id) || required.get(id) === 'archive'))
          required.set(id, 'fallback')
      }
      if (!required.size) return
      const png = new Map<number, { distance: number; url: string }>()
      rows = 0
      for (const { icon_id, width, image_data } of db
        .prepare(
          'SELECT icon_id,width,image_data FROM main.favicon_bitmaps NOT INDEXED WHERE width BETWEEN 8 AND 128 AND length(image_data) BETWEEN 33 AND 32768 LIMIT 200001',
        )
        .iterate()) {
        if (++rows > 200000) {
          limited?.()
          break
        }
        if (
          typeof icon_id !== 'number' ||
          typeof width !== 'number' ||
          !(image_data instanceof Uint8Array)
        )
          continue
        const bucket = required.get(icon_id)
        if (!bucket) continue
        const bytes = Buffer.from(image_data.buffer, image_data.byteOffset, image_data.byteLength)
        if (
          bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          bytes.toString('ascii', 12, 16) !== 'IHDR' ||
          bytes.readUInt32BE(16) !== width ||
          !bytes.readUInt32BE(20) ||
          bytes.readUInt32BE(20) > 128
        )
          continue
        const distance = Math.abs(width - 32)
        const old = png.get(icon_id)
        if (old && old.distance <= distance) continue
        const sanitized = staticPNG(bytes.toString('base64'))
        if (!sanitized) continue
        const url = 'data:image/png;base64,' + sanitized
        const next = budgets[bucket] + url.length - (old?.url.length ?? 0)
        if (next > 12 * MB) {
          limited?.()
          continue
        }
        budgets[bucket] = next
        png.set(icon_id, { distance, url })
      }
      function best(page: string) {
        let saved: { distance: number; url: string } | undefined
        for (const id of matches.get(page) ?? []) {
          const candidate = png.get(id)
          if (candidate && (!saved || saved.distance > candidate.distance)) saved = candidate
        }
        return saved?.url
      }
      let size = 0
      function add(page: string, data: string | undefined, target = icons) {
        if (!data) return
        if (size + data.length > 12 * MB) return limited?.()
        size += data.length
        target.set(page, data)
      }
      // Reserve the first part of the budget for sidebar icons, even when
      // history is much larger and appears earlier in the source database.
      for (const page of wanted) add(page, best(page) ?? best(page.split('#', 1)[0]))
      if (visited)
        for (const page of matches.keys()) if (!icons.has(page) && visited(page)) add(page, best(page))
      // Give exact hits the entire budget first. Don't replace a
      // distinct local icon if its bitmap was damaged or too large.
      if (shared.size)
        for (const page of sidebar) {
          if (icons.has(page) || matches.has(page) || matches.has(page.split('#', 1)[0])) continue
          const origin = webURL(page)?.origin
          const id = origin ? shared.get(origin) : undefined
          if (id != null) add(page, png.get(id)?.url, sidebarFallback)
        }
      // A large Archive must not displace open tabs, History, or a
      // sleeping Favorite. No fragment or host fallback for closed tabs.
      for (const page of archived) {
        const exact = best(page)
        if (!exact) continue
        if (icons.get(page) === exact) archiveIcons.set(page, exact)
        else add(page, exact, archiveIcons)
      }
    },
    { icon_mapping: ['page_url_type'] },
  )
  return { icons, sidebarFallback, archiveIcons }
}

export function profileTables(
  files: SourceFolder,
  dir: string,
  id: string,
  requests: IconRequests,
  hints?: DownloadHints,
  locale?: string,
) {
  function read<T>(label: string, base: string, load: (p: string) => T) {
    return files.optional(dir + ' · ' + label, () => {
      const p = files.path(['User Data', dir, base])
      return p ? load(p) : undefined
    })
  }
  const searches = read('Site Search', 'Web Data', (p) =>
    siteSearchList(p, locale, (message) => files.problem(dir + ' · ' + message)),
  )
  return {
    downloads: read('Download history', 'History', (p) => readDownloads(p, id, Date.now(), hints)) ?? [],
    ...(read('Website icons', 'Favicons', (p) =>
      savedIcons(p, requests, () =>
        files.problem(dir + ' · Some website icons exceeded the local import limits.'),
      ),
    ) ?? {
      icons: new Map<string, string>(),
      sidebarFallback: new Map<string, string>(),
      archiveIcons: new Map<string, string>(),
    }),
    hasSearchList: searches !== undefined,
    searches: searches?.entries ?? [],
    engineAliases: searches?.engineAliases ?? [],
  }
}
