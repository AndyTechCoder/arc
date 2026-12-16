import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { applyPatches, enablePatches, type Patch } from 'immer'
import { createWorkspace, defaults, validateWorkspace } from '../shared/workspace'
import type { Bookmark, Download, HistoryEntry, ID, Workspace } from '../shared/types'
import { webURL } from '../shared/urls'

enablePatches()

export function atomicWrite(filename: string, content: string) {
  const temporary = filename + '.writing'
  writeFileSync(temporary, content, { mode: 0o600, flush: true })
  renameSync(temporary, filename)
}

export class WorkspaceStore {
  data: Workspace
  revision = 0
  recovered = false
  private file?: string
  private timer?: NodeJS.Timeout

  constructor(directory?: string, initial = createWorkspace()) {
    this.data = initial
    if (!directory) return
    mkdirSync(directory, { recursive: true })
    this.file = join(directory, 'Sidebar.json')
    for (const filename of [this.file, this.file + '.bak']) {
      if (!existsSync(filename)) continue
      try {
        const data = validateWorkspace(JSON.parse(readFileSync(filename, 'utf8')))
        data.settings = { ...defaults(), ...data.settings }
        this.data = data
        if (filename === this.file) copyFileSync(filename, this.file + '.bak')
        return
      } catch {
        // Preserve a malformed snapshot for recovery instead of overwriting it.
        this.recovered = true
        copyFileSync(filename, filename + '.' + Date.now() + '.recovery')
      }
    }
  }

  snapshot() {
    return { data: this.data, revision: this.revision }
  }

  // The main process serializes small edits from multiple windows. A stale
  // sender retries against the latest tree instead of overwriting other edits.
  commit(revision: number, patches: Patch[]) {
    if (revision !== this.revision) return this.snapshot()
    const next = applyPatches(this.data, patches)
    this.data = next
    this.revision++
    if (this.file && !this.timer) {
      this.timer = setTimeout(() => this.flush(), 425)
    }
    return null
  }

  flush() {
    if (!this.file) return
    clearTimeout(this.timer)
    this.timer = undefined
    validateWorkspace(this.data)
    atomicWrite(this.file, JSON.stringify(this.data))
  }
}

export class LibraryDB {
  private db: DatabaseSync
  constructor(directory?: string) {
    this.db = new DatabaseSync(directory ? join(directory, 'Library.sqlite') : ':memory:')
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS history(
        profile TEXT NOT NULL, url TEXT NOT NULL, title TEXT, favicon TEXT,
        lastVisit INTEGER NOT NULL, visits INTEGER NOT NULL, PRIMARY KEY(profile,url)
      );
      CREATE INDEX IF NOT EXISTS history_date ON history(profile,lastVisit DESC);
      CREATE TABLE IF NOT EXISTS downloads(id TEXT PRIMARY KEY, profile TEXT, started INTEGER, payload TEXT);
      CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, value TEXT);
    `)
  }

  visit(profile: ID, page: Bookmark, count = true, now = Date.now()) {
    if (!webURL(page.url)) return
    if (count) {
      this.db
        .prepare(
          `INSERT INTO history VALUES(?,?,?,?,?,1)
      ON CONFLICT(profile,url) DO UPDATE SET title=excluded.title, favicon=coalesce(excluded.favicon, favicon),
      visits=visits+1, lastVisit=excluded.lastVisit`,
        )
        .run(profile, page.url, page.title, page.favicon ?? null, now)
    } else {
      this.db
        .prepare('UPDATE history SET title=?, favicon=coalesce(?,favicon) WHERE profile=? AND url=?')
        .run(page.title, page.favicon ?? null, profile, page.url)
    }
  }

  history(profile: ID, query = '', limit = 100, offset = 0, ranked = false): HistoryEntry[] {
    const words = query.trim().split(/\s+/).slice(0, 8)
    const where = words.map(() => "instr(lower(title || ' ' || url), lower(?)) > 0").join(' AND ')
    const order = ranked ? 'visits * 0.2 + lastVisit / 86400000.0' : 'lastVisit'
    const rows = this.db
      .prepare(
        `SELECT url, title, favicon, lastVisit, visits FROM history
      WHERE profile=? AND ${where} ORDER BY ${order} DESC LIMIT ? OFFSET ?`,
      )
      .all(profile, ...words, Math.min(500, limit), offset)
    return rows as unknown as HistoryEntry[]
  }

  removeHistory(profile: ID, url?: string, since = 0) {
    if (url) this.db.prepare('DELETE FROM history WHERE profile=? AND url=?').run(profile, url)
    else this.db.prepare('DELETE FROM history WHERE profile=? AND lastVisit>=?').run(profile, since)
  }

  clearProfile(id: ID) {
    this.db.prepare('DELETE FROM downloads WHERE profile=?').run(id)
    this.put('extensions-' + id, [])
    this.put('directory-' + id, '')
  }
  saveDownload(item: Download) {
    this.db
      .prepare('INSERT OR REPLACE INTO downloads VALUES(?,?,?,?)')
      .run(item.id, item.profileId, item.started, JSON.stringify(item))
  }

  downloads(profileId?: ID): Download[] {
    const rows = this.db
      .prepare(
        'SELECT payload FROM downloads WHERE (? IS NULL OR profile=?) ORDER BY started DESC LIMIT 500',
      )
      .all(profileId ?? null, profileId ?? null)
    return rows.map((row) => JSON.parse(row.payload as string))
  }

  forgetDownload(id: ID) {
    this.db.prepare('DELETE FROM downloads WHERE id=?').run(id)
  }

  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM prefs WHERE key=?').get(key)
    return row ? JSON.parse(row.value as string) : fallback
  }

  put(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(key, JSON.stringify(value))
  }

  close() {
    this.db.close()
  }
}
