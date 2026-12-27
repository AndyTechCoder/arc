import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { hostOf, webURL } from '../shared/urls'
import { historyTerms, prepareWords } from './historyWords'
import { nonASCII, searchText } from '../shared/searchTerms'
import { localDay } from '../shared/membership'
import {
  historyFilter,
  type HistoryPageQuery,
  type HistoryPageResults,
  type Visit,
} from '../shared/visits'

// One row per local day and address. Keep the complete log separately so
// clearing an hour or changing time zones can split or merge these rows.
// Rebuilding groups on every page of History stalls the browser on large
// profiles. The date and hostname indexes serve each page in display order.
export class VisitDays {
  private add?: StatementSync
  constructor(private db: DatabaseSync) {
    prepareWords(db)
    db.function('history_day', (time) => localDay(new Date(Number(time))))
    db.function('history_host', { deterministic: true }, (url) => hostOf(String(url)))
    db.function('history_domain', { deterministic: true }, (url, domain) => {
      const host = webURL(String(url))?.hostname.replace(/\.$/, '')
      const term = String(domain)
      return Number(
        !!host &&
          (term.startsWith('.') ? host.endsWith(term) : host === term || host.endsWith('.' + term)),
      )
    })
    db.function('history_lower', { deterministic: true }, (text) => String(text).toLowerCase())
    db.exec(`
      CREATE TABLE IF NOT EXISTS visitDays(
        profile TEXT NOT NULL, url TEXT NOT NULL, day TEXT NOT NULL,
        firstVisit INTEGER NOT NULL, lastVisit INTEGER NOT NULL, visits INTEGER NOT NULL,
        host TEXT NOT NULL, terms TEXT NOT NULL,
        PRIMARY KEY(profile,url,day),
        FOREIGN KEY(profile,url) REFERENCES history(profile,url) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS visit_days_date ON visitDays(profile,lastVisit DESC,url);
      CREATE INDEX IF NOT EXISTS visit_days_host ON visitDays(profile,host,lastVisit DESC,url);
    `)
  }

  // Always called in the same write transaction as the underlying log.
  update(profile: string, url: string, title: string, count: boolean, time: number) {
    if (!count) {
      const terms = historyTerms(title, url)
      this.db
        .prepare(
          `
        UPDATE visitDays SET terms=? WHERE profile=? AND url=? AND
        lastVisit=(SELECT lastVisit FROM history WHERE profile=? AND url=?)
      `,
        )
        .run(terms, profile, url, profile, url)
      return
    }
    this.addRange(profile, url, title, time, time, 1, localDay(new Date(time)))
  }

  addRange(
    profile: string,
    url: string,
    title: string,
    first: number,
    last: number,
    count: number,
    day: string,
  ) {
    const terms = historyTerms(title, url)
    this.add ??= this.db.prepare(
      `
      INSERT INTO visitDays VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(profile,url,day) DO UPDATE SET
        firstVisit=min(firstVisit,excluded.firstVisit), lastVisit=max(lastVisit,excluded.lastVisit),
        visits=visits+excluded.visits, terms=iif(lastVisit<=excluded.lastVisit,excluded.terms,terms)
    `,
    )
    this.add.run(profile, url, day, first, last, count, hostOf(url), terms)
  }

  // Preserve the established day boundaries and weights when upgrading
  // a library that already uses the current time zone.
  rekey() {
    this.db.exec(`
      UPDATE visitDays AS d SET terms=history_terms((
        SELECT title FROM visitLog WHERE profile=d.profile AND url=d.url AND visited=d.lastVisit
      ),d.url)
      WHERE length(CAST(terms AS BLOB))<>length(terms) OR instr(terms,'xn--')
    `)
  }

  rebuild(profile?: string, urls?: Set<string>) {
    const scope = profile && urls ? ' WHERE profile=? AND url IN (SELECT value FROM json_each(?))' : ''
    const args = profile && urls ? [profile, JSON.stringify([...urls])] : []
    this.db.prepare('DELETE FROM visitDays' + scope).run(...args)
    this.db
      .prepare(
        `
      INSERT INTO visitDays
      WITH days AS (
        SELECT profile,url,history_day(visited) AS day,min(visited) AS firstVisit,
          max(visited) AS lastVisit,sum(weight) AS visits
        FROM visitLog ${scope} GROUP BY profile,url,day
      )
      SELECT d.*,history_host(d.url),history_terms(v.title,d.url)
        FROM days d JOIN visitLog v ON v.profile=d.profile AND v.url=d.url AND v.visited=d.lastVisit
    `,
      )
      .run(...args)
  }

  list({ profileId, query = '', site, limit = 100, offset = 0 }: HistoryPageQuery): HistoryPageResults {
    const { domain, text } = historyFilter(query)
    const terms = searchText(text).split(' ').filter(Boolean).slice(0, 12)
    const search = terms.map(() => ' AND instr(terms,?)>0').join('')
    let filter = ' WHERE profile=?' + search + (site ? ' AND host=?' : '')
    const args = [profileId, ...terms, ...(site ? [site.toLowerCase()] : [])]
    if (domain) {
      // The display host removes "www.". Check the original URL when
      // the prefix matters, including hosts with a trailing DNS dot.
      let suffix = domain.replace(/\.$/, '')
      if (nonASCII.test(suffix) && !/[\\/@:?#%]/.test(suffix))
        suffix = webURL('https://' + suffix)?.hostname || suffix
      if (suffix.startsWith('www.') || suffix.startsWith('.')) {
        filter += ' AND instr(host,?)>0 AND history_domain(url,?)'
        args.push(suffix.replace(/^\.?/, '').replace(/^www\./, ''), suffix)
      } else {
        filter += " AND (rtrim(host,'.')=? OR substr(rtrim(host,'.'),-length(?))=?)"
        args.push(suffix, '.' + suffix, '.' + suffix)
      }
    }
    const { total } = this.db.prepare('SELECT count(*) AS total FROM visitDays' + filter).get(...args)!
    if (!total || offset >= Number(total)) return { total: Number(total), entries: [] }
    // Keep icons and page titles out of the sort, and out of every result
    // other than the visible page. Match the title on its last visit that day.
    const entries = this.db
      .prepare(
        `
      WITH matches AS MATERIALIZED (
        SELECT profile,url,firstVisit,lastVisit,visits FROM visitDays ${filter}
        ORDER BY lastVisit DESC,url LIMIT ? OFFSET ?
      )
      SELECT d.url,d.firstVisit,d.lastVisit,d.visits,v.title,h.favicon FROM matches d
        JOIN visitLog v ON v.profile=d.profile AND v.url=d.url AND v.visited=d.lastVisit
        JOIN history h ON h.profile=d.profile AND h.url=d.url
      ORDER BY d.lastVisit DESC,d.url
    `,
      )
      .all(...args, Math.max(1, Math.min(500, limit)), Math.max(0, offset)) as unknown as Visit[]
    return { total: Number(total), entries }
  }
}
