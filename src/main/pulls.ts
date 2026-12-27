import { net } from 'electron'
import type { WindowContext } from './windows'
import {
  parsePull,
  readDetails,
  readChecks,
  incompleteChecks,
  readReviews,
  type PullDetails,
  feedKey,
  parseSearch,
  searches,
  uniquePulls,
  validFeed,
} from '../shared/pulls'
import type { GitHubFeed, PullRequest } from '../shared/types'
import { locate, spaceById } from '../shared/workspace'

type FeedResult = { pulls: PullRequest[]; error?: string; fetched?: number }
const offline = 'Couldn’t refresh pull requests. The last list has been kept.'
const cache = new Map<string, { time: number; result: Promise<FeedResult>; retry?: true }>()

async function load(feed: GitHubFeed, stillEnabled: () => boolean): Promise<FeedResult> {
  const requests = searches(feed)
  const rows: PullRequest[] = []
  try {
    for (const { url, review } of requests) {
      if (!stillEnabled()) return { pulls: [], error: 'Live Folder settings changed.' }
      const response = await net.fetch(url, {
        headers: { Accept: 'application/vnd.github+json' },
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      })
      if (response.status === 403 || response.status === 429)
        return { pulls: [], error: 'GitHub’s request limit was reached. Try again in a few minutes.' }
      if (response.status === 422)
        return {
          pulls: [],
          error: 'Check the GitHub username and filters. Only public results are available.',
        }
      if (!response.ok) throw Error('Unavailable')
      rows.push(...parseSearch(await response.json(), review, feed))
    }
    return { pulls: uniquePulls(rows), fetched: Date.now() }
  } catch {
    return { pulls: [], error: offline }
  }
}

// Look up the explicitly configured folder here. A renderer cannot name
// arbitrary hosts, paths, or request parameters, or provide credentials.
function activeFeed(ctx: WindowContext, id: string) {
  const data = ctx.store.data
  const folder = data.items[id]
  const pos = locate(data, id)
  const feed = folder?.kind === 'folder' && folder.github
  if (ctx.options.mode !== 'browser' || !pos || !feed || !validFeed(feed)) return null
  const key = spaceById(data, pos.spaceId).profileId + ':' + feedKey(feed)
  return { feed, key }
}
export async function pulls(
  ctx: WindowContext,
  { id, refresh }: { id: string; refresh?: boolean },
): Promise<FeedResult> {
  const active = activeFeed(ctx, id)
  if (!active) throw Error('Invalid live folder')
  const { key, feed } = active
  const now = Date.now()
  for (const [name, slot] of cache) if (now - slot.time >= 240_000) cache.delete(name)
  const last = cache.get(key)
  const stillEnabled = () => activeFeed(ctx, id)?.key === key
  // Coalesce successes and rate limits across windows. After a network
  // failure a deliberate click on the warning must retry immediately.
  const cached = last && (!refresh || (!last.retry && now - last.time < 12_000))
  const result = cached ? last.result : load(feed, stillEnabled)
  if (!cached) cache.set(key, { time: now, result })
  const reply = await result
  // Recheck even the last request and coalesced reads. Settings can
  // change or move to another Profile while the HTTP response is in flight.
  if (!stillEnabled() || cache.get(key)?.result !== result) {
    if (!cached && cache.get(key)?.result === result) cache.delete(key)
    return { pulls: [], error: 'Live Folder settings changed.' }
  }
  const slot = cache.get(key)
  if (slot && reply.error === offline) slot.retry = true
  return reply
}

const snapshots = new Map<string, { at: number; result: Promise<PullDetails | null> }>()
async function inspect(repo: string, num: number, stillEnabled: () => boolean) {
  const base = 'https://api.github.com/repos/' + repo
  async function read(path: string) {
    const response = await net.fetch(base + path, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    })
    if (!response.ok) return
    return {
      body: (await response.json()) as unknown,
      more: /rel="next"/.test(response.headers.get('Link') ?? ''),
    }
  }
  const data = readDetails((await read('/pulls/' + num))?.body)
  // A folder can have been disconnected between the initial hover and the
  // reply. Recheck it before sending further requests for checks and reviews.
  if (!data || !stillEnabled()) return null
  const { sha, details } = data
  if (details.state === 'open' || details.state === 'draft') {
    const [checks, reviews] = await Promise.all([
      read('/commits/' + sha + '/check-runs?per_page=100').catch(() => undefined),
      read('/pulls/' + num + '/reviews?per_page=100').catch(() => undefined),
    ])
    details.checks = readChecks(checks?.body)
    details.moreChecks = checks?.more || incompleteChecks(checks?.body)
    // The first page of a long review history can be obsolete. Link to
    // the full timeline in that case. Never follow API pagination URLs.
    details.moreReviews = reviews?.more
    details.reviews = readReviews(reviews?.more ? undefined : reviews?.body, details.reviews)
  }
  return details
}

function activePull(ctx: WindowContext, id: string) {
  const data = ctx.store.data
  const item = data.items[id]
  const pull = item?.kind === 'tab' && item.pull
  const owner = pull && data.items[pull.managedBy]
  if (
    ctx.options.mode !== 'browser' ||
    !data.settings.folderPreview ||
    !pull ||
    !owner ||
    owner.kind !== 'folder' ||
    !owner.github ||
    !validFeed(owner.github) ||
    !owner.children.includes(id)
  )
    return null
  const link = parsePull(pull.url)
  if (!link || link.repo !== pull.repo || link.number !== pull.number) return null
  if (owner.github.repo && link.repo.toLowerCase() !== owner.github.repo.toLowerCase()) return null
  const feed = activeFeed(ctx, owner.id)
  if (!feed) return null
  const key = [owner.id, feed.key, link.url, pull.updated].join(':')
  return { key, link }
}
export async function pullDetails(ctx: WindowContext, id: string) {
  const active = activePull(ctx, id)
  if (!active) return null
  const { key, link } = active
  const now = Date.now()
  for (const [k, item] of snapshots) if (now - item.at >= 120_000) snapshots.delete(k)
  const cached = snapshots.get(key)
  const stillEnabled = () => activePull(ctx, id)?.key === key
  const result = cached?.result ?? inspect(link.repo, link.number, stillEnabled).catch(() => null)
  if (!cached) snapshots.set(key, { at: now, result })
  const reply = await result
  if (!stillEnabled() || snapshots.get(key)?.result !== result) {
    if (!cached && snapshots.get(key)?.result === result) snapshots.delete(key)
    return null
  }
  return reply
}
