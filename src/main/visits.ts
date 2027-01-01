import type { DatabaseSync, StatementSync } from 'node:sqlite'
import {
  visitCode,
  type ImportedVisit,
  type VisitReferral,
  type VisitKind,
  type VisitAttribution,
} from '../shared/historyImport'
import type { Bookmark, ID } from '../shared/types'
import type { HistoryPageQuery, HistoryPageResults, VisitRange } from '../shared/visits'
import { localDay } from '../shared/membership'
import { webURL } from '../shared/urls'
import { visitedPage } from './extensionHistoryQuery'
import { rebuildWords } from './historyWords'
import { VisitDays } from './visitDays'
import { VisitScores } from './visitScores'

type HistoryChange =
  | { type: 'onVisited'; item: chrome.history.HistoryItem }
  | { type: 'onVisitRemoved'; item: chrome.history.RemovedResult }

// Keep times separately from the one-per-URL history used for completion.
// Title changes at the same address should not rename a visit from last week.
export class VisitLog {
  private listeners = new Map<ID, (event: HistoryChange) => void>()
  private days: VisitDays
  private scores: VisitScores
  private adjustment: StatementSync
  private referral: StatementSync
  constructor(
    private db: DatabaseSync,
    private changed: (profile: ID, removed: boolean, metadata?: Bookmark) => void,
  ) {
    db.exec('PRAGMA foreign_keys=ON')
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='visitLog'").get()) {
      this.transaction(() =>
        db.exec(`
        CREATE TABLE visitLog(
          profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
          weight INTEGER NOT NULL, title TEXT NOT NULL,
          PRIMARY KEY (profile, url, visited),
          FOREIGN KEY (profile, url) REFERENCES history(profile, url) ON DELETE CASCADE
        ) WITHOUT ROWID;
        CREATE INDEX visit_log_date ON visitLog(profile,visited DESC);
        INSERT INTO visitLog SELECT profile,url,lastVisit,visits,coalesce(title,'') FROM history;
      `),
      )
    }
    // Keep the five-column visitLog compatible with existing Library files
    // and older builds. Ordinary links need no additional storage.
    db.exec(`
      CREATE TABLE IF NOT EXISTS visitFailures(
        profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
        weight INTEGER NOT NULL,
        PRIMARY KEY (profile,url,visited),
        FOREIGN KEY (profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS visitTypes(
        profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
        kind INTEGER NOT NULL,
        PRIMARY KEY (profile,url,visited),
        FOREIGN KEY (profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS visitReferrals(
        profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
        fromURL TEXT NOT NULL, fromTime INTEGER NOT NULL CHECK(fromTime<visited),
        PRIMARY KEY (profile,url,visited),
        FOREIGN KEY (profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE,
        FOREIGN KEY (profile,fromURL,fromTime) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS visit_referral_source ON visitReferrals(profile,fromURL,fromTime);
      CREATE TABLE IF NOT EXISTS remoteVisits(
        profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
        PRIMARY KEY (profile,url,visited),
        FOREIGN KEY (profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS visitAdjustments(
        profile TEXT NOT NULL, url TEXT NOT NULL, visited INTEGER NOT NULL,
        delta INTEGER NOT NULL CHECK(delta IN (-1,0,1)),
        indirect INTEGER NOT NULL CHECK(indirect IN (0,1)),
        PRIMARY KEY (profile,url,visited),
        FOREIGN KEY (profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS generated_visits ON visitTypes(profile,visited DESC,url)
        WHERE kind=5;
      CREATE INDEX IF NOT EXISTS keyword_visits ON visitTypes(profile,url,visited)
        WHERE kind IN (9,10);
      CREATE INDEX IF NOT EXISTS typed_visits ON visitTypes(profile,url) WHERE kind=1;
      CREATE INDEX IF NOT EXISTS top_visits ON visitTypes(profile,visited DESC) WHERE kind IN (1,2);
      CREATE INDEX IF NOT EXISTS reload_visits ON visitTypes(profile,url,visited) WHERE kind=8;
    `)
    this.referral = db.prepare(`
      INSERT INTO visitReferrals(profile,url,visited,fromURL,fromTime)
      SELECT v.profile,v.url,v.visited,f.url,f.visited
      FROM visitLog v JOIN visitLog f ON f.profile=v.profile
      WHERE v.profile=? AND v.url=? AND v.visited=? AND f.url=? AND f.visited=? AND f.visited<v.visited
      ON CONFLICT(profile,url,visited) DO NOTHING
    `)
    this.adjustment = db.prepare('INSERT INTO visitAdjustments VALUES(?,?,?,?,?)')
    this.scores = new VisitScores(db)
    this.days = new VisitDays(db)
    this.checkCalendar()
  }

  watch(profile: ID, listener?: (event: HistoryChange) => void) {
    if (listener) this.listeners.set(profile, listener)
    else this.listeners.delete(profile)
  }

  private removed(profile: ID, urls: string[], allHistory = false) {
    if (!allHistory && !urls.length) return
    this.listeners.get(profile)?.({ type: 'onVisitRemoved', item: { allHistory, urls } })
  }

  private transaction(write: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      write()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  record(
    profile: ID,
    page: Bookmark,
    count: boolean,
    now: number,
    transition?: VisitKind,
    failed = false,
    attribution?: VisitAttribution,
    referral?: VisitReferral,
  ) {
    if (!webURL(page.url)) return
    const kind = visitCode(transition)
    this.transaction(() => {
      if (count) {
        this.db
          .prepare(
            `
          INSERT INTO history VALUES(?,?,?,?,?,1)
          ON CONFLICT(profile,url) DO UPDATE SET
          title=iif(lastVisit<=excluded.lastVisit,excluded.title,title), favicon=coalesce(excluded.favicon, favicon),
          visits=visits+1, lastVisit=max(lastVisit,excluded.lastVisit)
        `,
          )
          .run(profile, page.url, page.title, page.favicon ?? null, now)
        this.db
          .prepare(
            `
          INSERT INTO visitLog VALUES(?,?,?,1,?)
          ON CONFLICT(profile,url,visited) DO UPDATE SET weight=weight+1,title=excluded.title
        `,
          )
          .run(profile, page.url, now, page.title)
        if (referral) this.referral.run(profile, page.url, now, referral.fromURL, referral.fromTime)
        // Count only the failed part of a millisecond bucket. Deleting
        // a visit or a whole Profile removes the matching weight too.
        if (failed)
          this.db
            .prepare(
              `INSERT INTO visitFailures VALUES(?,?,?,1)
            ON CONFLICT(profile,url,visited) DO UPDATE SET weight=weight+1`,
            )
            .run(profile, page.url, now)
        // The log groups visits within one millisecond. Keep the first
        // specific kind, including across title and favicon updates.
        if (kind) {
          const recorded = this.db
            .prepare('INSERT OR IGNORE INTO visitTypes VALUES(?,?,?,?)')
            .run(profile, page.url, now, kind)
          if (recorded.changes && !failed && !attribution?.indirect)
            this.scores.navigate(profile, page.url, now, kind)
          if (recorded.changes && attribution)
            this.recordAdjustment(profile, page.url, now, kind, attribution)
        }
      } else {
        this.db
          .prepare('UPDATE history SET title=?, favicon=coalesce(?,favicon) WHERE profile=? AND url=?')
          .run(page.title, page.favicon ?? null, profile, page.url)
        this.db
          .prepare(
            `
          UPDATE visitLog SET title=? WHERE profile=? AND url=? AND
          visited=(SELECT lastVisit FROM history WHERE profile=? AND url=?)
        `,
          )
          .run(page.title, profile, page.url, profile, page.url)
      }
      this.days.update(profile, page.url, page.title, count, now)
    })
    // A title or favicon update cannot change the ranking. A successful
    // link with no referring visit neither starts nor extends a segment.
    // In both cases only a displayed title could change the response.
    const metadataOnly = !count || (!kind && !failed && !referral)
    this.changed(profile, false, metadataOnly ? page : undefined)
    // Only committed, counted navigations emit a visit. Retitling a page,
    // resuming a tab and importing an old library don't replay activity.
    const notify = count && this.listeners.get(profile)
    if (notify) {
      const item = visitedPage(this.db, profile, page.url)
      if (item) notify({ type: 'onVisited', item })
    }
  }

  private recordAdjustment(
    profile: ID,
    url: string,
    time: number,
    kind: number,
    { typedCredit, indirect }: VisitAttribution,
  ) {
    const delta = typedCredit === undefined || typedCredit === (kind === 1) ? 0 : typedCredit ? 1 : -1
    if (!delta && !indirect) return
    this.adjustment.run(profile, url, time, delta, indirect ? 1 : 0)
  }

  // Insert each batch together with its daily and completion records.
  // A repeated import must not inflate command ranking, rename a page
  // visited more recently or clear its locally cached favicon.
  merge(profile: ID, rows: ImportedVisit[]) {
    const page = this.db.prepare(`
      INSERT INTO history(profile,url,title,lastVisit,visits,favicon) VALUES(?,?,?,?,?,?)
      ON CONFLICT(profile,url) DO UPDATE SET
        title=iif(lastVisit<excluded.lastVisit,excluded.title,title),
        visits=visits+excluded.visits, lastVisit=max(lastVisit,excluded.lastVisit)
    `)
    const log = this.db.prepare(
      'INSERT INTO visitLog VALUES(?,?,?,1,?) ON CONFLICT(profile,url,visited) DO NOTHING',
    )
    const type = this.db.prepare('INSERT INTO visitTypes VALUES(?,?,?,?)')
    const failure = this.db.prepare('INSERT INTO visitFailures VALUES(?,?,?,1)')
    const remote = this.db.prepare('INSERT INTO remoteVisits VALUES(?,?,?)')
    let added = 0
    this.transaction(() => {
      // The exact visit key decides whether this row is new. Defer the
      // visit → page check to COMMIT so a run of visits to one address
      // can maintain its ranking and day indexes with a single write.
      this.db.exec('PRAGMA defer_foreign_keys=ON')
      let group:
        | {
            url: string
            day: string
            first: number
            last: number
            title: string
            count: number
            image: string | null
          }
        | undefined
      const flush = () => {
        if (!group) return
        const { url, day, first, last, title, count, image } = group
        page.run(profile, url, title, last, count, image)
        this.days.addRange(profile, url, title, first, last, count, day)
      }
      for (const row of rows) {
        const { url, title, time, favicon, transition, failed } = row
        if (!log.run(profile, url, time, title).changes) continue
        if (failed) failure.run(profile, url, time)
        if (row.remote) remote.run(profile, url, time)
        else if (row.siteScore) this.scores.restore(profile, url, time, row.siteScore)
        const kind = visitCode(transition)
        if (kind) type.run(profile, url, time, kind)
        if (row.typedCredit !== undefined || row.indirect)
          this.recordAdjustment(profile, url, time, kind, row)
        const day = localDay(new Date(time))
        if (group && group.url === url && group.day === day) {
          group.count++
          group.first = Math.min(group.first, time)
          if (time > group.last) {
            group.last = time
            group.title = title
          }
        } else {
          flush()
          const image =
            favicon && favicon.length <= 44000 && favicon.startsWith('data:image/png;base64,')
              ? favicon
              : null
          group = { url, day, first: time, last: time, title, count: 1, image }
        }
        added++
      }
      flush()
    })
    if (added) this.changed(profile, false)
    return added
  }

  // Both ends must still exist in this Profile. This also handles a
  // deletion made between batches of a standalone History import.
  mergeReferrals(profile: ID, pairs: VisitReferral[]) {
    let added = 0
    this.transaction(() => {
      for (const { url, time, fromURL, fromTime } of pairs)
        added += Number(this.referral.run(profile, url, time, fromURL, fromTime).changes)
    })
    if (added) this.changed(profile, false)
    return added
  }

  private checkCalendar() {
    // Older builds stored just the time zone. They will rebuild their
    // own day keys on downgrade. Reindex on the way back, too.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const zone = JSON.stringify([1, timeZone])
    const stored = this.db.prepare("SELECT value FROM prefs WHERE key='visitZone'").get()?.value
    if (stored !== zone) {
      this.transaction(() => {
        if (typeof stored !== 'string' || !stored.startsWith('[1,')) rebuildWords(this.db)
        if (stored === JSON.stringify(timeZone)) this.days.rekey()
        else this.days.rebuild()
        this.db.prepare("INSERT OR REPLACE INTO prefs VALUES('visitZone',?)").run(zone)
      })
    }
  }

  list(query: HistoryPageQuery): HistoryPageResults {
    this.checkCalendar()
    return this.days.list(query)
  }

  private refresh(profile: ID, urls: Set<string>) {
    const deleted: string[] = []
    const latest = this.db.prepare(`
      SELECT title,max(visited) AS time,sum(weight) AS visits
      FROM visitLog WHERE profile=? AND url=?
    `)
    const update = this.db.prepare(
      'UPDATE history SET title=?, lastVisit=?, visits=? WHERE profile=? AND url=?',
    )
    const remove = this.db.prepare('DELETE FROM history WHERE profile=? AND url=?')
    for (const url of urls) {
      // A partial deletion can change a whole origin's aggregate. Drop
      // the score rather than carrying a deleted visit's weight forward.
      this.scores.remove(profile, url)
      // SQLite returns title from the row supplying the unique maximum.
      const row = latest.get(profile, url)
      if (row?.time != null) update.run(row.title, row.time, row.visits, profile, url)
      else if (remove.run(profile, url).changes) deleted.push(url)
    }
    if (urls.size) this.days.rebuild(profile, urls)
    return deleted
  }

  forget(profile: ID, ranges: VisitRange[], searchesOnly = false) {
    const urls = new Set<string>()
    let deleted: string[] = []
    this.transaction(() => {
      const remove = this.db.prepare(
        'DELETE FROM visitLog WHERE profile=? AND url=? AND visited BETWEEN ? AND ?' +
          (searchesOnly
            ? ` AND EXISTS (SELECT 1 FROM visitTypes t
          WHERE t.profile=visitLog.profile AND t.url=visitLog.url AND t.visited=visitLog.visited AND t.kind=5)`
            : ''),
      )
      for (const { url, firstVisit, lastVisit } of ranges) {
        if (!webURL(url) || !Number.isSafeInteger(firstVisit) || !Number.isSafeInteger(lastVisit))
          throw Error('Invalid visit')
        if (remove.run(profile, url, firstVisit, lastVisit).changes) urls.add(url)
      }
      if (!urls.size) return
      deleted = this.refresh(profile, urls)
      this.forgetSuggestions(profile, urls)
    })
    if (urls.size) this.changed(profile, true)
    this.removed(profile, deleted)
    return urls
  }

  forgetRange(profile: ID, start: number, end: number) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= end)
      throw Error('Invalid visit range')
    let deleted: string[] = []
    const urls = new Set<string>()
    this.transaction(() => {
      const touched = this.db.prepare(
        'SELECT DISTINCT url FROM visitLog WHERE profile=? AND visited>=? AND visited<?',
      )
      for (const row of touched.iterate(profile, start, end)) urls.add(String(row.url))
      if (!urls.size) return
      this.db
        .prepare('DELETE FROM visitLog WHERE profile=? AND visited>=? AND visited<?')
        .run(profile, start, end)
      deleted = this.refresh(profile, urls)
      this.forgetSuggestions(profile, urls)
    })
    if (urls.size) this.changed(profile, true)
    this.removed(profile, deleted)
    return urls
  }

  addLink(profile: ID, url: string) {
    const site = webURL(url)
    if (!site) throw Error('Expected a web address.')
    const entry = visitedPage(this.db, profile, site.href)
    this.record(profile, { url: site.href, title: entry?.title ?? site.hostname }, true, Date.now())
  }

  private forgetSuggestions(profile: ID, urls: Set<string>) {
    const data = JSON.stringify([...urls])
    this.db
      .prepare('DELETE FROM picks WHERE profile=? AND choice IN (SELECT value FROM json_each(?))')
      .run(profile, data)
    this.db
      .prepare(
        `
      DELETE FROM navigation WHERE profile=? AND EXISTS (
        SELECT 1 FROM json_each(payload,'$.entries')
        WHERE value->>'url' IN (SELECT value FROM json_each(?))
      )
    `,
      )
      .run(profile, data)
  }

  clear(profile: ID, url?: string, since = 0) {
    let deleted: string[] = []
    this.transaction(() => {
      if (url) {
        if (this.db.prepare('DELETE FROM history WHERE profile=? AND url=?').run(profile, url).changes) {
          this.scores.remove(profile, url)
          deleted.push(url)
        }
        this.forgetSuggestions(profile, new Set([url]))
        return
      }
      if (since > 0) {
        const touched = this.db
          .prepare('SELECT DISTINCT url FROM visitLog WHERE profile=? AND visited>=?')
          .all(profile, since)
        this.db.prepare('DELETE FROM visitLog WHERE profile=? AND visited>=?').run(profile, since)
        deleted = this.refresh(profile, new Set(touched.map((row) => String(row.url))))
      } else this.db.prepare('DELETE FROM history WHERE profile=?').run(profile)
      this.db.prepare('DELETE FROM picks WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM actionUsage WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM navigation WHERE profile=? AND touched>=?').run(profile, since)
    })
    this.changed(profile, true)
    this.removed(profile, deleted, !url && since <= 0)
  }
}
