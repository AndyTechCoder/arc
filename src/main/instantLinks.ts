import { canUseMax } from './maxPolicy'
import type { Session } from 'electron'
import type { ID, Bookmark, SearchEngine } from '../shared/types'
import { ENGINES, searchProvider, searchURL } from '../shared/urls'
import { limitedBody } from '../shared/linkMetadata'
import { instantPlan, type InstantResults } from '../shared/instantLinks'
import type { Requests } from '../shared/bridge'
import type { WindowContext } from './windows'
import { profileSession } from './sessions'
import { onDevice } from './localModel'
import { organicResults } from './searchResults'

const pending = new WeakMap<WindowContext, { ticket: ID; cancel: AbortController }>()
export function stopInstant(ctx: WindowContext, ticket?: ID) {
  const prior = pending.get(ctx)
  if (prior && (ticket === undefined || prior.ticket === ticket)) {
    pending.delete(ctx)
    prior.cancel.abort()
  }
}

async function search(
  session: Session,
  engine: SearchEngine,
  query: string,
  count: number,
  signal: AbortSignal,
) {
  const template = engine === 'DuckDuckGo' ? 'https://html.duckduckgo.com/html/?q=%s' : ENGINES[engine]
  const address = template.replace('%s', encodeURIComponent(query))
  try {
    const response = await session.fetch(address, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'text/html,application/xhtml+xml' },
    })
    if (
      response.status !== 200 ||
      !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') ?? '')
    ) {
      void response.body?.cancel().catch(() => {})
      return []
    }
    const data = await limitedBody(response, 1_300_000, true)
    if (data && !signal.aborted)
      return organicResults(engine, address, new TextDecoder().decode(data), count)
  } catch {
    /* Unreadable results can still open as a normal browser search. */
  }
  return []
}

export async function instantLinks(
  ctx: WindowContext,
  { query, ticket, profileId, spaceId }: Requests['instantLinks'][0],
): Promise<InstantResults | undefined> {
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (
    !profile ||
    ctx.options.mode !== 'browser' ||
    !query.trim() ||
    query.length > 1024 ||
    !canUseMax(ctx, 'instantLinks')
  )
    return
  const provider = searchProvider(profile)
  if (!provider) return
  const cancel = new AbortController()
  pending.get(ctx)?.cancel.abort()
  pending.set(ctx, { ticket, cancel })
  const valid = () =>
    !cancel.signal.aborted &&
    !ctx.window.isDestroyed() &&
    canUseMax(ctx, 'instantLinks') &&
    ctx.store.data.spaces.some((s) => s.id === spaceId && s.profileId === profileId) &&
    ctx.store.data.profiles.some(
      (p) =>
        p.id === profileId &&
        p.engine === profile.engine &&
        p.defaultSearchId === profile.defaultSearchId &&
        searchProvider(p)?.template === provider.template,
    )
  function abort() {
    cancel.abort()
  }
  ctx.window.once('closed', abort)
  try {
    if (!valid()) return
    const { title, format, searches } = instantPlan(query, await onDevice('searches', { query }, valid))
    if (!valid() || !searches.length) return
    const session = profileSession(ctx, profileId)
    const links: Bookmark[] = []
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(45000)])
    for (const { query: phrase, count } of searches) {
      if (!valid()) return
      const standard = searchURL(phrase, profile)
      if (!standard) return
      let results: Bookmark[] = []
      if (
        provider.site === undefined &&
        !signal.aborted &&
        profile.engine !== 'Yahoo' &&
        profile.engine !== 'Kagi' &&
        profile.engine !== 'Perplexity'
      ) {
        results = await search(session, profile.engine, phrase, count, signal)
        if (!results.length && profile.engine === 'Google' && !signal.aborted && valid())
          results = await search(session, 'Bing', phrase, count, signal)
      }
      if (!valid()) return
      if (!results.length) results = [{ title: phrase, url: standard }]
      for (const result of results)
        if (!links.some((link) => link.url === result.url)) links.push(result)
    }
    return { title, format, links }
  } finally {
    ctx.window.removeListener('closed', abort)
    stopInstant(ctx, ticket)
  }
}
