import { hostOf } from './urls'
import type { HistoryEntry, ID } from './types'

export interface VisitRange {
  url: string
  firstVisit: number
  lastVisit: number
}
export interface Visit extends HistoryEntry {
  firstVisit: number
}
export interface HistoryPageQuery {
  profileId: ID
  query?: string
  site?: string
  limit?: number
  offset?: number
}
export interface HistoryPageResults {
  entries: Visit[]
  total: number
}

// Arc's bundled History sends host:<domain> through the same query field
// as free text. Only the first nonempty host token gets special treatment.
export function historyFilter(query: string) {
  let domain = ''
  const words: string[] = []
  for (const token of query.trim().split(/\s+/)) {
    if (!domain && token.startsWith('host:')) domain = token.slice(5)
    else if (token) words.push(token)
  }
  const text = words.join(' ')
  return { domain: domain.toLowerCase(), text, label: text || domain }
}

// An address can appear on multiple days. Keep the selection attached to
// its original row when the tab receives a new visit from another window.
export function visitKey(row: VisitRange) {
  return row.firstVisit + ':' + row.url
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

export function visitTime(visit: Visit, search: boolean) {
  return (search ? short : clock).format(visit.lastVisit)
}

function dayLabel(time: number, now: Date) {
  const date = new Date(time)
  const day = new Date(now)
  const today = date.toDateString() === day.toDateString()
  day.setDate(day.getDate() - 1)
  const yesterday = date.toDateString() === day.toDateString()
  const prefix = today ? 'Today - ' : yesterday ? 'Yesterday - ' : ''
  return prefix + dateFormat.format(time)
}

export function visitGroups(
  entries: Visit[],
  bySite: boolean,
  query: string,
  total: number,
  now = new Date(),
) {
  const title = query
    ? 'Found ' + total + ' search ' + (total === 1 ? 'result' : 'results') + " for '" + query + "'"
    : ''
  const groups = new Map<string, Visit[]>()
  for (const row of entries) {
    const label = bySite ? hostOf(row.url) : title || dayLabel(row.lastVisit, now)
    const group = groups.get(label)
    if (group) group.push(row)
    else groups.set(label, [row])
  }
  return Array.from(groups, ([label, rows]) => ({ label, rows }))
}

export function toggleVisits(selected: Set<string>, rows: Visit[], key: string, anchor?: string) {
  const result = new Set(selected)
  const target = rows.findIndex((item) => visitKey(item) === key)
  if (target < 0) return result
  const source = anchor ? rows.findIndex((item) => visitKey(item) === anchor) : -1
  const first = source < 0 ? target : Math.min(target, source)
  for (let i = first; i <= Math.max(target, source); i++) {
    const id = visitKey(rows[i])
    if (selected.has(key)) result.delete(id)
    else result.add(id)
  }
  return result
}
