import { net } from 'electron'
import type { WindowContext } from './windows'
import {
  parsePull,
  readDetails,
  readChecks,
  type PullDetails,
  feedKey,
  parseSearch,
  searches,
  uniquePulls,
  validFeed,
} from '../shared/pulls'
import type { GitHubFeed, PullRequest } from '../shared/types'
import { locate, spaceById } from '../shared/workspace'

type FeedResult = { pulls: PullRequest[]; error?: string }
const cache = new Map<string, { time: number; result: Promise<FeedResult> }>()

async function load(feed: GitHubFeed): Promise<FeedResult> {
  const requests = searches(feed)
  const rows: PullRequest[] = []
  try {
    for (const { url, review } of requests) {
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
    return { pulls: uniquePulls(rows) }
  } catch {
    return { pulls: [], error: 'Couldn’t refresh pull requests. The last list has been kept.' }
  }
}

// Look up the explicitly configured folder here. A renderer cannot name
// arbitrary hosts, paths, or request parameters, or provide credentials.
export async function pulls(
  ctx: WindowContext,
  { id, refresh }: { id: string; refresh?: boolean },
): Promise<FeedResult> {
  const data = ctx.store.data
  const folder = data.items[id]
  const pos = locate(data, id)
  const feed = folder?.kind === 'folder' && folder.github
  if (ctx.options.mode !== 'browser' || !pos || !feed || !validFeed(feed))
    throw Error('Invalid live folder')
  const key = spaceById(data, pos.spaceId).profileId + ':' + feedKey(feed)
  const now = Date.now()
  for (const [name, slot] of cache) if (now - slot.time >= 240_000) cache.delete(name)
  const last = cache.get(key)
  if (last && (!refresh || now - last.time < 12_000)) return last.result
  const result = load(feed)
  cache.set(key, { time: now, result })
  return result
}

const snapshots = new Map<string, { at: number; result: Promise<PullDetails | null> }>()
async function inspect(repo: string, num: number) {
  const base = 'https://api.github.com/repos/' + repo
  async function read(path: string) {
    const response = await net.fetch(base + path, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    })
    return response.ok ? await response.json() : undefined
  }
  const data = readDetails(await read('/pulls/' + num))
  if (!data) return null
  const { sha, details } = data
  if (details.state === 'open' || details.state === 'draft')
    details.checks = readChecks(
      await read('/commits/' + sha + '/check-runs?per_page=100').catch(() => undefined),
    )
  return details
}

export async function pullDetails(ctx: WindowContext, id: string) {
  const data = ctx.store.data
  const item = data.items[id]
  const pull = item?.kind === 'tab' && item.pull
  const owner = pull && data.items[pull.managedBy]
  if (
    ctx.options.mode !== 'browser' ||
    !pull ||
    !owner ||
    owner.kind !== 'folder' ||
    !owner.github ||
    !owner.children.includes(id)
  )
    return null
  const link = parsePull(pull.url)
  if (!link || link.repo !== pull.repo || link.number !== pull.number) return null
  const key = owner.id + ':' + link.url
  const now = Date.now()
  for (const [k, item] of snapshots) if (now - item.at >= 120_000) snapshots.delete(k)
  const cached = snapshots.get(key)
  if (cached) return cached.result
  const result = inspect(link.repo, link.number).catch(() => null)
  snapshots.set(key, { at: now, result })
  return result
}
