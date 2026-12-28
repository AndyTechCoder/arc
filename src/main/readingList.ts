import type { DatabaseSync } from 'node:sqlite'
import { bookmarkPNG } from '../shared/bookmarks'
import {
  type ReadingSnapshot,
  type ReadingOperation,
  type ReadingReply,
  articlePageSize,
  articleLimit,
  articleTitle,
  articleURL,
  type SavedArticle,
  type ReadingEntry,
} from '../shared/readingList'

export type StagedArticle = SavedArticle & { icon?: string }
export type EntryChange = { kind: 'added' | 'updated' | 'removed'; entry: ReadingEntry }
type ChangeListener = (change: EntryChange) => void
// A granted extension can request all public entries in one call. Bound
// the aggregate size as well as the number of records in such a reply.
const textBudget = 48 * 1024 * 1024
function textBytes(row: SavedArticle) {
  return Buffer.byteLength(row.url) + Buffer.byteLength(row.title)
}
type Match = Partial<Pick<ReadingEntry, 'title' | 'url' | 'hasBeenRead'>>

function checkEntry(entry: SavedArticle) {
  if (
    articleURL(entry.url) !== entry.url ||
    articleTitle(entry.title) !== entry.title ||
    typeof entry.hasBeenRead !== 'boolean' ||
    typeof entry.seen !== 'boolean' ||
    (entry.hasBeenRead && !entry.seen) ||
    ![entry.creationTime, entry.firstReadTime, entry.lastUpdateTime, entry.titleUpdateTime].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 8.64e15,
    ) ||
    !Number.isInteger(entry.estimatedReadSeconds) ||
    entry.estimatedReadSeconds < 0 ||
    entry.estimatedReadSeconds > 0x7fffffff
  )
    throw Error('Invalid reading list entry.')
}

export function publicEntry({
  url,
  title,
  hasBeenRead,
  creationTime,
  lastUpdateTime,
}: SavedArticle): ReadingEntry {
  return { url, title, hasBeenRead, creationTime, lastUpdateTime }
}

// All access is scoped to the owning Library and Profile. An import only
// targets a new, unpublished Profile. It cannot wake extension listeners.
export class ReadingLists {
  changed?: (profile: string, revision: number) => void
  private watchers = new Map<string, Set<ChangeListener>>()
  private versions = new Map<string, number>()
  private usage = new Map<string, { rows: number; bytes: number }>()
  constructor(private readonly db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS readingList(
      id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT NOT NULL,
      url TEXT NOT NULL, entry TEXT NOT NULL, icon TEXT,
      read INTEGER GENERATED ALWAYS AS (json_extract(entry,'$.hasBeenRead')) STORED,
      updated INTEGER GENERATED ALWAYS AS (json_extract(entry,'$.lastUpdateTime')) STORED,
      bytes INTEGER GENERATED ALWAYS AS (octet_length(url)+octet_length(json_extract(entry,'$.title'))) STORED,
      UNIQUE(profile,url)
    );
    CREATE INDEX IF NOT EXISTS readingStatus ON readingList(profile, read, updated DESC);
    CREATE INDEX IF NOT EXISTS readingOrder ON readingList(profile,id);
    CREATE TABLE IF NOT EXISTS readingSeen(profile TEXT PRIMARY KEY, through INTEGER NOT NULL) WITHOUT ROWID`)
  }
  // The sidebar marks all existing entries seen at once. Store a per-Profile
  // boundary so opening a long list does not rewrite every unread article.
  // AUTOINCREMENT prevents the next add from inheriting a deleted row's ID.
  private seenThrough(profile: string) {
    return Number(
      this.db.prepare('SELECT through FROM readingSeen WHERE profile=?').get(profile)?.through ?? 0,
    )
  }
  private markSeen(profile: string) {
    this.db
      .prepare(
        `INSERT INTO readingSeen(profile,through)
      SELECT profile,id FROM readingList WHERE profile=? ORDER BY id DESC LIMIT 1
      ON CONFLICT(profile) DO UPDATE SET through=excluded.through WHERE through<excluded.through`,
      )
      .run(profile)
  }
  clear(profile: string) {
    this.db.prepare('DELETE FROM readingList WHERE profile=?').run(profile)
    this.db.prepare('DELETE FROM readingSeen WHERE profile=?').run(profile)
    this.watchers.delete(profile)
    this.versions.delete(profile)
    this.usage.delete(profile)
  }
  private size(profile: string) {
    let size = this.usage.get(profile)
    if (!size) {
      const values = this.db
        .prepare('SELECT count(*) AS n, sum(bytes) AS total FROM readingList WHERE profile=?')
        .get(profile)!
      size = { rows: Number(values.n), bytes: Number(values.total ?? 0) }
      this.usage.set(profile, size)
    }
    return size
  }
  import(profile: string, rows: StagedArticle[]) {
    if (!rows.length) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (rows.length > articleLimit || this.size(profile).rows)
        throw Error('Expected an empty reading list.')
      const add = this.db.prepare('INSERT INTO readingList(profile,url,entry,icon) VALUES(?,?,?,?)')
      let bytes = 0
      for (const { icon, ...row } of rows) {
        checkEntry(row)
        bytes += textBytes(row)
        if (bytes > textBudget) throw Error('Reading list is full.')
        add.run(profile, row.url, JSON.stringify(row), bookmarkPNG(icon) ? icon : null)
      }
      this.db.exec('COMMIT')
      this.usage.set(profile, { rows: rows.length, bytes })
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  watch(profile: string, listener: ChangeListener) {
    const set = this.watchers.get(profile) ?? new Set<ChangeListener>()
    this.watchers.set(profile, set)
    set.add(listener)
    return () => {
      set.delete(listener)
      if (!set.size && this.watchers.get(profile) === set) this.watchers.delete(profile)
    }
  }
  version(profile: string) {
    return this.versions.get(profile) ?? 0
  }
  private notify(profile: string, kind: EntryChange['kind'], row: SavedArticle) {
    this.versions.set(profile, this.version(profile) + 1)
    this.changed?.(profile, this.version(profile))
    for (const listener of this.watchers.get(profile) ?? []) {
      try {
        listener({ kind, entry: publicEntry(row) })
      } catch {
        // A closing listener does not invalidate a committed edit.
      }
    }
  }
  image(profile: string, url: string) {
    const row = this.db
      .prepare('SELECT icon FROM readingList WHERE profile=? AND url=?')
      .get(profile, articleURL(url))
    return typeof row?.icon === 'string' ? row.icon : undefined
  }
  get(profile: string, url: string): SavedArticle | undefined {
    const row = this.db
      .prepare('SELECT id,entry FROM readingList WHERE profile=? AND url=?')
      .get(profile, articleURL(url))
    if (!row) return
    const saved = JSON.parse(String(row.entry)) as SavedArticle
    if (!saved.seen && Number(row.id) <= this.seenThrough(profile)) saved.seen = true
    return saved
  }
  query(profile: string, query: Match = {}): SavedArticle[] {
    const matches = (item: SavedArticle) =>
      (query.title === undefined || item.title === query.title) &&
      (query.hasBeenRead === undefined || item.hasBeenRead === query.hasBeenRead)
    if (query.url !== undefined) {
      const row = this.get(profile, query.url)
      return row && matches(row) ? [row] : []
    }
    const through = this.seenThrough(profile)
    const result: SavedArticle[] = []
    for (const row of this.db
      .prepare('SELECT id,entry FROM readingList WHERE profile=? ORDER BY url')
      .iterate(profile)) {
      const item = JSON.parse(String(row.entry)) as SavedArticle
      if (!matches(item)) continue
      if (Number(row.id) <= through) item.seen = true
      result.push(item)
    }
    return result
  }
  private write(profile: string, row: SavedArticle, old?: SavedArticle, icon?: string) {
    checkEntry(row)
    const size = this.size(profile)
    const bytes = size.bytes + textBytes(row) - (old ? textBytes(old) : 0)
    if (bytes > textBudget || (!old && size.rows >= articleLimit)) throw Error('Reading list is full.')
    this.db
      .prepare(
        'INSERT INTO readingList(profile,url,entry,icon) VALUES(?,?,?,?) ON CONFLICT(profile,url) DO UPDATE SET entry=excluded.entry',
      )
      .run(profile, row.url, JSON.stringify(row), bookmarkPNG(icon) ? icon : null)
    size.bytes = bytes
    if (!old) size.rows++
  }
  add(profile: string, input: Required<Match>, icon?: string) {
    const url = articleURL(input.url)
    const title = articleTitle(input.title)
    if (typeof input.hasBeenRead !== 'boolean') throw Error('Invalid read status.')
    if (this.get(profile, url)) throw Error('Duplicate URL.')
    const now = Date.now()
    const entry: SavedArticle = {
      url,
      title,
      hasBeenRead: false,
      seen: false,
      creationTime: now,
      lastUpdateTime: now,
      titleUpdateTime: now,
      estimatedReadSeconds: 0,
      firstReadTime: 0,
    }
    const result = input.hasBeenRead
      ? { ...entry, hasBeenRead: true, seen: true, firstReadTime: now }
      : entry
    this.write(profile, result, undefined, icon)
    this.notify(profile, 'added', entry)
    if (input.hasBeenRead) this.notify(profile, 'updated', result)
  }
  // Page by status in the panel. Keep query() in URL order for extensions.
  // Never send the full set of article titles and icons for a single scroll.
  private page(profile: string, op: Extract<ReadingOperation, { kind: 'page' }>): ReadingSnapshot {
    const { hasBeenRead, offset } = op
    if (
      typeof hasBeenRead !== 'boolean' ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset >= articleLimit
    )
      throw Error('Invalid reading list offset.')
    if (op.markSeen === true) this.markSeen(profile)
    const totals = this.db
      .prepare('SELECT read AS status,count(*) AS n FROM readingList WHERE profile=? GROUP BY read')
      .all(profile)
    const data = this.db
      .prepare(
        `SELECT entry,icon FROM readingList
      WHERE profile=? AND read=? ORDER BY updated DESC,id LIMIT ? OFFSET ?`,
      )
      .all(profile, +hasBeenRead, articlePageSize, offset)
    const current = op.current ? this.get(profile, op.current) : undefined
    return {
      revision: this.version(profile),
      unread: Number(totals.find((t) => t.status === 0)?.n ?? 0),
      read: Number(totals.find((t) => t.status === 1)?.n ?? 0),
      current: current ? (current.hasBeenRead ? 'read' : 'unread') : undefined,
      entries: data.map(({ entry, icon }) => ({
        ...publicEntry(JSON.parse(String(entry))),
        ...(bookmarkPNG(icon) ? { icon } : {}),
      })),
    }
  }

  panel(profile: string, op: ReadingOperation): ReadingReply {
    if (op.kind === 'page') return this.page(profile, op)
    if (op.kind === 'save') {
      const existing = this.get(profile, op.url)
      if (!existing) this.add(profile, { url: op.url, title: op.title, hasBeenRead: false }, op.icon)
      else if (existing.hasBeenRead) this.update(profile, { url: op.url, hasBeenRead: false })
      else return 'existing'
      return 'added'
    }
    // A row on screen may have been deleted and re-created elsewhere, even
    // with an identical URL. A stale click must not change its replacement.
    if (op.revision !== this.version(profile)) return 'changed'
    if (op.kind === 'set' && typeof op.hasBeenRead === 'boolean')
      this.update(profile, { url: op.url, hasBeenRead: op.hasBeenRead })
    else if (op.kind === 'remove') this.remove(profile, op.url)
    else throw Error('Unknown reading list action.')
    return 'done'
  }

  update(profile: string, input: Match & { url: string }) {
    if (input.title === undefined && input.hasBeenRead === undefined)
      throw Error('At least one of `title` or `hasBeenRead` must be provided.')
    const old = this.get(profile, input.url)
    if (!old) throw Error('URL not found.')
    const changed: SavedArticle[] = []
    const now = Date.now()
    let item = old
    if (input.title !== undefined) {
      const title = articleTitle(input.title)
      if (title !== item.title) {
        item = { ...item, title, titleUpdateTime: now }
        changed.push(item)
      }
    }
    const read = input.hasBeenRead
    if (read !== undefined && read !== item.hasBeenRead) {
      if (typeof read !== 'boolean') throw Error('Invalid read status.')
      item = {
        ...item,
        hasBeenRead: read,
        seen: true,
        lastUpdateTime: now,
        firstReadTime: item.firstReadTime || (read ? now : 0),
      }
      changed.push(item)
    }
    if (!changed.length) return
    this.write(profile, item, old)
    for (const next of changed) this.notify(profile, 'updated', next)
  }
  remove(profile: string, url: string) {
    const row = this.get(profile, url)
    if (!row) throw Error('URL not found.')
    this.db.prepare('DELETE FROM readingList WHERE profile=? AND url=?').run(profile, row.url)
    const size = this.usage.get(profile)
    if (size) {
      size.bytes -= textBytes(row)
      size.rows--
    }
    this.notify(profile, 'removed', row)
  }
}
