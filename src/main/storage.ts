import { existsSync, mkdirSync, readFileSync, copyFileSync, statSync } from 'node:fs'
import { localDay } from '../shared/membership'
import { atomicWrite } from './atomic'
import { SidebarBackups } from './backups'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { commandsById } from '../shared/commands'
import { DatabaseSync } from 'node:sqlite'
import { applyPatches, enablePatches, type Patch } from 'immer'
import { createWorkspace, defaults, validateWorkspace } from '../shared/workspace'
import type { Bookmark, Download, HistoryEntry, ID, Workspace } from '../shared/types'
import { webURL } from '../shared/urls'
import { upgradeSearches } from '../shared/search'
import { navigationSnapshot, type SavedNavigation } from './navigation'

enablePatches()

export { atomicWrite } from './atomic'

export class WorkspaceStore {
  data: Workspace
  revision = 0
  recovered = false
  readonly backups?: SidebarBackups
  private file?: string
  private removedProfiles = new Set<ID>()
  private timer?: NodeJS.Timeout
  private dirty = false
  private backedUp = false
  private warned = false
  onWriteError?: (error: unknown) => void

  constructor(directory?: string, initial = createWorkspace()) {
    this.data = initial
    if (!directory) return
    mkdirSync(directory, { recursive: true })
    this.file = join(directory, 'Sidebar.json')
    this.backups = new SidebarBackups(directory)
    for (const filename of [this.file, this.file + '.bak']) {
      if (!existsSync(filename)) continue
      try {
        const data = validateWorkspace(JSON.parse(readFileSync(filename, 'utf8')))
        data.settings = { ...defaults(), ...data.settings }
        for (const profile of data.profiles) upgradeSearches(profile)
        this.data = data
        this.dirty = filename !== this.file
        this.backedUp = filename !== this.file
        if (filename === this.file) {
          try {
            this.backup()
            this.backups.save(data, 'automatic')
          } catch (error) {
            // Failure to write a backup does not make a readable profile corrupt.
            console.warn('Unable to back up the sidebar', error)
          }
        }
        return
      } catch {
        // Preserve a malformed snapshot for recovery instead of overwriting it.
        this.recovered = true
        copyFileSync(filename, filename + '.' + Date.now() + '.recovery')
      }
    }
  }

  private backup() {
    if (!this.file) return
    atomicWrite(this.file + '.bak', readFileSync(this.file))
    this.backedUp = true
  }

  snapshot() {
    return { data: this.data, revision: this.revision }
  }

  // The main process serializes small edits from multiple windows. A stale
  // sender retries against the latest tree instead of overwriting other edits.
  commit(revision: number, patches: Patch[]) {
    if (revision !== this.revision) return this.snapshot()
    try {
      const next = applyPatches(this.data, patches)
      // Reject a malformed transaction before broadcasting to other windows or
      // replacing the durable tree. Text edits and drawing points cannot affect
      // the sidebar's references, and can arrive many times per animation frame.
      if (
        patches.some(
          (p) =>
            p.path.length < 2 || !['docs', 'settings', 'boosts', 'media'].includes(String(p.path[0])),
        )
      )
        validateWorkspace(next)
      if (this.backups && next.profiles !== this.data.profiles) {
        for (const { id } of this.data.profiles)
          if (!next.profiles.some((profile) => profile.id === id)) this.removedProfiles.add(id)
      }
      this.data = next
    } catch (error) {
      return {
        ...this.snapshot(),
        rejected: error instanceof Error ? error.message : 'Invalid sidebar operation',
      }
    }
    this.revision++
    this.dirty = true
    if (this.file && !this.timer) {
      this.timer = setTimeout(() => this.flush(), 425)
    }
    return null
  }

  restore(id: string, revision: number) {
    if (!this.file || !this.backups) throw Error('Use a regular window to restore your sidebar.')
    if (revision !== this.revision) throw Error('The sidebar changed. Review it before restoring.')
    const replacement = this.backups.resolve(id, this.data)
    // Always be able to get back to the exact pre-restore sidebar. A
    // failure at any step leaves the in-memory workspace untouched.
    if (!this.flush()) throw Error('The browser could not save your current sidebar.')
    this.backups.save(this.data, 'restore')
    atomicWrite(this.file + '.bak', JSON.stringify(this.data))
    atomicWrite(this.file, JSON.stringify(replacement))
    this.data = replacement
    this.revision++
    this.dirty = false
    this.backedUp = true
    return this.snapshot()
  }

  flush() {
    if (!this.file) return true
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.dirty && existsSync(this.file)) return true
    try {
      validateWorkspace(this.data)
      atomicWrite(this.file, JSON.stringify(this.data))
      if (!this.backedUp || this.removedProfiles.size) this.backup()
      if (this.removedProfiles.size) {
        this.backups?.removeProfiles(this.removedProfiles)
        this.removedProfiles.clear()
      }
      try {
        this.backups?.save(this.data, 'automatic')
      } catch (error) {
        // A problem with a secondary copy should never block a normal save.
        console.warn('Could not save a dated sidebar backup', error)
      }
      this.dirty = false
      this.warned = false
      return true
    } catch (error) {
      // A failed write leaves the prior file in place. Keep the dirty snapshot
      // in memory for the next retry instead of crashing every open window.
      this.dirty = true
      if (!this.warned) {
        this.warned = true
        this.onWriteError?.(error)
      }
      this.timer = setTimeout(() => this.flush(), 5000)
      this.timer.unref()
      return false
    }
  }
}

function queryHash(query: string) {
  return createHash('sha256').update(query.toLowerCase().trim()).digest('hex')
}

export class LibraryDB {
  private db: DatabaseSync
  readonly firstDay?: string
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
      CREATE TABLE IF NOT EXISTS picks(
        profile TEXT NOT NULL, queryHash TEXT NOT NULL, choice TEXT NOT NULL, touched INTEGER NOT NULL,
        PRIMARY KEY(profile,queryHash)
      );
      CREATE INDEX IF NOT EXISTS picks_date ON picks(profile,touched DESC);
      CREATE TABLE IF NOT EXISTS actionUsage(
        profile TEXT NOT NULL, id TEXT NOT NULL, uses INTEGER NOT NULL, touched INTEGER NOT NULL,
        PRIMARY KEY(profile,id)
      );
      CREATE TABLE IF NOT EXISTS navigation(
        profile TEXT NOT NULL, page TEXT NOT NULL, touched INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(profile,page)
      );
    `)
    if (directory) {
      // Older installations already have a library file. Keep the first-use
      // date separate from the sidebar so restoring a backup won't change it.
      this.firstDay = this.get<string | undefined>('firstDay', undefined)
      if (!this.firstDay) {
        const birth = statSync(join(directory, 'Library.sqlite')).birthtimeMs
        this.firstDay = localDay(birth > 0 && birth <= Date.now() ? new Date(birth) : new Date())
        this.put('firstDay', this.firstDay)
      }
    }
  }

  // Learn from a selection, never from a keystroke alone. An exact query
  // lookup only influences a row that independently matches this search.
  recordPick(profile: ID, query: string, choice: string, now = Date.now()) {
    const action =
      choice.startsWith('action:') && commandsById.has(choice.slice(7))
        ? choice.slice(7)
        : /^extension:[a-p]{32}$/.test(choice)
          ? choice
          : undefined
    if (action) {
      this.db
        .prepare(
          `INSERT INTO actionUsage VALUES(?,?,1,?)
        ON CONFLICT(profile,id) DO UPDATE SET uses=uses+1,touched=excluded.touched`,
        )
        .run(profile, action, now)
    }
    if (!query.trim() || query.length > 128 || !choice || choice.length > 2048) return
    this.db
      .prepare('INSERT OR REPLACE INTO picks VALUES(?,?,?,?)')
      .run(profile, queryHash(query), choice, now)
    this.db
      .prepare(
        `DELETE FROM picks WHERE rowid IN
       (SELECT rowid FROM picks WHERE profile=? ORDER BY touched DESC LIMIT -1 OFFSET 2048)`,
      )
      .run(profile)
  }
  commandMemory(profile: ID, query: string) {
    const match =
      query.trim() && query.length <= 128
        ? this.db
            .prepare('SELECT choice FROM picks WHERE profile=? AND queryHash=?')
            .get(profile, queryHash(query))
        : undefined
    const usage = this.db.prepare('SELECT id,uses FROM actionUsage WHERE profile=?').all(profile)
    return {
      choice: match ? String(match.choice) : undefined,
      usage: Object.fromEntries(usage.map((r) => [String(r.id), Number(r.uses)])),
    }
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

  // History buttons should never contact a site for an icon. Reuse only
  // the cached icon for the exact URL in the guest's own Profile.
  historyIcons(profile: ID, urls: string[]) {
    const result = new Map<string, string>()
    const lookup = this.db.prepare('SELECT favicon FROM history WHERE profile=? AND url=?')
    for (const url of new Set(urls)) {
      const value = lookup.get(profile, url)?.favicon
      if (typeof value === 'string' && value.startsWith('data:image/') && value.length <= 131072)
        result.set(url, value)
    }
    return result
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

  saveNavigation(profile: ID, page: ID, url: string, stack: SavedNavigation, now = Date.now()) {
    const snapshot = navigationSnapshot(stack, url)
    if (!snapshot)
      this.db.prepare('DELETE FROM navigation WHERE profile=? AND page=?').run(profile, page)
    else
      this.db
        .prepare('INSERT OR REPLACE INTO navigation VALUES (?,?,?,?)')
        .run(profile, page, now, JSON.stringify(snapshot))
  }

  navigation(profile: ID, page: ID, url: string): SavedNavigation | undefined {
    const row = this.db
      .prepare('SELECT payload FROM navigation WHERE profile=? AND page=?')
      .get(profile, page)
    if (!row) return
    try {
      return navigationSnapshot(JSON.parse(String(row.payload)), url)
    } catch {
      return
    }
  }

  copyNavigation(profile: ID, from: ID, to: ID) {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO navigation SELECT profile,?,touched,payload FROM navigation WHERE profile=? AND page=?',
      )
      .run(to, profile, from)
  }

  // Removed items are undoable for this session. Trim their records when
  // the browser next starts and only durable tabs and archives can return.
  pruneNavigation(workspace: Workspace) {
    const live = new Set<string>()
    for (const item of Object.values(workspace.items))
      if (item.kind === 'tab') for (const page of item.pages) live.add(page.id)
    for (const entry of workspace.archive) for (const page of entry.tab.pages) live.add(page.id)
    this.db
      .prepare('DELETE FROM navigation WHERE page NOT IN (SELECT value FROM json_each(?))')
      .run(JSON.stringify([...live]))
  }

  removeHistory(profile: ID, url?: string, since = 0) {
    if (url) {
      this.db.prepare('DELETE FROM history WHERE profile=? AND url=?').run(profile, url)
      this.db.prepare('DELETE FROM picks WHERE profile=? AND choice=?').run(profile, url)
      this.db
        .prepare(
          "DELETE FROM navigation WHERE profile=? AND EXISTS (SELECT 1 FROM json_each(payload,'$.entries') WHERE value->>'url'=?)",
        )
        .run(profile, url)
    } else {
      this.db.prepare('DELETE FROM history WHERE profile=? AND lastVisit>=?').run(profile, since)
      this.db.prepare('DELETE FROM picks WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM actionUsage WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM navigation WHERE profile=? AND touched>=?').run(profile, since)
    }
  }

  clearProfile(id: ID) {
    this.removeHistory(id)
    this.db.prepare('DELETE FROM downloads WHERE profile=?').run(id)
    this.put('extensions-' + id, [])
    this.put('disabled-extensions-' + id, [])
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
