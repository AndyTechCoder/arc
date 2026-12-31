import { existsSync, mkdirSync, readFileSync, copyFileSync, statSync } from 'node:fs'
import { SearchOffers } from './searchOffers'
import { withTabTimes } from '../shared/tabTimes'
import { localFile } from '../shared/localFile'
import { imageFormats } from '../shared/libraryMedia'
import {
  downloadMatches,
  imageDownload,
  type DownloadPage,
  type DownloadQuery,
} from '../shared/downloads'
import { deviceCandidates, hostOf, searchOrigin, webURL } from '../shared/urls'
import { webSearch } from '../shared/webUI'
import type { ChosenFile } from './fileReader'
import type { SavedResources } from './archiveResources'
import { maxDefaults } from '../shared/max'
import { localDay } from '../shared/membership'
import type { VisitKind, VisitAttribution, VisitReferral } from '../shared/historyImport'
import { VisitLog } from './visits'
import { forgetSaveDirectory } from './saveDirectory'
import { BookmarkStore } from './bookmarks'
import { ReadingLists } from './readingList'
import {
  historySearch,
  visitedDevice,
  manyDeviceFailures,
  type DeviceRequest,
  searchPages,
  prepareSearch,
  type SearchQuery,
} from './historySearch'
import { historyAnswer, type HistoryRequest } from './extensionHistoryQuery'
import { HistoryReader } from './historyReader'
import { hasSiteVisits, topSites, type TopSitesAnswer } from './topSites'
import { HistoryCheckpoint } from './historyCheckpoint'
import { atomicWrite, atomicWriteInParts } from './atomic'
import { forgetSwitch } from './arcSwitch/receipts'
import { SidebarChunks } from './sidebarChunks'
import { SidebarValidation } from './sidebarValidation'
import { SidebarBackups } from './backups'
import { repairSpaceThemes } from '../shared/recovery'
import { join } from 'node:path'
import { commandLimit, queryHash, type ActionUsage, type CommandChoice } from './commandChoices'
import { actionHistory, prepareActions, recordAction, stageActions } from './actionHistory'
import { DatabaseSync } from 'node:sqlite'
import { enablePatches, type Patch } from 'immer'
import { applyWorkspacePatches } from '../shared/archivePatches'
import { archiveSize, createWorkspace, defaults, validateWorkspace } from '../shared/workspace'
import type { Bookmark, Download, HistoryEntry, ID, Workspace } from '../shared/types'
import { upgradeSearches } from '../shared/search'
import { navigationSnapshot, type SavedNavigation, type ImportedNavigation } from './navigation'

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
  private chunks = new SidebarChunks()
  private validation = new SidebarValidation()
  private saving?: AbortController
  private backedUp = false
  private warned = false
  onWriteError?: (error: unknown) => void
  onSidebarChange?: () => void
  onSiteBlockChange?: () => void
  private profileObservers = new Map<ID, Set<(profile: Workspace['profiles'][number]) => void>>()

  watchProfile(id: ID, callback: (profile: Workspace['profiles'][number]) => void) {
    const observers = this.profileObservers.get(id) ?? new Set()
    this.profileObservers.set(id, observers)
    observers.add(callback)
    return () => observers.delete(callback)
  }

  private archiveObservers = new Set<() => void>()

  watchArchive(callback: () => void) {
    this.archiveObservers.add(callback)
    return () => this.archiveObservers.delete(callback)
  }

  private notifyChanges(before: Workspace) {
    if (before.archive !== this.data.archive && this.archiveObservers.size) {
      queueMicrotask(() => {
        for (const callback of this.archiveObservers) {
          try {
            callback()
          } catch (error) {
            console.warn('Archive observer failed.', error)
          }
        }
      })
    }
    const previous = before.profiles
    const next = this.data.profiles
    if (previous === next) return
    if (
      this.onSiteBlockChange &&
      (previous.length !== next.length ||
        next.some((p, i) => previous[i]?.timedSiteBlocks !== p.timedSiteBlocks))
    )
      queueMicrotask(() => this.onSiteBlockChange?.())
    if (!this.profileObservers.size) return
    for (const profile of next) {
      const observers = this.profileObservers.get(profile.id)
      if (!observers?.size || previous.includes(profile)) continue
      // Only committed snapshots reach observers. A worker cannot delay
      // validation, affect the accepted revision or abort publication.
      queueMicrotask(() => {
        for (const callback of observers) {
          try {
            callback(profile)
          } catch (error) {
            console.warn('Profile observer failed.', error)
          }
        }
      })
    }
  }

  constructor(directory?: string, initial = createWorkspace()) {
    this.data = initial
    if (!directory) return
    mkdirSync(directory, { recursive: true })
    this.file = join(directory, 'Sidebar.json')
    this.backups = new SidebarBackups(directory)
    for (const filename of [this.file, this.file + '.bak']) {
      if (!existsSync(filename)) continue
      try {
        const data: Workspace = JSON.parse(readFileSync(filename, 'utf8'))
        const repaired = repairSpaceThemes(data.spaces)
        validateWorkspace(data)
        // The first builds used one switch for both EasyList and EasyPrivacy.
        data.settings = {
          ...defaults(),
          ...data.settings,
          blockTrackers: data.settings.blockTrackers ?? data.settings.blockAds ?? true,
          ...maxDefaults(data.settings),
        }
        for (const profile of data.profiles) upgradeSearches(profile)
        this.data = data
        this.dirty = repaired || filename !== this.file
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
    const before = this.data
    try {
      const next = applyWorkspacePatches(this.data, patches)
      this.validation.check(next, this.data, patches)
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
    this.notifyChanges(before)
    if (
      this.onSidebarChange &&
      patches.some((p) => !p.path.length || ['items', 'spaces'].includes(String(p.path[0])))
    )
      this.onSidebarChange()
    this.dirty = true
    this.schedule()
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
    atomicWrite(this.file + '.bak', JSON.stringify(withTabTimes(this.data)))
    atomicWrite(this.file, JSON.stringify(replacement))
    const before = this.data
    this.data = replacement
    this.revision++
    this.notifyChanges(before)
    this.onSidebarChange?.()
    this.dirty = false
    this.backedUp = true
    return this.snapshot()
  }

  // Publish a fully staged Arc import with one rename. There is no await
  // between reading this revision, backing it up and making the result
  // visible. The import journal can resolve a crash on either side.
  publishSwitch(next: Workspace, revision: number) {
    if (!this.file || !this.backups || revision !== this.revision)
      throw Error('The active sidebar changed.')
    validateWorkspace(next)
    if (!this.flush()) throw Error('Could not save your current sidebar.')
    this.backup()
    const encoded = JSON.stringify(withTabTimes(next))
    atomicWrite(this.file, encoded)
    const before = this.data
    this.data = next
    this.revision++
    this.notifyChanges(before)
    this.dirty = false
    this.backedUp = true
  }

  private schedule() {
    if (this.file && !this.timer && !this.saving) this.timer = setTimeout(this.scheduledFlush, 425)
  }

  private scheduledFlush = () => {
    this.timer = undefined
    if (this.file && (archiveSize(this.data) >= 512 || Object.keys(this.data.items).length >= 512))
      void this.saveInParts(this.file)
    else this.flush()
  }

  private async saveInParts(file: string) {
    const controller = (this.saving = new AbortController())
    const snapshot = this.data
    try {
      this.validation.check(snapshot)
      await atomicWriteInParts(file, this.chunks.encode(snapshot), controller.signal)
      // A newer edit can arrive between chunks. Only a save of the current
      // revision may clear dirty state or purge removed Profiles' backups.
      if (!controller.signal.aborted && snapshot === this.data) this.saved()
    } catch (error) {
      if (!controller.signal.aborted) this.failed(error)
    } finally {
      if (this.saving === controller) {
        this.saving = undefined
        if (this.dirty) this.schedule()
      }
    }
  }

  flush() {
    if (!this.file) return true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    // Quit, Sync and Restore require the latest tree to be durable before
    // returning. A suspended writer must never replace this final revision.
    this.saving?.abort()
    this.saving = undefined
    this.chunks.clear()
    if (!this.dirty && existsSync(this.file)) return true
    try {
      this.validation.check(this.data)
      atomicWrite(this.file, JSON.stringify(withTabTimes(this.data)))
      this.saved()
      return true
    } catch (error) {
      this.failed(error)
      return false
    }
  }

  private saved() {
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
  }

  private failed(error: unknown) {
    // Keep the dirty snapshot for retry after a transient write failure.
    this.dirty = true
    if (!this.warned) {
      this.warned = true
      this.onWriteError?.(error)
    }
    this.timer = setTimeout(this.scheduledFlush, 5000)
    this.timer.unref()
  }
}

const finished =
  "json_valid(payload) AND json_extract(payload,'$.state') IN ('completed','cancelled','interrupted')"
// Restrict preview lookups to candidate suffixes from the built-in
// decoder list. Relinking, renaming or forgetting a file updates this
// index with the same SQLite write. Opening still checks the actual file.
const picturePath = [...imageFormats.keys()]
  .map((extension) => `lower(json_extract(payload,'$.path')) GLOB '*.${extension}'`)
  .join(' OR ')
const previewable = `json_valid(payload) AND json_extract(payload,'$.state')='completed'
  AND NOT coalesce(json_extract(payload,'$.imported'),0) AND (${picturePath})`

// A final write to disk can outlive the last Chromium progress event.
const clearable = `profile=? AND started>=? AND ${finished}
  AND id NOT IN (SELECT value FROM json_each(?))`

export class LibraryDB {
  private db: DatabaseSync
  private reader?: HistoryReader
  private topReader?: HistoryReader
  private topIdle?: NodeJS.Timeout
  private topRead?: { profile: ID; rev: number; until: number; sites: Promise<TopSitesAnswer> }
  private checkpoint?: HistoryCheckpoint
  private readonly transfers = new Map<ID, (before?: Download, after?: Download) => void>()
  private file?: string
  readonly firstDay?: string
  readonly offers: SearchOffers
  readonly visits: VisitLog
  readonly bookmarks: BookmarkStore
  readonly readingList: ReadingLists
  constructor(directory?: string) {
    this.file = directory ? join(directory, 'Library.sqlite') : undefined
    this.db = new DatabaseSync(this.file ?? ':memory:')
    this.db.exec(`
      PRAGMA busy_timeout=60;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS history(
        profile TEXT NOT NULL, url TEXT NOT NULL, title TEXT, favicon TEXT,
        lastVisit INTEGER NOT NULL, visits INTEGER NOT NULL, PRIMARY KEY(profile,url)
      );
      CREATE INDEX IF NOT EXISTS history_date ON history(profile,lastVisit DESC);
      CREATE TABLE IF NOT EXISTS downloads(id TEXT PRIMARY KEY, profile TEXT, started INTEGER, payload TEXT);
      CREATE INDEX IF NOT EXISTS ordered_downloads ON downloads(started DESC,id DESC);
      CREATE INDEX IF NOT EXISTS finished_downloads ON downloads(profile,started) WHERE ${finished};
      CREATE INDEX IF NOT EXISTS image_downloads ON downloads(profile,started DESC,id DESC) WHERE ${previewable};
      CREATE TABLE IF NOT EXISTS downloadNumbers(number INTEGER PRIMARY KEY AUTOINCREMENT, download TEXT UNIQUE NOT NULL);
      CREATE TABLE IF NOT EXISTS savedPages(download TEXT PRIMARY KEY, profile TEXT, document TEXT, payload TEXT);
      CREATE INDEX IF NOT EXISTS saved_documents ON savedPages(profile,document);
      CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS littleProfiles(
        siteHash TEXT PRIMARY KEY, profile TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS picks(
        profile TEXT NOT NULL, queryHash TEXT NOT NULL, choice TEXT NOT NULL, touched INTEGER NOT NULL,
        PRIMARY KEY(profile,queryHash)
      );
      CREATE INDEX IF NOT EXISTS picks_date ON picks(profile,touched DESC);
      CREATE TABLE IF NOT EXISTS actionUsage(
        profile TEXT NOT NULL, id TEXT NOT NULL, uses INTEGER NOT NULL, touched INTEGER NOT NULL,
        PRIMARY KEY(profile,id)
      );
      CREATE TABLE IF NOT EXISTS documents(
        id TEXT NOT NULL PRIMARY KEY, profile TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS navigation(
        profile TEXT NOT NULL, page TEXT NOT NULL, touched INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY(profile,page)
      );
    `)
    // A transfer belongs to a live Chromium DownloadItem. Never restore
    // nonfunctional pause buttons or a spinning badge after a restart.
    this.db.exec(`UPDATE downloads SET payload = json_remove(
        json_set(payload, '$.state', 'interrupted'), '$.bytesPerSecond', '$.openWhenDone')
      WHERE json_valid(payload) AND json_extract(payload, '$.state') IN ('progressing', 'paused', 'blocked')`)
    prepareSearch(this.db)
    prepareActions(this.db)
    this.offers = new SearchOffers(this.db)
    this.visits = new VisitLog(this.db)
    this.bookmarks = new BookmarkStore(this.db)
    this.readingList = new ReadingLists(this.db)
    const largeShelf =
      this.file &&
      this.db.prepare('SELECT profile FROM bookmarks WHERE url IS NOT NULL LIMIT 1 OFFSET 512').get()
        ?.profile
    if (
      this.file &&
      (largeShelf || this.db.prepare('SELECT 1 FROM history LIMIT 1 OFFSET 4096').get())
    ) {
      this.reader = new HistoryReader(this.file, (q) => searchPages(this.db, q))
      this.reader.start()
      if (typeof largeShelf === 'string') this.reader.bookmarks({ profile: largeShelf, warm: true })
    }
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
    // Editable local search addresses belong only to a window's Back list.
    // Even a hashed input would otherwise retain its plain-text destination.
    if ([query, choice].some((value) => webSearch(value.trim().replace(/^chrome:/i, 'arc:')))) return
    recordAction(this.db, profile, choice, now)
    if (!query.trim() || query.length > 128 || !choice || choice.length > 2048) return
    this.db
      .prepare('INSERT OR REPLACE INTO picks VALUES(?,?,?,?)')
      .run(profile, queryHash(query), choice, now)
    this.db
      .prepare(
        `DELETE FROM picks WHERE rowid IN
       (SELECT rowid FROM picks WHERE profile=? ORDER BY touched DESC LIMIT -1 OFFSET ?)`,
      )
      .run(profile, commandLimit)
  }

  // Keep local picks ahead of imported ones even when an Arc clock is
  // newer. Duplicate mappings and repeats must not evict a local entry.
  importChoices(groups: Map<ID, CommandChoice[]>, actions?: ReadonlyMap<ID, ActionUsage[]>) {
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM picks WHERE profile=?')
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO picks(profile,queryHash,choice,touched) VALUES(?,?,?,?)',
    )
    let added = 0
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (actions?.size) stageActions(this.db, actions)
      for (const [profile, choices] of groups) {
        let left = commandLimit - Number(count.get(profile)?.n)
        for (const pick of choices.toSorted((a, b) => b.touched - a.touched)) {
          if (left <= 0) break
          if (insert.run(profile, pick.hash, pick.url, pick.touched).changes) {
            added++
            left--
          }
        }
      }
      this.db.exec('COMMIT')
      return added
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async commandDevice(profile: ID, query: string) {
    const candidates = deviceCandidates(query.trim())
    if (!candidates.length) return undefined
    // Send only origins to the reader. A past visit can select the
    // scheme, but the path and query come from the Command Bar.
    const args: DeviceRequest = {
      op: 'device',
      profile,
      origins: candidates.map((address) => address.origin),
    }
    let found: string | undefined
    if (this.file && manyDeviceFailures(this.db, args)) {
      this.reader ??= new HistoryReader(this.file, (q) => searchPages(this.db, q))
      found = await this.reader.extension(args)
    } else found = visitedDevice(this.db, args)
    return candidates.find((address) => address.origin === found)?.href
  }

  commandMemory(profile: ID, query: string, now = Date.now()) {
    const match =
      query.trim() && query.length <= 128
        ? this.db
            .prepare('SELECT choice FROM picks WHERE profile=? AND queryHash=?')
            .get(profile, queryHash(query))
        : undefined
    return {
      choice: match ? String(match.choice) : undefined,
      ...actionHistory(this.db, profile, now),
    }
  }

  visit(
    profile: ID,
    page: Bookmark,
    count = true,
    now = Date.now(),
    transition?: VisitKind,
    failed = false,
    attribution?: VisitAttribution,
    referral?: VisitReferral,
  ) {
    // A final title or location can arrive after will-quit closed SQLite.
    if (this.db.isOpen)
      this.visits.record(profile, page, count, now, transition, failed, attribution, referral)
  }

  // A custom engine need not have been used for a search yet. Sample a
  // bounded range of the URL index, keeping the scheme and port. Never
  // match a sibling host, a URL in another Profile, or a remote icon.
  siteSearchIcon(profile: ID, template: string) {
    const origin = searchOrigin(template)
    return origin ? this.originIcon(profile, origin) : undefined
  }

  originIcon(profile: ID, origin: string) {
    if (webURL(origin)?.origin !== origin) return
    const icon = this.db
      .prepare(
        `
      SELECT favicon FROM (
        SELECT url, lastVisit, favicon FROM history
        WHERE profile=? AND url>=? AND url<? ORDER BY url LIMIT 64
      )
      WHERE length(favicon) <= 131072 AND favicon GLOB 'data:image/png;base64,*'
      ORDER BY url=? DESC, lastVisit DESC LIMIT 1
    `,
      )
      .get(profile, origin + '/', origin + '0', origin + '/')?.favicon
    return typeof icon === 'string' ? icon : undefined
  }

  // Look up a single address, without opening a bookmark model (which
  // would create roots on first use). A recent visit takes precedence.
  private iconLookup?: import('node:sqlite').StatementSync
  cachedPageIcon(profile: ID, url: string) {
    this.iconLookup ??= this.db.prepare(`
      SELECT favicon FROM history WHERE profile=? AND url=?
        AND length(favicon)<=131072 AND favicon GLOB 'data:image/png;base64,*'
      UNION ALL
      SELECT image FROM bookmarkImages WHERE profile=? AND url=?
        AND length(image)<=131072 AND image GLOB 'data:image/png;base64,*'
      LIMIT 1
    `)
    const value = this.iconLookup.get(profile, url, profile, url)?.favicon
    return typeof value === 'string' ? value : undefined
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

  // Local candidates for All sites. Read only the leading part of each
  // address in recency order. No titles, favicons, paths or query strings
  // are sent to Settings.
  siteActivity(profile: ID) {
    const activity = new Map<string, number>()
    const rows = this.db
      .prepare(
        `
      SELECT substr(url, 1, 512) AS address, visits
      FROM history WHERE profile=? ORDER BY lastVisit DESC LIMIT 2048
    `,
      )
      .iterate(profile)
    for (const { address, visits } of rows) {
      if (typeof address !== 'string' || (address.length >= 512 && address.indexOf('/', 8) < 0)) continue
      const origin = webURL(address)?.origin
      if (origin && typeof visits === 'number' && visits > 0)
        activity.set(origin, (activity.get(origin) ?? 0) + visits)
    }
    return activity
  }

  history(profile: ID, query = '', limit = 100, offset = 0, ranked = false): HistoryEntry[] {
    return historySearch(this.db, { profileId: profile, query, limit, offset, ranked })
  }

  bookmarkUsed(profile: ID, id: string) {
    this.reader?.bookmarks({ profile, used: id })
  }

  commandPages(windowId: number, profileId: ID, query: string, searchTemplate?: string) {
    return this.pages(windowId, {
      profileId,
      query,
      limit: 30,
      ranked: true,
      withBookmarks: true,
      searchTemplate,
    })
  }

  search(windowId: number, args: SearchQuery) {
    const pages = this.pages(windowId, args)
    return pages instanceof Promise ? pages.then((r) => r.history) : pages.history
  }

  private pages(windowId: number, args: SearchQuery) {
    if (!this.file || (!args.recent && !args.keywordOrigin && (!args.ranked || !args.query?.trim())))
      return searchPages(this.db, args)
    // Small profiles can return in less time than a thread round trip.
    if (!this.reader) {
      const large = this.db
        .prepare('SELECT 1 FROM history WHERE profile=? LIMIT 1 OFFSET 4096')
        .get(args.profileId)
      const manyBookmarks =
        args.withBookmarks &&
        this.db
          .prepare('SELECT 1 FROM bookmarks WHERE profile=? AND url IS NOT NULL LIMIT 1 OFFSET 512')
          .get(args.profileId)
      if (!large && !manyBookmarks) return searchPages(this.db, args)
      this.reader = new HistoryReader(this.file, (q) => searchPages(this.db, q))
    }
    return this.reader.query(windowId, args)
  }

  queryHistory(args: HistoryRequest) {
    if (!this.file) return historyAnswer(this.db, args)
    this.reader ??= new HistoryReader(this.file, (q) => searchPages(this.db, q))
    return this.reader.extension(args)
  }

  async commandSites(profile: ID) {
    if (!hasSiteVisits(this.db, profile)) return []
    return (await this.queryTopSites(profile)).map(({ url }) => url)
  }

  // Scoring a full quarter of visits must never delay a Command Bar
  // keystroke. Start an independent read-only connection only on demand.
  queryTopSites(profile: ID) {
    if (!this.file) return topSites(this.db, profile)
    const rev = Number(this.db.prepare('SELECT total_changes() AS n').get()?.n)
    const cached = this.topRead
    if (cached?.profile === profile && cached.rev === rev && cached.until > Date.now())
      return cached.sites
    this.topReader ??= new HistoryReader(this.file, (q) => searchPages(this.db, q))
    const sites = this.topReader.extension({ op: 'topSites', profile })
    const until = Math.min(Date.now() + 30000, new Date().setHours(24, 0, 0, 0))
    clearTimeout(this.topIdle)
    this.topRead = { profile, rev, until, sites }
    void sites.then(
      () => {
        if (this.topRead?.sites === sites)
          this.topIdle = setTimeout(() => this.closeTopSites(), 30000).unref()
      },
      () => {
        if (this.topRead?.sites === sites) this.closeTopSites()
      },
    )
    return sites
  }
  private closeTopSites() {
    clearTimeout(this.topIdle)
    this.topReader?.close()
    this.topReader = undefined
    this.topRead = undefined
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

  rememberDocument(profile: ID, file: ChosenFile) {
    this.db.prepare('INSERT INTO documents VALUES(?,?,?)').run(file.id, profile, JSON.stringify(file))
  }

  rememberDocuments(profile: ID, files: ChosenFile[]) {
    if (!files.length) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const file of files) this.rememberDocument(profile, file)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // A rejected sidebar edit must not leave the new local file grants behind.
  forgetDocuments(profile: ID, files: ChosenFile[]) {
    this.db
      .prepare('DELETE FROM documents WHERE profile=? AND id IN (SELECT value FROM json_each(?))')
      .run(profile, JSON.stringify(files.map((file) => file.id)))
  }

  document(profile: ID, id: ID): ChosenFile | undefined {
    const row = this.db
      .prepare('SELECT payload FROM documents WHERE id=? AND profile=?')
      .get(id, profile)
    return row ? JSON.parse(row.payload as string) : undefined
  }

  // Removed items are undoable for this session. Trim their records when
  // the browser next starts and only durable tabs and archives can return.
  pruneNavigation(workspace: Workspace) {
    const live = new Set<string>()
    const files = new Set<string>()
    const add = (page: import('../shared/types').Page) => {
      live.add(page.id)
      for (const address of [page.url, page.home?.url]) {
        const file = address && localFile(address)
        if (file) files.add(file.id)
      }
    }
    for (const item of Object.values(workspace.items)) if (item.kind === 'tab') item.pages.forEach(add)
    for (const entry of workspace.archive) entry.tab.pages.forEach(add)
    this.db
      .prepare('DELETE FROM documents WHERE id NOT IN (SELECT value FROM json_each(?))')
      .run(JSON.stringify([...files]))
    this.db
      .prepare('DELETE FROM navigation WHERE page NOT IN (SELECT value FROM json_each(?))')
      .run(JSON.stringify([...live]))
  }

  removeHistory(profile: ID, url?: string, since = 0) {
    this.visits.clear(profile, url, since)
    this.offers.forget(profile, url ? [url] : undefined, since)
    if (this.topRead?.profile === profile) this.topRead.until = 0
  }

  get askLittleProfile() {
    return this.get<boolean>('skip-little-profile-confirmation', false) !== true
  }
  set askLittleProfile(ask: boolean) {
    this.put('skip-little-profile-confirmation', !ask)
  }

  // The pending Switch marker owns new Profiles. On interruption their
  // rows are removed by clearProfile. Never replace a local decision.
  stageLittleSites(sites: ReadonlyMap<ID, string[]>) {
    const saved = new Map<ID, number>()
    const add = this.db.prepare('INSERT OR IGNORE INTO littleProfiles VALUES(?,?)')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const [id, hosts] of sites) {
        let count = 0
        for (const host of hosts) count += Number(add.run(queryHash(host), id).changes)
        saved.set(id, count)
      }
      this.db.exec('COMMIT')
      return saved
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // Keep an explicit Little Arc pick on this device. Match the host
  // without www, ignoring the path, port and query string.
  profileForLink(url: string): ID | undefined {
    const host = hostOf(url)
    if (!host) return
    return this.db.prepare('SELECT profile FROM littleProfiles WHERE siteHash=?').get(queryHash(host))
      ?.profile as ID | undefined
  }

  rememberProfile(url: string, profile: ID) {
    const host = hostOf(url)
    if (host)
      this.db.prepare('INSERT OR REPLACE INTO littleProfiles VALUES(?,?)').run(queryHash(host), profile)
  }

  // Only for unpublished, journaled imports. Deleting a Profile of
  // hundreds of thousands of pages in one cascading statement can block
  // input for many seconds. Empty the child indexes first so even one
  // address with a very long history cannot create a large final cascade.
  async discardStagedHistory(id: ID, unowned: () => boolean) {
    for (const [table, key] of [
      ['visitLog', 'profile,url,visited'],
      ['visitDays', 'profile,url,day'],
      ['history', 'rowid'],
    ]) {
      const remove = this.db.prepare(`
        DELETE FROM ${table} WHERE (${key}) IN
          (SELECT ${key} FROM ${table} WHERE profile=? ORDER BY url LIMIT 384)
      `)
      while (unowned() && remove.run(id).changes) {
        await this.afterHistoryBatch()
        await new Promise<void>((ready) => setImmediate(ready))
      }
    }
  }

  private removeProfileRows(id: ID) {
    forgetSwitch(this, id)
    this.bookmarks.clear(id)
    this.reader?.bookmarks({ profile: id })
    this.readingList.clear(id)
    this.offers.forget(id)
    this.db.prepare('DELETE FROM littleProfiles WHERE profile=?').run(id)
    this.visits.watch(id)
    this.db.prepare('DELETE FROM documents WHERE profile=?').run(id)
    this.db.prepare('DELETE FROM savedPages WHERE profile=?').run(id)
    this.db
      .prepare(
        'DELETE FROM downloadNumbers WHERE download IN (SELECT id FROM downloads WHERE profile=?)',
      )
      .run(id)
    this.db.prepare('DELETE FROM downloads WHERE profile=?').run(id)
    this.transfers.delete(id)
  }

  // Remove everything that a Switch can publish outside the visit tables
  // before the first window can query shared downloads or site choices.
  // Never create settings records for a Profile that did not go live.
  discardStagedData(id: ID) {
    this.removeProfileRows(id)
    for (const table of ['picks', 'actionUsage', 'navigation'])
      this.db.prepare('DELETE FROM ' + table + ' WHERE profile=?').run(id)
    const remove = this.db.prepare('DELETE FROM prefs WHERE key=?')
    for (const prefix of [
      'extension-notifications-',
      'extension-site-limits-',
      'panel-action-',
      'webpage-format-',
    ])
      remove.run(prefix + id)
  }

  clearProfile(id: ID) {
    this.removeProfileRows(id)
    this.removeHistory(id)
    this.put('extensions-' + id, [])
    this.put('disabled-extensions-' + id, [])
    this.put('panel-action-' + id, {})
    this.put('extension-history-' + id, {})
    this.put('extension-optional-' + id, {})
    this.put('extension-topSites-' + id, {})
    this.put('extension-notifications-' + id, [])
    this.put('extension-site-limits-' + id, [])
    this.put('extension-sessions-' + id, {})
    this.put('extension-bookmarks-' + id, {})
    this.put('extension-readingList-' + id, {})
    this.put('extension-fonts-' + id, [])
    this.put('extension-privacy-' + id, [])
    this.put('extension-omnibox-' + id, {})
    this.put('extension-versions-' + id, {})
    // Content restrictions have one record per package. Match the entire
    // Profile prefix before a fixed-width extension ID, even for imported
    // identifiers containing dashes or SQL wildcard characters.
    const removeRules = this.db.prepare('DELETE FROM prefs WHERE substr(key,1,length(key)-32)=?')
    for (const kind of ['content', 'rules', 'page-rules'])
      removeRules.run('extension-' + kind + '-' + id + '-')
    this.put('extension-menus-' + id, {})
    this.put('extension-pages-' + id, [])
    this.put('store-updates-' + id, {})
    this.put('directory-' + id, '')
    forgetSaveDirectory(this, id)
    this.db.prepare('DELETE FROM prefs WHERE key=?').run('webpage-format-' + id)
    this.db.prepare('DELETE FROM prefs WHERE key=?').run('tray-' + id)
    this.db.prepare('DELETE FROM prefs WHERE key=?').run('protected-data-' + id)
  }
  stageNavigation(items: ImportedNavigation[]) {
    const insert = this.db.prepare('INSERT INTO navigation VALUES (?,?,?,?)')
    const now = Date.now()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const { profile, page, url, stack } of items) {
        const snapshot = navigationSnapshot(stack, url)
        if (!snapshot) throw Error('Invalid entry in Back and Forward history.')
        insert.run(profile, page, now, JSON.stringify(snapshot))
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  stageDownloads(items: Download[]) {
    const insert = this.db.prepare('INSERT INTO downloads VALUES(?,?,?,?)')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of items) {
        if (!row.imported || row.path) throw Error('Invalid download record.')
        insert.run(row.id, row.profileId, row.started, JSON.stringify(row))
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  // Linking is a change to an imported history row, not a transfer.
  // Never recreate a row removed since the user reviewed it, allocate
  // a Chromium transfer ID or send a local path to extension listeners.
  updateArcFiles(changes: { before: Download; after: Download }[]) {
    const changed: Download[] = []
    const update = this.db.prepare(
      'UPDATE downloads SET payload=? WHERE id=? AND profile=? AND payload=?',
    )
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const { before, after } of changes) {
        if (
          before.id !== after.id ||
          before.profileId !== after.profileId ||
          before.started !== after.started ||
          before.mime !== undefined ||
          after.mime !== undefined ||
          !(
            (before.imported && after.arcDownload?.linked) ||
            (before.arcDownload?.linked && after.imported)
          )
        )
          throw Error('Invalid imported download change.')
        const result = update.run(
          JSON.stringify(after),
          before.id,
          before.profileId,
          JSON.stringify(before),
        )
        if (result.changes) changed.push(after)
      }
      this.db.exec('COMMIT')
      return changed
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  watchDownloads(profile: ID, listener?: (before?: Download, after?: Download) => void) {
    if (listener) this.transfers.set(profile, listener)
    else this.transfers.delete(profile)
  }

  // Extension API numbers must survive INSERT OR REPLACE, a relaunch and
  // history deletion. Never recycle an old number for a different file.
  downloadNumber(id: ID) {
    const row = this.db.prepare('SELECT number FROM downloadNumbers WHERE download=?').get(id)
    if (row) return Number(row.number)
    return Number(
      this.db.prepare('INSERT INTO downloadNumbers(download) VALUES(?)').run(id).lastInsertRowid,
    )
  }

  numberedDownload(profile: ID, number: number): Download | undefined {
    const row = this.db
      .prepare(
        'SELECT payload FROM downloads JOIN downloadNumbers ON downloads.id=downloadNumbers.download WHERE number=? AND profile=?',
      )
      .get(number, profile)
    return row ? JSON.parse(row.payload as string) : undefined
  }

  saveDownload(item: Download, manifest?: SavedResources) {
    const changed = this.transfers.get(item.profileId)
    const previous = changed && this.download(item.id)
    this.db
      .prepare('INSERT OR REPLACE INTO downloads VALUES(?,?,?,?)')
      .run(item.id, item.profileId, item.started, JSON.stringify(item))
    if (manifest)
      this.db
        .prepare('INSERT OR REPLACE INTO savedPages VALUES(?,?,?,?)')
        .run(item.id, item.profileId, manifest.document, JSON.stringify(manifest))
    changed?.(previous, item)
  }

  savedResources(profile: ID, file: ChosenFile): SavedResources | undefined {
    const row = this.db
      .prepare('SELECT payload FROM savedPages WHERE profile=? AND document=?')
      .get(profile, file.identity)
    return row ? JSON.parse(row.payload as string) : undefined
  }

  download(id: ID): Download | undefined {
    const row = this.db.prepare('SELECT payload FROM downloads WHERE id=?').get(id)
    return row ? JSON.parse(row.payload as string) : undefined
  }

  downloads(profileId?: ID): Download[] {
    const rows = this.db
      .prepare(
        'SELECT payload FROM downloads WHERE (? IS NULL OR profile=?) ORDER BY started DESC, id DESC LIMIT 500',
      )
      .all(profileId ?? null, profileId ?? null)
    return rows.map((row) => JSON.parse(row.payload as string))
  }

  // Page by timestamp and ID so rows that share a timestamp remain
  // reachable, including while a newer download arrives in another window.
  downloadPage({ profiles, query, before, firstImage }: DownloadQuery): DownloadPage {
    if (
      !profiles.length ||
      typeof query !== 'string' ||
      query.length > 4096 ||
      (before &&
        (!Number.isSafeInteger(before.started) ||
          typeof before.id !== 'string' ||
          before.id.length > 128))
    )
      return { items: [] }
    const args = before ? [before.started, before.id] : []
    const rows = this.db
      .prepare(
        'SELECT payload FROM downloads WHERE ' +
          (before ? '(started,id)<(?,?) AND ' : '') +
          (firstImage ? previewable + ' AND ' : '') +
          (profiles.length === 1 ? 'profile=?' : 'profile IN (SELECT value FROM json_each(?))') +
          ' ORDER BY started DESC,id DESC LIMIT 768',
      )
      .iterate(...args, profiles.length === 1 ? profiles[0] : JSON.stringify(profiles))
    const items: Download[] = []
    let visited = 0
    const needle = query.toLowerCase()
    for (const row of rows) {
      const item: Download = JSON.parse(row.payload as string)
      if ((!firstImage || imageDownload(item)) && downloadMatches(item, needle)) items.push(item)
      if (++visited === 768 || items.length === (firstImage ? 1 : 160))
        return { items, next: { started: item.started, id: item.id } }
    }
    return { items }
  }

  browsingCounts(profile: ID, since: number, active: ID[] = []) {
    const pages = this.db
      .prepare('SELECT count(*) AS n FROM history WHERE profile=? AND lastVisit>=?')
      .get(profile, since)
    const downloads = this.db
      .prepare('SELECT count(*) AS n FROM downloads WHERE ' + clearable)
      .get(profile, since, JSON.stringify(active))
    const saved = this.db
      .prepare(
        'SELECT 1 FROM savedPages WHERE profile=? AND EXISTS (SELECT 1 FROM downloads WHERE id=savedPages.download AND ' +
          clearable +
          ') LIMIT 1',
      )
      .get(profile, profile, since, JSON.stringify(active))
    return {
      pages: Number(pages?.n),
      downloads: Number(downloads?.n),
      ...(saved ? { hasResources: true } : {}),
    }
  }

  // The Library shelf is only the first 500 rows. Use the same timestamp
  // predicate for the preview and removal, including older imported pages.
  // Never open, move or delete the downloaded files.
  forgetDownloads(profile: ID, since: number, active: ID[] = []) {
    const changed = this.transfers.get(profile)
    const args = [profile, since, JSON.stringify(active)]
    this.db.exec('BEGIN IMMEDIATE')
    try {
      forgetSaveDirectory(this, profile, since)
      const notify = changed
        ? ",CASE WHEN json_type(payload,'$.mime')='text' THEN payload END AS previous"
        : ''
      const rows = this.db
        .prepare('DELETE FROM downloads WHERE ' + clearable + ' RETURNING id' + notify)
        .all(...args)
      const ids = rows.map((row) => String(row.id))
      const gone = JSON.stringify(ids)
      this.db
        .prepare('DELETE FROM savedPages WHERE download IN (SELECT value FROM json_each(?))')
        .run(gone)
      // Let the extension router look up the original transfer numbers.
      if (changed) for (const row of rows) if (row.previous) changed(JSON.parse(String(row.previous)))
      this.db
        .prepare('DELETE FROM downloadNumbers WHERE download IN (SELECT value FROM json_each(?))')
        .run(gone)
      this.db.exec('COMMIT')
      return ids
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  forgetDownload(id: ID) {
    const previous = this.download(id)
    this.db.prepare('DELETE FROM savedPages WHERE download=?').run(id)
    this.db.prepare('DELETE FROM downloads WHERE id=?').run(id)
    if (previous) this.transfers.get(previous.profileId)?.(previous)
    this.db.prepare('DELETE FROM downloadNumbers WHERE download=?').run(id)
  }

  hasProtectedData(profileId: string) {
    return !!this.db.prepare('SELECT 1 FROM prefs WHERE key=?').get('protected-data-' + profileId)
  }

  hasMemberPrint() {
    return !!this.db.prepare('SELECT 1 FROM prefs WHERE key=?').get('member-print')
  }
  saveMemberPrint(image: string | null) {
    if (image) this.put('member-print', image)
    else this.db.prepare('DELETE FROM prefs WHERE key=?').run('member-print')
  }
  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM prefs WHERE key=?').get(key)
    return row ? JSON.parse(row.value as string) : fallback
  }

  put(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(key, JSON.stringify(value))
  }

  afterHistoryBatch() {
    if (!this.file) return
    this.checkpoint ??= new HistoryCheckpoint(this.db, this.file)
    return this.checkpoint.afterBatch()
  }

  close() {
    this.checkpoint?.close()
    this.reader?.close()
    this.closeTopSites()
    this.db.close()
  }
}
