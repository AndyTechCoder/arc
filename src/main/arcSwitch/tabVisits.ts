import type { PageHistory } from '../../shared/bridge'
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

// Only replay recorded relationships. Missing links, unsupported entries
// and uncertain transitions cut the chain. Never guess based on a domain,
// a title or a visit to a matching address in another tab.
function navigation(rows: Stack, expected: string) {
  const entries: PageHistory['entries'] = []
  let index = -1
  let previous: Visit | undefined
  for (const visit of rows.reverse()) {
    const { url, title, transition, from } = visit
    const reset = () => {
      entries.length = 0
      index = -1
    }
    const last = previous
    previous = visit
    if (!url || (last && last.time > visit.time)) reset()
    if (!url) continue
    if (transition & 0x01000000) {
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
  return navigationSnapshot({ entries, index }, expected)
}

// Membership must be verified against the exact visits accepted during
// History preview. No Chromium session files, page state, form inputs,
// request bodies, cookies or authentication data are needed.
export function readTabVisits(path: string, targets: Map<number, TabTarget>, visitTitle: VisitTitle) {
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
      let inspected = 0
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
          typeof kind !== 'number' ||
          !Number.isInteger(kind) ||
          typeof stamp !== 'number' ||
          !Number.isSafeInteger(stamp) ||
          typeof prior !== 'number' ||
          !Number.isSafeInteger(prior) ||
          typeof address !== 'string' ||
          address.length > 8192 ||
          /[\x00-\x1f\x7f]/.test(address) ||
          typeof row.status !== 'number' ||
          (row.status !== 0 && (row.status < 200 || row.status >= 300)) ||
          // Omit subframes, form submissions, blocked loads and redirects.
          ![0, 1, 2, 5, 6, 8, 9, 10].includes(kind & 0xff) ||
          kind & 0xc0800000
        ) {
          visits.push(gap)
          continue
        }
        const url = webURL(address)?.href
        const title = url && visitTitle(url, stamp)
        if (!url || !title) {
          visits.push(gap)
          continue
        }
        bytes += 2 * (url.length + title.length)
        visits.push({ id, time: stamp, from: prior, transition: kind, url, title })
      }
      const result = new Map<string, PageHistory>()
      for (const [tab, { visits }] of stacks) {
        const target = targets.get(tab)!
        const stack = navigation(visits, target.address)
        if (stack) result.set(target.item, stack)
      }
      return result
    },
    { context_annotations: ['response_code'], visits: ['originator_cache_guid'] },
    { context_annotations: 'visit_id', visits: 'id', urls: 'id' },
  )
}
