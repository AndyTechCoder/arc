import type { WebContents } from 'electron'
import { webURL } from '../shared/webURL'
import type { VisitReferral } from '../shared/historyImport'

type Page = Pick<WebContents, 'getURL'>
type Position = { profile: string; url: string; time: number; target?: string; requestId?: number }
const latest = new WeakMap<Page, Position>()

// Use only the referrer Chromium actually supplied for a main-frame
// request. Never associate by tab order, the most recent History row,
// or an address supplied by site JavaScript. No request headers or
// referrer strings are retained.
export function matchVisitRequest(
  page: Page,
  profile: string,
  url: string,
  referrer: string,
  requestId?: number,
) {
  const prior = latest.get(page)
  if (!prior) return
  delete prior.target
  // Chromium uses the same request ID for each hop. A redirect's
  // immediate parent was filtered out of History, so leave it unlinked.
  if (requestId !== undefined && prior.requestId === requestId) return
  prior.requestId = requestId
  if (prior.profile !== profile || !referrer || prior.url !== page.getURL()) return
  const source = webURL(prior.url)
  const sent = webURL(referrer)
  if (!source || !sent || sent.origin !== source.origin) return
  // A cross-origin link can send only the origin. As in Chromium's
  // HistoryTabHelper, expand it only against this page's previous URL.
  source.hash = ''
  if (sent.href !== source.href && sent.href !== source.origin + '/') return
  const destination = webURL(url)
  if (!destination) return
  destination.hash = ''
  prior.target = destination.href
}

export function recordVisitPosition(
  page: Page,
  profile: string,
  url: string,
  time: number,
): VisitReferral | undefined {
  const prior = latest.get(page)
  latest.delete(page)
  const destination = webURL(url)
  if (!destination || destination.href !== page.getURL()) return
  latest.set(page, { profile, url, time })
  destination.hash = ''
  if (prior?.profile !== profile || prior.target !== destination.href || prior.time >= time) return
  return { url, time, fromURL: prior.url, fromTime: prior.time }
}
