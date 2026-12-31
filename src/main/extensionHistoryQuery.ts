import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { typedCountSQL, urlCountSQL } from './visitCounts'
import { visitKind } from '../shared/historyImport'
import { webURL } from '../shared/webURL'

type HistoryItem = chrome.history.HistoryItem
export type VisitItem = chrome.history.VisitItem & { isLocal: boolean }
export type HistoryAnswer = HistoryItem[] | VisitItem[]
export type HistoryRequest = { profile: string } & (
  | { op: 'search'; words: string[]; start: number; end?: number; limit: number }
  | { op: 'visits'; url: string }
)

function timestamp(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 8.64e15)
    throw Error('Invalid history time.')
  return Math.ceil(value)
}

function historyURL(value: unknown) {
  const address = (value as chrome.history.Url)?.url
  const site = typeof address === 'string' && address.length <= 16384 && webURL(address)
  if (!site || site.href.length > 16384) throw Error('Expected a web address.')
  return site.href
}

export type HistoryOperation = 'addUrl' | 'deleteUrl' | 'deleteRange' | 'deleteAll'

export function historyEdit(op: HistoryOperation, details: unknown) {
  if (op === 'deleteAll') {
    if (details !== undefined) throw Error('Unexpected history options.')
    return { op } as const
  }
  if (op === 'deleteRange') {
    const range = details as chrome.history.Range
    const start = timestamp(range?.startTime),
      end = timestamp(range?.endTime)
    if (start >= end) throw Error('Invalid history range.')
    return { op, start, end } as const
  }
  const url = historyURL(details)
  return { op, url } as const
}

export function historyRequest(
  profile: string,
  op: HistoryRequest['op'],
  value: unknown,
  now = Date.now(),
): HistoryRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Missing history details.')
  if (op === 'visits') return { profile, op, url: historyURL(value) }
  const { text, startTime, endTime, maxResults = 100 } = value as chrome.history.HistoryQuery
  if (typeof text !== 'string' || text.length > 2048) throw Error('Invalid search text.')
  const words = text.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (words.length > 32) throw Error('Too many search terms.')
  if (!Number.isSafeInteger(maxResults) || maxResults < 0) throw Error('Invalid history limit.')
  return {
    profile,
    op,
    words,
    start: startTime === undefined ? now - 86400000 : timestamp(startTime),
    end: endTime === undefined ? undefined : timestamp(endTime),
    limit: Math.min(10000, maxResults || 10000),
  }
}

// Never disclose a global SQLite row number (including the activity of
// other Profiles). IDs survive restarts, retitling, imports and VACUUM.
function decimalId(input: string) {
  return String(createHash('sha256').update(input).digest().readBigUInt64BE() & 0x7fffffffffffffffn)
}
function pageId(profile: string, url: string) {
  return decimalId(JSON.stringify([profile, url]))
}

const fields = `h.url, coalesce(h.title,'') title, h.lastVisit lastVisitTime,
  ${urlCountSQL('h')} visitCount,
  ${typedCountSQL('h')} typedCount`

function item(profile: string, row: Record<string, unknown>): HistoryItem | undefined {
  const { url, title, visitCount, lastVisitTime, typedCount } = row
  if (typeof url !== 'string' || url.length > 16384 || !webURL(url)) return
  return {
    id: pageId(profile, url),
    url,
    title: String(title).slice(0, 4096),
    lastVisitTime: Number(lastVisitTime),
    visitCount: Number(visitCount),
    typedCount: Number(typedCount),
  }
}

export function visitedPage(db: DatabaseSync, profile: string, url: string) {
  const row = db
    .prepare('SELECT ' + fields + ' FROM history h WHERE h.profile=? AND h.url=?')
    .get(profile, url)
  return row && item(profile, row)
}

export function historyAnswer(db: DatabaseSync, args: HistoryRequest): HistoryAnswer {
  const { profile } = args
  if (args.op === 'visits') {
    const id = pageId(profile, args.url)
    const result: VisitItem[] = []
    // Only one timestamp survived in legacy per-URL rows. Do not invent
    // extra times or a referring page that the browser didn't record.
    const visits = db.prepare(`SELECT l.visited, t.kind, r.visited AS remote, f.fromURL, f.fromTime
      FROM visitLog l LEFT JOIN visitTypes t USING(profile,url,visited)
      LEFT JOIN remoteVisits r USING(profile,url,visited)
      LEFT JOIN visitReferrals f USING(profile,url,visited)
      WHERE l.profile=? AND l.url=? ORDER BY l.visited LIMIT 50000`)
    for (const { visited, kind, remote, fromURL, fromTime } of visits.iterate(profile, args.url)) {
      const visitTime = Number(visited)
      result.push({
        id,
        visitId: decimalId(id + ':' + visitTime),
        visitTime,
        transition: visitKind(kind) ?? 'link',
        referringVisitId:
          typeof fromURL === 'string' && typeof fromTime === 'number'
            ? decimalId(pageId(profile, fromURL) + ':' + fromTime)
            : '0',
        isLocal: remote === null,
      })
    }
    return result
  }

  const { words, start, end, limit } = args
  if (end !== undefined && end <= start) return []
  // The fast path can use the completion table's date index. A historic
  // interval orders by the latest visit INSIDE it but Chrome reports the
  // URL's current title and lifetime counts on the HistoryItem.
  const text = words
    .map((word) => {
      // SQLite's built-in lower handles ASCII only. Use the same Unicode
      // conversion as the History page for words outside that range.
      const lower = /[^\x00-\x7f]/.test(word) ? 'history_lower' : 'lower'
      return 'AND instr(' + lower + "(coalesce(h.title,'') || ' ' || h.url),?) > 0"
    })
    .join(' ')
  const query =
    end === undefined
      ? 'SELECT ' +
        fields +
        ' FROM history h WHERE h.profile=? AND h.lastVisit>=? ' +
        text +
        ' ORDER BY h.lastVisit DESC LIMIT ?'
      : `SELECT ` +
        fields +
        ` FROM (
        SELECT profile,url,max(visited) recent FROM visitLog
        WHERE profile=? AND visited>=? AND visited<? GROUP BY profile,url
      ) v JOIN history h USING(profile,url) WHERE 1 ` +
        text +
        ' ORDER BY v.recent DESC LIMIT ?'
  const params = end === undefined ? [profile, start] : [profile, start, end]
  const result: HistoryItem[] = []
  let bytes = 0
  for (const row of db.prepare(query).iterate(...params, ...words, limit)) {
    const entry = item(profile, row)
    if (!entry) continue
    bytes += 2 * (entry.url!.length + entry.title!.length)
    if (bytes > 8 * 1024 * 1024) break
    result.push(entry)
  }
  return result
}
