import type { DatabaseSync } from 'node:sqlite'
import {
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
  private watchers = new Map<string, Set<ChangeListener>>()
  private versions = new Map<string, number>()
  constructor(private readonly db: DatabaseSync) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS readingList(profile TEXT NOT NULL, url TEXT NOT NULL, entry TEXT NOT NULL, icon TEXT, PRIMARY KEY(profile,url)) WITHOUT ROWID',
    )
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
        if (
          icon !== undefined &&
          (typeof icon !== 'string' ||
            icon.length > 43716 ||
            !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(icon))
        )
          throw Error('Invalid reading list icon.')
        add.run(profile, row.url, JSON.stringify(row), icon ?? null)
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
  private write(profile: string, row: SavedArticle) {
    checkEntry(row)
    this.db
      .prepare(
        'INSERT INTO readingList(profile,url,entry) VALUES(?,?,?) ON CONFLICT(profile,url) DO UPDATE SET entry=excluded.entry',
      )
      .run(profile, row.url, JSON.stringify(row))
  }
  add(profile: string, input: Required<Match>) {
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
    this.write(profile, result)
    this.notify(profile, 'added', entry)
    if (input.hasBeenRead) this.notify(profile, 'updated', result)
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
