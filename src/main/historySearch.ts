import type { DatabaseSync } from 'node:sqlite'
import { typedCountSQL, urlCountSQL } from './visitCounts'
import { addVisitScores } from './visitScores'
import { dayMs, historyRank, rank, visitWeight } from './historyWords'
import { recentItems, type RecentService } from '../shared/preview'
import { termReader } from '../shared/siteHistory'
import { ENGINES } from '../shared/urls'
import { nonASCII, searchText } from '../shared/searchTerms'
import type { HistoryRequest, HistoryAnswer } from './extensionHistoryQuery'
import type { TopSitesRequest, TopSitesAnswer } from './topSites'
import { matchingBookmarks, type BookmarkIndex } from './commandBookmarks'
import type { CommandPages, Requests } from '../shared/bridge'
import type { HistoryEntry } from '../shared/types'

export type DeviceRequest = { op: 'device'; profile: string; origins: string[] }
export type APIQuery = HistoryRequest | TopSitesRequest | DeviceRequest
export type APIResult = HistoryAnswer | TopSitesAnswer | string | undefined
export type SearchQuery = Requests['history'][0] & {
  keywordOrigin?: string
  recent?: RecentService
  withBookmarks?: boolean
  searchTemplate?: string
}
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
  db.exec(`CREATE INDEX IF NOT EXISTS history_rank ON history(profile,(${historyRank}) DESC,${text})`)
  db.exec(
    `CREATE INDEX IF NOT EXISTS history_preview ON history(profile,lastVisit) WHERE ${previewFilter}`,
  )
}

// Chromium's Google template places original input, suggestion statistics
// and client metadata after q. Recognize the desktop form only, discard
// that entire suffix when reading the query and never replay it.
const googleQuery = ENGINES.Google.slice(0, -2)
const googleFields = new Set(['rlz', 'oq', 'gs_lcrp', 'aqs', 'hl', 'pf', 'client', 'source', 'ctxs'])
function chromiumGoogleSearch(url: string) {
  if (!url.startsWith(googleQuery) || !url.endsWith('&ie=UTF-8')) return url
  const fields = url.split('&', googleFields.size + 4)
  const address = fields.shift()!
  if (fields.pop() !== 'ie=UTF-8' || fields.length > googleFields.size + 1) return
  const seen = new Set<string>()
  for (const field of fields) {
    const split = field.indexOf('=')
    const name = field.slice(0, split)
    if (split < 1 || seen.has(name)) return
    if (name === 'sourceid') {
      if (field !== 'sourceid=chrome') return
    } else if (!googleFields.has(name) || /[?#]|%7f|%(?![2-9a-f][0-9a-f])/i.test(field)) return
    seen.add(name)
  }
  return seen.has('sourceid') ? address : undefined
}

// Only GENERATED visits can supply past queries. Ordinary links, submitted
// forms, extension history edits and site keywords have separate transitions.
// Keep the original URL solely for deletion. Never copy terms to another store.
function pastSearches(
  db: DatabaseSync,
  profile: string,
  query: string,
  template?: string,
): CommandPages['searches'] {
  if (!template || !query.trim() || query.length > 512) return
  const read = termReader(template)
  if (!read) return
  const prefix = searchText(query.trim())
  const found = new Map<string, { term: string; urls: string[] }>()
  const seen = new Set<string>()
  const rows = db.prepare(`SELECT url FROM visitTypes t
    WHERE profile=? AND kind=5 AND length(url)<=8192
      AND NOT EXISTS (SELECT 1 FROM visitFailures f
        WHERE f.profile=t.profile AND f.url=t.url AND f.visited=t.visited)
    ORDER BY visited DESC LIMIT 512`)
  for (const row of rows.iterate(profile)) {
    const url = String(row.url)
    if (seen.has(url)) continue
    seen.add(url)
    const address = template === ENGINES.Google ? chromiumGoogleSearch(url) : url
    if (!address) continue
    const term = read(address)
    if (!term) continue
    const key = searchText(term)
    if (!key.startsWith(prefix)) continue
    // A space may be stored as + or %20. Preserve all the spellings
    // contributing to this suggestion for deduplication and deletion.
    const previous = found.get(key)
    if (previous) previous.urls.push(url)
    else if (found.size < 6) found.set(key, { term, urls: [url] })
  }
  return found.size ? { template, visits: [...found.values()] } : undefined
}

export type BookmarkUpdate = { profile: string; used?: string; warm?: boolean }
export function searchPages(db: DatabaseSync, args: SearchQuery, index?: BookmarkIndex): CommandPages {
  const history = historySearch(db, args)
  if (args.ranked && args.query?.trim() && !args.recent && !args.keywordOrigin)
    addVisitScores(db, args.profileId, history)
  if (!args.withBookmarks) return { history }
  const { profileId, query = '', searchTemplate } = args
  return {
    history,
    bookmarks: matchingBookmarks(db, profileId, query, index),
    searches: pastSearches(db, profileId, query, searchTemplate),
  }
}

// A matching word in a title is not a visit to a service. Filter URL
// candidates in SQLite before the limit, then validate each parsed URL.
// The patterns below are constants. The request never supplies a glob.
const pagePatterns: Record<RecentService, string[]> = {
  notion: ['https://app.notion.com/*', 'https://notion.so/*', 'https://*.notion.so/*'],
  confluence: ['https://*.atlassian.net/wiki/*'],
  figma: ['https://www.figma.com/*', 'https://figma.com/*'],
  linear: ['https://linear.app/*', 'https://www.linear.app/*'],
}
// The partial index stores only Profile, time and row ID. Clearing a
// visit removes it without a separate cache or additional cleanup.
// A backwards scan orders equal millisecond timestamps by newest row.
const previewFilter =
  '(' +
  Object.values(pagePatterns)
    .flat()
    .map((pattern) => "url GLOB '" + pattern + "'")
    .join(' OR ') +
  ')'

function recentPages(db: DatabaseSync, profile: string, service: RecentService) {
  if (!Object.hasOwn(pagePatterns, service)) return []
  const patterns = pagePatterns[service]
  const candidates = db.prepare(`
    SELECT url, coalesce(title,'') AS title, favicon, lastVisit, visits FROM history
    WHERE profile=? AND ${previewFilter} AND (${patterns.map(() => 'url GLOB ?').join(' OR ')})
      AND url NOT GLOB 'https://calendar.notion.so/*'
      AND visits > coalesce((SELECT sum(f.weight) FROM visitFailures f
        WHERE f.profile=history.profile AND f.url=history.url),0)
    ORDER BY lastVisit DESC, rowid DESC LIMIT 512`)
  return recentItems(
    service,
    candidates.iterate(profile, ...patterns) as unknown as Iterable<HistoryEntry>,
  )
}

// The existing (profile, url) key answers this before a potentially large
// ranked history search. Match the slash after the whole authority, so
// another port or a shared prefix is never evidence for this origin.
export function visitedDevice(db: DatabaseSync, { profile, origins }: DeviceRequest) {
  const visit = db.prepare(
    'SELECT 1 FROM history h WHERE profile=? AND url>=? AND url<? ' +
      'AND visits>coalesce((SELECT sum(f.weight) FROM visitFailures f ' +
      'WHERE f.profile=h.profile AND f.url=h.url),0) LIMIT 1',
  )
  return origins.find((origin) => visit.get(profile, origin + '/', origin + '0'))
}

// Each rejected URL costs at least one failure row. Bound that work
// on the main connection even for imported histories of broken links.
export function manyDeviceFailures(db: DatabaseSync, { profile, origins }: DeviceRequest) {
  const rows = db.prepare(
    'SELECT 1 FROM visitFailures WHERE profile=? AND url>=? AND url<? LIMIT 1 OFFSET 127',
  )
  return origins.some((origin) => rows.get(profile, origin + '/', origin + '0'))
}

export function historySearch(
  db: DatabaseSync,
  { profileId, query = '', limit = 100, offset = 0, ranked = false, keywordOrigin, recent }: SearchQuery,
) {
  if (recent) return recentPages(db, profileId, recent)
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
  const owner = unicode ? 'h' : 'history'
  // A URL becomes eligible after its first successful top-level visit.
  // Keep the sparse failure check after text matching and before LIMIT,
  // so a run of broken links cannot crowd out working suggestions.
  const visible = `AND ${owner}.visits > coalesce((SELECT sum(f.weight) FROM visitFailures f
    WHERE f.profile=${owner}.profile AND f.url=${owner}.url),0)`
  // CROSS JOIN keeps the folded keys on the outside of the loop.
  const source = unicode
    ? `historyWords w CROSS JOIN history h ON h.profile=w.profile AND h.url=w.url WHERE w.profile=?`
    : 'history WHERE profile=?'
  const fields = `${owner}.url,title,favicon,lastVisit`
  const from = `FROM ${source} ${conditions} ${visible}`
  const take = Math.trunc(Math.max(0, Math.min(500, limit)))
  const skip = Math.trunc(Math.max(0, offset))
  if (!take) return []
  if (!ranked)
    return db
      .prepare(`SELECT ${fields},visits ${from} ORDER BY lastVisit DESC LIMIT ? OFFSET ?`)
      .all(profileId, ...terms, take, skip) as unknown as HistoryEntry[]

  const count = urlCountSQL(owner)
  const columns = `${fields},${count} AS visits,${typedCountSQL(owner)} AS typedCount`
  const upper = unicode ? 'w.score' : rank('history.')
  // Match the index's tie order when paging a group with the same timestamp.
  const order = upper + ' DESC, ' + (unicode ? 'w.url' : text + ', rowid')
  // Let SQLite page an explicit offset without buffering skipped pages.
  if (skip) {
    const page = db
      .prepare(
        `SELECT ${columns} ${from}
      ORDER BY ${rank(owner + '.', count)} DESC, ${order} LIMIT ? OFFSET ?`,
      )
      .all(profileId, ...terms, take, skip) as unknown as HistoryEntry[]
    return page.map((row) => ({ ...row }))
  }

  // Both indexes include reloads, so their scores are upper bounds.
  // Stop as soon as the last retained result beats all remaining bounds.
  // Ordinarily this reads exactly 'take' rows, even in a large Profile.
  const sql = `SELECT ${columns},${upper} AS ceiling ${from} ORDER BY ${order}`
  const rows = db.prepare(sql).iterate(profileId, ...terms) as unknown as Iterable<
    HistoryEntry & { ceiling: number }
  >
  const selected: HistoryEntry[] = []
  const scores: number[] = []
  for (const { ceiling, ...entry } of rows) {
    const value = entry.visits * visitWeight + entry.lastVisit / dayMs
    if (scores.length < take || value > scores[take - 1]) {
      let at = scores.length
      while (at && scores[at - 1] < value) at--
      scores.splice(at, 0, value)
      selected.splice(at, 0, entry)
      if (scores.length > take) {
        scores.pop()
        selected.pop()
      }
    }
    if (scores.length === take && scores[take - 1] >= ceiling) break
  }
  return selected
}
