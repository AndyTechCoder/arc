import type { VisitRange } from '../shared/visits'
import { stopHistoryWrites } from './historyImport'
import { clearNavigation } from './navigationGuest'
import { clearPreviews } from './previews'
import { broadcast, type WindowContext } from './windows'

type Deletion =
  | { url: string }
  | { rows: VisitRange[]; searchesOnly?: boolean }
  | { start: number; end: number }
  | { since?: number }

// Use the same removal path for History, Settings, the Command Bar and
// user-approved extension requests. A pending import or live navigation
// snapshot must not reintroduce a deleted URL.
export function forgetHistory(ctx: WindowContext, profile: string, request: Deletion) {
  stopHistoryWrites(ctx, profile)
  let urls: Set<string> | undefined
  if ('url' in request) {
    urls = new Set([request.url])
    ctx.library.removeHistory(profile, request.url)
  } else if ('rows' in request)
    urls = ctx.library.visits.forget(profile, request.rows, request.searchesOnly)
  else if ('start' in request) urls = ctx.library.visits.forgetRange(profile, request.start, request.end)
  else ctx.library.removeHistory(profile, undefined, request.since)
  if (urls && !('url' in request)) ctx.library.offers.forget(profile, urls)
  if (urls && !urls.size) return
  clearPreviews(ctx, profile, urls)
  clearNavigation(ctx, profile, urls)
  broadcast(ctx.store, 'historyChanged', profile)
}
