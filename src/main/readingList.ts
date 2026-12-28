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
  constructor(private readonly db: DatabaseSync) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS readingList(profile TEXT NOT NULL, url TEXT NOT NULL, entry TEXT NOT NULL, icon TEXT, PRIMARY KEY(profile,url)) WITHOUT ROWID',
    )
    db.exec(`CREATE INDEX IF NOT EXISTS readingStatus ON readingList(
      profile, json_extract(entry,'$.hasBeenRead'), json_extract(entry,'$.lastUpdateTime') DESC, url
    )`)
  }
  clear(profile: string) {
    this.db.prepare('DELETE FROM readingList WHERE profile=?').run(profile)
    this.watchers.delete(profile)
    this.versions.delete(profile)
  }
  private count(profile: string) {
    return Number(
      this.db.prepare('SELECT count(*) AS n FROM readingList WHERE profile=?').get(profile)!.n,
    )
  }
  import(profile: string, rows: StagedArticle[]) {
    if (!rows.length) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (rows.length > articleLimit || this.count(profile))
        throw Error('Expected an empty reading list.')
      const add = this.db.prepare('INSERT INTO readingList(profile,url,entry,icon) VALUES(?,?,?,?)')
      for (const { icon, ...row } of rows) {
        checkEntry(row)
        add.run(profile, row.url, JSON.stringify(row), bookmarkPNG(icon) ? icon : null)
      }
      this.db.exec('COMMIT')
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
      .prepare('SELECT entry FROM readingList WHERE profile=? AND url=?')
      .get(profile, articleURL(url))
    return row ? JSON.parse(String(row.entry)) : undefined
  }
  query(profile: string, query: Match = {}): SavedArticle[] {
    const possible =
      query.url !== undefined
        ? [this.get(profile, query.url)]
        : this.db
            .prepare('SELECT entry FROM readingList WHERE profile=? ORDER BY url')
            .all(profile)
            .map((row) => JSON.parse(String(row.entry)) as SavedArticle)
    return possible.filter(
      (item): item is SavedArticle =>
        !!item &&
        (query.title === undefined || item.title === query.title) &&
        (query.hasBeenRead === undefined || item.hasBeenRead === query.hasBeenRead),
    )
  }
  private write(profile: string, row: SavedArticle, icon?: string) {
    checkEntry(row)
    this.db
      .prepare(
        'INSERT INTO readingList(profile,url,entry,icon) VALUES(?,?,?,?) ON CONFLICT(profile,url) DO UPDATE SET entry=excluded.entry',
      )
      .run(profile, row.url, JSON.stringify(row), bookmarkPNG(icon) ? icon : null)
  }
  add(profile: string, input: Required<Match>, icon?: string) {
    const url = articleURL(input.url)
    const title = articleTitle(input.title)
    if (typeof input.hasBeenRead !== 'boolean') throw Error('Invalid read status.')
    if (this.get(profile, url)) throw Error('Duplicate URL.')
    if (this.count(profile) >= articleLimit) throw Error('Reading list is full.')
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
    this.write(profile, result, icon)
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
    if (op.markSeen === true)
      this.db
        .prepare(
          `UPDATE readingList SET entry=json_replace(entry,'$.seen',json('true'))
        WHERE profile=? AND json_extract(entry,'$.seen')=0`,
        )
        .run(profile)
    const totals = this.db
      .prepare(
        `SELECT json_extract(entry,'$.hasBeenRead') AS status, count(*) AS n
      FROM readingList WHERE profile=? GROUP BY json_extract(entry,'$.hasBeenRead')`,
      )
      .all(profile)
    const data = this.db
      .prepare(
        `SELECT entry,icon FROM readingList
      WHERE profile=? AND json_extract(entry,'$.hasBeenRead')=?
      ORDER BY json_extract(entry,'$.lastUpdateTime') DESC, url LIMIT ? OFFSET ?`,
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
    this.write(profile, item)
    for (const next of changed) this.notify(profile, 'updated', next)
  }
  remove(profile: string, url: string) {
    const row = this.get(profile, url)
    if (!row) throw Error('URL not found.')
    this.db.prepare('DELETE FROM readingList WHERE profile=? AND url=?').run(profile, row.url)
    this.notify(profile, 'removed', row)
  }
}
