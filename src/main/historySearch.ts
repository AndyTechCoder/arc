import type { DatabaseSync } from 'node:sqlite'
import { historyRank as rank } from './historyWords'
import { nonASCII, searchText } from '../shared/searchTerms'
import type { HistoryRequest, HistoryAnswer } from './extensionHistoryQuery'
import type { TopSitesRequest, TopSitesAnswer } from './topSites'
import { matchingBookmarks, type BookmarkIndex } from './commandBookmarks'
import type { CommandPages, Requests } from '../shared/bridge'
import type { HistoryEntry } from '../shared/types'

export type APIQuery = HistoryRequest | TopSitesRequest
export type APIResult = HistoryAnswer | TopSitesAnswer
export type SearchQuery = Requests['history'][0] & { keywordOrigin?: string; withBookmarks?: boolean }
export type SearchTask = { id: number } & (
  { api?: false; args: SearchQuery } | { api: true; args: APIQuery }
)
export type SearchReply = { id: number } & (
  { api?: false; entries: CommandPages } | { api: true; entries: APIResult }
)

const text = "lower(coalesce(title,'') || ' ' || url)"

// Keep the folded text and ranking expression in the same index. SQLite
// can reject a row without touching its favicon or sorting the full set.
// The index is maintained in the same transaction as a visit or deletion.
export function prepareSearch(db: DatabaseSync) {
  db.exec(`CREATE INDEX IF NOT EXISTS history_rank ON history(profile,(${rank}) DESC,${text})`)
}

export type BookmarkUpdate = { profile: string; used?: string; warm?: boolean }
export function searchPages(db: DatabaseSync, args: SearchQuery, index?: BookmarkIndex): CommandPages {
  const history = historySearch(db, args)
  if (!args.withBookmarks) return { history }
  return { history, bookmarks: matchingBookmarks(db, args.profileId, args.query ?? '', index) }
}

export function historySearch(
  db: DatabaseSync,
  { profileId, query = '', limit = 100, offset = 0, ranked = false, keywordOrigin }: SearchQuery,
) {
  // 9 and 10 are Chromium's KEYWORD and KEYWORD_GENERATED visits. A
  // regular link or form submission to a lookalike URL is not a search.
  // Limit before joining titles. The partial index is updated by the
  // same foreign keys as a History deletion, including on Switch imports.
  if (keywordOrigin !== undefined)
    return db
      .prepare(
        `
      SELECT hits.url, substr(log.title,1,512) AS title,hits.lastVisit,hits.visits
      FROM (
        SELECT url,max(visited) AS lastVisit,count(*) AS visits
        FROM visitTypes t WHERE profile=? AND url>=? AND url<? AND kind IN (9,10) AND length(url)<=8192
          AND NOT EXISTS (SELECT 1 FROM visitFailures f
            WHERE f.profile=t.profile AND f.url=t.url AND f.visited=t.visited)
        GROUP BY url ORDER BY lastVisit DESC LIMIT 2048
      ) hits JOIN visitLog log ON log.profile=? AND log.url=hits.url AND log.visited=hits.lastVisit
      ORDER BY hits.lastVisit DESC
    `,
      )
      .all(profileId, keywordOrigin + '/', keywordOrigin + '0', profileId) as unknown as HistoryEntry[]
  const words = query.trim() ? query.trim().split(/\s+/).slice(0, 8) : []
  const terms = words.map(searchText)
  const unicode = terms.some((word) => nonASCII.test(word))
  const conditions = terms.map(() => ' AND instr(' + (unicode ? 'w.terms' : text) + ',?)>0').join('')
  // Count actual typed transitions only on matching URLs. The partial
  // index excludes reloads, redirects and ordinary links.
  const owner = unicode ? 'h' : 'history'
  const typed = ranked
    ? `,(SELECT count(*) FROM visitTypes t
        WHERE t.profile=${owner}.profile AND t.url=${owner}.url AND t.kind=1) typedCount`
    : ''
  // A URL becomes eligible after its first successful top-level visit.
  // Keep the sparse failure check after text matching and before LIMIT,
  // so a run of broken links cannot crowd out working suggestions.
  const visible = `AND ${owner}.visits > coalesce((SELECT sum(f.weight) FROM visitFailures f
    WHERE f.profile=${owner}.profile AND f.url=${owner}.url),0)`
  // CROSS JOIN keeps the folded keys on the outside of the loop. SQLite
  // only reads the matching titles and icons and can stop at the limit.
  const sql = unicode
    ? `SELECT h.url,h.title,h.favicon,h.lastVisit,h.visits${typed} FROM historyWords w CROSS JOIN history h
        ON h.profile=w.profile AND h.url=w.url
      WHERE w.profile=? ${conditions} ${visible}
      ORDER BY ${ranked ? 'w.score' : 'h.lastVisit'} DESC LIMIT ? OFFSET ?`
    : `SELECT url,title,favicon,lastVisit,visits${typed} FROM history
      WHERE profile=? ${conditions} ${visible}
      ORDER BY ${ranked ? rank : 'lastVisit'} DESC LIMIT ? OFFSET ?`
  return db
    .prepare(sql)
    .all(
      profileId,
      ...terms,
      Math.max(0, Math.min(500, limit)),
      Math.max(0, offset),
    ) as unknown as HistoryEntry[]
}
