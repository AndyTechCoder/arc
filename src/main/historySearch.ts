import type { DatabaseSync } from 'node:sqlite'
import type { HistoryRequest, HistoryAnswer } from './extensionHistoryQuery'
import type { TopSitesRequest, TopSitesAnswer } from './topSites'
import type { Requests } from '../shared/bridge'
import type { HistoryEntry } from '../shared/types'

export type APIQuery = HistoryRequest | TopSitesRequest
export type APIResult = HistoryAnswer | TopSitesAnswer
export type SearchQuery = Requests['history'][0]
export type SearchTask = { id: number } & (
  { api?: false; args: SearchQuery } | { api: true; args: APIQuery }
)
export type SearchReply = { id: number } & (
  { api?: false; entries: HistoryEntry[] } | { api: true; entries: APIResult }
)

const rank = 'visits * 0.2 + lastVisit / 86400000.0'
const text = "lower(coalesce(title,'') || ' ' || url)"

// Keep the folded text and ranking expression in the same index. SQLite
// can reject a row without touching its favicon or sorting the full set.
// The index is maintained in the same transaction as a visit or deletion.
export function prepareSearch(db: DatabaseSync) {
  db.exec(`CREATE INDEX IF NOT EXISTS history_rank ON history(profile,(${rank}) DESC,${text})`)
}

export function historySearch(
  db: DatabaseSync,
  { profileId, query = '', limit = 100, offset = 0, ranked = false }: SearchQuery,
) {
  const words = query.trim() ? query.trim().split(/\s+/).slice(0, 8) : []
  const conditions = words.map(() => `AND instr(${text},lower(?))>0`).join(' ')
  return db
    .prepare(
      `SELECT url,title,favicon,lastVisit,visits FROM history
    WHERE profile=? ${conditions}
    ORDER BY ${ranked ? rank : 'lastVisit'} DESC LIMIT ? OFFSET ?`,
    )
    .all(
      profileId,
      ...words,
      Math.max(0, Math.min(500, limit)),
      Math.max(0, offset),
    ) as unknown as HistoryEntry[]
}
