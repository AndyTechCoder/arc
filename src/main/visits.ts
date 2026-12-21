import type { DatabaseSync } from 'node:sqlite'
import type { ImportedVisit } from '../shared/historyImport'
import type { Bookmark, ID } from '../shared/types'
import type { HistoryPageQuery, HistoryPageResults, VisitRange } from '../shared/visits'
import { webURL } from '../shared/urls'
import { VisitDays } from './visitDays'

// Keep times separately from the one-per-URL history used for completion.
// Title changes at the same address should not rename a visit from last week.
export class VisitLog {
  private days: VisitDays
  constructor(private db: DatabaseSync) {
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
    this.days = new VisitDays(db)
    this.checkCalendar()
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

  record(profile: ID, page: Bookmark, count: boolean, now: number) {
    if (!webURL(page.url)) return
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
  }

  // Insert each batch together with its daily and completion records.
  // A repeated import must not inflate command ranking, rename a page
  // visited more recently or clear its locally cached favicon.
  merge(profile: ID, rows: ImportedVisit[]) {
    const page = this.db.prepare(`
      INSERT INTO history(profile,url,title,lastVisit,visits,favicon)
      SELECT ?,?,?,?,1,? WHERE NOT EXISTS (
        SELECT 1 FROM visitLog WHERE profile=? AND url=? AND visited=?
      )
      ON CONFLICT(profile,url) DO UPDATE SET
        title=iif(lastVisit<excluded.lastVisit,excluded.title,title),
        visits=visits+1, lastVisit=max(lastVisit,excluded.lastVisit)
    `)
    const log = this.db.prepare('INSERT INTO visitLog VALUES(?,?,?,1,?)')
    let added = 0
    this.transaction(() => {
      for (const { url, title, time, favicon } of rows) {
        const image =
          favicon && favicon.length <= 44000 && favicon.startsWith('data:image/png;base64,')
            ? favicon
            : null
        if (!page.run(profile, url, title, time, image, profile, url, time).changes) continue
        log.run(profile, url, time, title)
        this.days.update(profile, url, title, true, time)
        added++
      }
    })
    return added
  }

  private checkCalendar() {
    // Rebuild only during the initial migration or if a time zone change
    // means a different set of visits now fall on the same calendar day.
    const zone = JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone)
    if (this.db.prepare("SELECT value FROM prefs WHERE key='visitZone'").get()?.value !== zone) {
      this.transaction(() => {
        this.days.rebuild()
        this.db.prepare("INSERT OR REPLACE INTO prefs VALUES('visitZone',?)").run(zone)
      })
    }
  }

  list(query: HistoryPageQuery): HistoryPageResults {
    this.checkCalendar()
    return this.days.list(query)
  }

  private refresh(profile: ID, urls: Set<string>) {
    const latest = this.db.prepare(`
      SELECT title,max(visited) AS time,sum(weight) AS visits
      FROM visitLog WHERE profile=? AND url=?
    `)
    const update = this.db.prepare(
      'UPDATE history SET title=?, lastVisit=?, visits=? WHERE profile=? AND url=?',
    )
    const remove = this.db.prepare('DELETE FROM history WHERE profile=? AND url=?')
    for (const url of urls) {
      // SQLite returns title from the row supplying the unique maximum.
      const row = latest.get(profile, url)
      if (row?.time != null) update.run(row.title, row.time, row.visits, profile, url)
      else remove.run(profile, url)
    }
    if (urls.size) this.days.rebuild(profile, urls)
  }

  forget(profile: ID, ranges: VisitRange[]) {
    const urls = new Set<string>()
    this.transaction(() => {
      const remove = this.db.prepare(
        'DELETE FROM visitLog WHERE profile=? AND url=? AND visited BETWEEN ? AND ?',
      )
      for (const { url, firstVisit, lastVisit } of ranges) {
        if (!webURL(url) || !Number.isSafeInteger(firstVisit) || !Number.isSafeInteger(lastVisit))
          throw Error('Invalid visit')
        if (remove.run(profile, url, firstVisit, lastVisit).changes) urls.add(url)
      }
      if (!urls.size) return
      this.refresh(profile, urls)
      this.forgetSuggestions(profile, urls)
    })
    return urls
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
    this.transaction(() => {
      if (url) {
        this.db.prepare('DELETE FROM history WHERE profile=? AND url=?').run(profile, url)
        this.forgetSuggestions(profile, new Set([url]))
        return
      }
      if (since > 0) {
        const touched = this.db
          .prepare('SELECT DISTINCT url FROM visitLog WHERE profile=? AND visited>=?')
          .all(profile, since)
        this.db.prepare('DELETE FROM visitLog WHERE profile=? AND visited>=?').run(profile, since)
        this.refresh(profile, new Set(touched.map((row) => String(row.url))))
      } else this.db.prepare('DELETE FROM history WHERE profile=?').run(profile)
      this.db.prepare('DELETE FROM picks WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM actionUsage WHERE profile=? AND touched>=?').run(profile, since)
      this.db.prepare('DELETE FROM navigation WHERE profile=? AND touched>=?').run(profile, since)
    })
  }
}
