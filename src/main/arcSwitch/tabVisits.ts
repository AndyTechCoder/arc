import { pinReviewSize, type PinVisitReview } from '../../shared/arcSwitch'
import type { PageHistory } from '../../shared/bridge'
import { uid } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import { navigationSnapshot } from '../navigation'
import { fromTables } from './chromium'
import { MB } from './files'
import type { TabTarget } from './tabBindings'

interface Visit {
  id: number
  time: number
  from: number
  transition: number
  url: string
  title: string
}
type Stack = Visit[]
type VisitTitle = (url: string, time: number) => string | undefined

// Chromium stores signed PageTransition values. Some exporters write
// the same 32 bits unsigned. Reject wider numbers before bitwise coercion.
function transitionBits(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff
  )
}
const serverRedirect = 0x80000000
const forwardBack = 0x01000000

// Only replay recorded relationships. Missing links, unsupported entries
// and uncertain transitions cut the chain. Never guess based on a domain,
// a title or a visit to a matching address in another tab.
function navigation(rows: Stack): PageHistory {
  const entries: PageHistory['entries'] = []
  let index = -1
  let previous: Visit | undefined
  for (const visit of rows.toReversed()) {
    const { url, title, transition, from } = visit
    const reset = () => {
      entries.length = 0
      index = -1
    }
    const last = previous
    previous = visit
    if (!url || (last && last.time > visit.time)) reset()
    if (!url) continue
    if (transition & forwardBack) {
      // A history traversal can skip entries and has no ordinary referrer.
      // Repeated URLs do not identify which occurrence was selected.
      const match = entries.findIndex((entry) => entry.url === url)
      if (match >= 0 && match === entries.findLastIndex((entry) => entry.url === url)) {
        index = match
        continue
      }
      reset()
    } else if ((transition & 0xff) === 8 && entries[index]?.url === url) {
      continue
    } else if (!last || !from || from !== last.id) reset()
    entries.splice(++index, Infinity, { url, title })
  }
  return { entries, index }
}

export interface PinVisit {
  id: string
  name: string
  location: string
  time: number
  stack: PageHistory
}

// A pin records where Reset should take you. Only offer a different
// current page if this exact pin occurs once in Back, with every page
// from that point onward on its own origin. Never guess from a host.
function pinVisit(
  { entries, index }: PageHistory,
  target: TabTarget,
  time: number,
): PinVisit | undefined {
  const { pin, address } = target
  if (!pin || index < 1) return
  const start = entries.findIndex((entry) => entry.url === address)
  if (start < 0 || start >= index || entries.findLastIndex((entry) => entry.url === address) !== start)
    return
  const origin = webURL(address)?.origin
  const trip = entries.slice(start)
  if (!origin || trip.some((entry) => webURL(entry.url)?.origin !== origin)) return
  const stack = navigationSnapshot({ entries: trip, index: index - start }, entries[index].url)
  // The saved address must still be reachable after applying disk limits.
  if (!stack || stack.entries[0].url !== address) return
  return { id: uid(), ...pin, time, stack }
}

// The normal preview is count-only. Release at most one page of labels
// and endpoints to the owning switch dialog on explicit review.
export function reviewPinVisits(pins: Map<string, PinVisit>, offset: number): PinVisitReview[] {
  const rows: PinVisitReview[] = []
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= pins.size) return rows
  let position = 0
  for (const { id, name, location, time, stack } of pins.values()) {
    if (position++ < offset) continue
    rows.push({
      id,
      name,
      location,
      time,
      saved: stack.entries[0].url,
      current: stack.entries[stack.index].url,
      back: stack.index,
      forward: stack.entries.length - 1 - stack.index,
    })
    if (rows.length === pinReviewSize) break
  }
  return rows
}

// Membership must be verified against the exact visits accepted during
// History preview. No Chromium session files, page state, form inputs,
// request bodies, cookies or authentication data are needed.
export function readTabVisits(
  path: string,
  targets: Map<number, TabTarget>,
  visitTitle: VisitTitle,
  pinVisits: Map<string, PinVisit>,
) {
  if (!targets.size) return
  return fromTables(
    path,
    {
      context_annotations: ['visit_id', 'window_id', 'tab_id'],
      visits: ['id', 'from_visit', 'visit_time', 'url', 'transition'],
      urls: ['id', 'url', 'hidden'],
    },
    (db, has) => {
      const response = has('context_annotations', 'response_code') ? 'response_code' : '0'
      const local = has('visits', 'originator_cache_guid')
        ? " AND (v.originator_cache_guid IS NULL OR v.originator_cache_guid='')"
        : ''
      const lookup = db.prepare(
        'SELECT v.visit_time/1000 - 11644473600000 AS stamp, v.transition AS kind, v.from_visit AS prior, ' +
          'substr(u.url,1,8193) AS address FROM main.visits AS v NOT INDEXED CROSS JOIN main.urls AS u NOT INDEXED ' +
          'WHERE v.id=? AND u.id=v.url AND u.hidden=0' +
          local,
      )
      // Chromium records server redirects as a run of visits, all at the
      // same microsecond. Only the destination has tab context. Check
      // equality inside SQLite (a Chromium time cannot fit a JS integer).
      // The intermediate addresses and titles are never read.
      const hop = db.prepare(
        'SELECT v.transition AS kind, v.from_visit AS prior FROM main.visits AS v NOT INDEXED ' +
          'CROSS JOIN main.urls AS u NOT INDEXED ' +
          'LEFT JOIN main.context_annotations AS a NOT INDEXED ON a.visit_id=v.id ' +
          // Name the tab column too. With just the INTEGER PRIMARY KEY,
          // SQLite requests whole-table access from the column authorizer.
          'WHERE v.id=? AND v.url=u.id AND u.hidden=0 AND a.visit_id IS NULL AND a.tab_id IS NULL ' +
          'AND v.visit_time=(SELECT visit_time FROM main.visits NOT INDEXED WHERE id=?)' +
          local,
      )
      let inspected = 0
      function beforeRedirect(id: number, kind: number, from: number) {
        const start = 0x10000000
        const end = 0x20000000
        const qualifiers = kind & 0x0fffffff
        if ((kind | 0) !== (serverRedirect | end | qualifiers) || kind & forwardBack) return
        let child = id
        for (let count = 0; count < 20; count++) {
          if (from <= 0 || from >= child || ++inspected > 100_000) return
          const row = hop.get(from, id)
          if (
            !row ||
            !transitionBits(row.kind) ||
            typeof row.prior !== 'number' ||
            !Number.isSafeInteger(row.prior) ||
            row.prior < 0 ||
            row.prior >= from
          )
            return
          if (row.kind === (start | qualifiers)) return row.prior
          if ((row.kind | 0) !== (serverRedirect | qualifiers)) return
          child = from
          from = row.prior
        }
        return undefined
      }
      // Keep unrelated visits in SQLite when only a few tabs are open.
      // Use one bounded scan instead for very large workspaces.
      const ids = targets.size <= 900 ? Array.from(targets.keys()) : []
      const only = ids.length ? 'WHERE tab_id IN (' + ids.map(() => '?').join(',') + ') ' : ''
      const query = db.prepare(
        'SELECT visit_id,window_id,tab_id,' +
          response +
          ' AS status FROM main.context_annotations NOT INDEXED ' +
          only +
          'ORDER BY visit_id DESC LIMIT 2000000',
      )
      const stacks = new Map<number, { window: number; visits: Stack }>()
      let bytes = 0
      for (const row of query.iterate(...ids)) {
        const tab = row.tab_id
        const window = row.window_id
        if (typeof tab !== 'number' || !targets.has(tab)) continue
        const stack = stacks.get(tab)
        if (stack && (stack.visits.length >= 96 || window !== stack.window)) {
          if (window !== stack.window) stack.window = -1
          continue
        }
        if (++inspected > 100_000 || bytes > 16 * MB) break
        const id = row.visit_id
        if (
          typeof window !== 'number' ||
          !Number.isSafeInteger(window) ||
          window <= 0 ||
          typeof id !== 'number' ||
          !Number.isSafeInteger(id) ||
          id <= 0
        ) {
          stacks.set(tab, { window: -1, visits: stack?.visits ?? [] })
          continue
        }
        const visits = stack?.visits ?? []
        if (!stack) stacks.set(tab, { window, visits })
        const { stamp, kind, prior, address } = lookup.get(id) ?? {}
        const gap = { id, time: 0, from: 0, transition: 0, url: '', title: '' }
        if (
          !transitionBits(kind) ||
          typeof stamp !== 'number' ||
          !Number.isSafeInteger(stamp) ||
          typeof prior !== 'number' ||
          !Number.isSafeInteger(prior) ||
          typeof address !== 'string' ||
          address.length > 8192 ||
          /[\x00-\x1f\x7f]/.test(address) ||
          typeof row.status !== 'number' ||
          (row.status !== 0 && (row.status < 200 || row.status >= 300)) ||
          // Omit subframes, form submissions, blocked loads and client redirects.
          ![0, 1, 2, 5, 6, 8, 9, 10].includes(kind & 0xff) ||
          kind & 0x40800000
        ) {
          visits.push(gap)
          continue
        }
        const url = webURL(address)?.href
        const title = url && visitTitle(url, stamp)
        const from = kind & serverRedirect ? beforeRedirect(id, kind, prior) : prior
        if (!url || !title || from === undefined) {
          visits.push(gap)
          continue
        }
        bytes += 2 * (url.length + title.length)
        visits.push({ id, time: stamp, from, transition: kind, url, title })
      }
      const result = new Map<string, PageHistory>()
      for (const [tab, { visits, window }] of stacks) {
        if (window === -1) continue
        const target = targets.get(tab)!
        const history = navigation(visits)
        const stack = navigationSnapshot(history, target.address)
        if (stack) result.set(target.item, stack)
        else if (target.pin) {
          const candidate = pinVisit(history, target, visits[0].time)
          if (candidate) pinVisits.set(target.item, candidate)
        }
      }
      return result
    },
    { context_annotations: ['response_code'], visits: ['originator_cache_guid'] },
    { context_annotations: 'visit_id', visits: 'id', urls: 'id' },
  )
}
