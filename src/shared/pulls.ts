import type { Folder, GitHubFeed, GitHubFilters, ID, PullRequest, Tab, Workspace } from './types'
import { forgetVisit } from './tabTimes'
import { locate, moveItems, openTab, tabById } from './workspace'

const userPattern = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i
const repoPattern = /^(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i
export function validGitHubAuthor(value: string) {
  return userPattern.test(value.replace(/\[bot\]$/, ''))
}
export function validScope(value: string) {
  const [user, repo, ...extra] = value.split('/')
  return !extra.length && userPattern.test(user) && !!repo && repoPattern.test(repo)
}
// Arc stores a three-bit option set, directly or under rawValue.
// These are suggestions for a disconnected folder, never permission to fetch.
export function arcPullFilters(mask: unknown): GitHubFilters | undefined {
  if (typeof mask !== 'number' || !Number.isInteger(mask) || mask < 0 || mask > 7) return
  return { authors: !!(mask & 1), reviews: !!(mask & 2), teamReviews: !!(mask & 4) }
}

export function wantsTeamReviews(feed: GitHubFeed) {
  // Folders created before separate team controls followed the review switch.
  return feed.teamReviews ?? (feed.reviews && !!feed.team)
}
// Choose one category at a time from the native folder menu. Never
// silently stop a feed or invent a team when no slug has been entered.
export function toggleFeedFilter(feed: GitHubFeed, choice: string): GitHubFeed | 'team' | undefined {
  const next = { ...feed, teamReviews: wantsTeamReviews(feed) }
  if (choice === 'authors' || choice === 'reviews') next[choice] = !next[choice]
  else if (choice === 'teamReviews') {
    if (!next.teamReviews && !next.team) return 'team'
    next.teamReviews = !next.teamReviews
    if (!next.teamReviews) delete next.team
  } else return
  return validFeed(next) ? next : undefined
}

export function validFeed(feed: GitHubFeed) {
  return (
    !!feed &&
    (feed.authors || feed.reviews || wantsTeamReviews(feed)) &&
    (!wantsTeamReviews(feed) || !!feed.team) &&
    userPattern.test(feed.login) &&
    (!feed.repo || validScope(feed.repo)) &&
    (!feed.team || validScope(feed.team))
  )
}

export function feedKey(feed: GitHubFeed) {
  return [feed.login, feed.repo, feed.team, feed.authors, feed.reviews, wantsTeamReviews(feed)]
    .join(':')
    .toLowerCase()
}

export function searches(feed: GitHubFeed) {
  if (!validFeed(feed)) return []
  const suffix = feed.repo ? ' repo:' + feed.repo : ''
  const filters = [
    ...(feed.authors ? ['author:' + feed.login] : []),
    ...(feed.reviews ? ['review-requested:' + feed.login] : []),
    ...(wantsTeamReviews(feed) && feed.team ? ['team-review-requested:' + feed.team] : []),
  ]
  return filters.map((filter) => {
    const url = new URL('https://api.github.com/search/issues')
    url.searchParams.set('q', 'is:pr is:open ' + filter + suffix)
    url.searchParams.set('sort', 'updated')
    url.searchParams.set('order', 'desc')
    url.searchParams.set('per_page', '100')
    return { url: url.href, review: !filter.startsWith('author:') }
  })
}

export function parsePull(link: string) {
  const url = URL.parse(link)
  if (url?.origin !== 'https://github.com' || url.username || url.password) return
  const match = /^\/([^/]+\/[^/]+)\/pull\/([1-9]\d{0,9})(?:\/(?:files|commits|checks))?\/?$/i.exec(
    url.pathname,
  )
  if (!match || !validScope(match[1])) return
  return {
    repo: match[1],
    number: Number(match[2]),
    url: url.origin + '/' + match[1] + '/pull/' + match[2],
  }
}
export function pullRoot(url: string) {
  const match = parsePull(url)
  if (!match || new URL(url).pathname.replace(/\/$/, '') !== new URL(match.url).pathname) return
  return match
}

// The create form and the resulting PR must belong to the same GitHub
// repository. Opening an existing pull, posting a comment or following a
// link from a comparison isn't a creation. Keep only the canonical PR URL.
export function createdPull(
  source: string,
  redirect: {
    url: string
    method: string
    resourceType: string
    statusCode: number
    initiatorOrigin?: string
    redirectURL: string
  },
) {
  if (
    redirect.method !== 'POST' ||
    (redirect.resourceType !== 'mainFrame' && redirect.resourceType !== 'xhr') ||
    redirect.initiatorOrigin !== 'https://github.com' ||
    ![302, 303].includes(redirect.statusCode)
  )
    return
  const to = pullRoot(redirect.redirectURL)
  if (!to) return
  const from = URL.parse(source)
  const form = URL.parse(redirect.url)
  for (const page of [from, form])
    if (!page || page.origin !== 'https://github.com' || page.username || page.password) return
  const repo = '/' + to.repo.toLowerCase() + '/'
  if (form?.pathname.toLowerCase() !== repo + 'pull/create') return
  const path = from?.pathname.toLowerCase()
  if (!path?.startsWith(repo) || !/^(?:compare|pull\/new)(?:\/|$)/.test(path.slice(repo.length))) return
  return to.url
}

export function acceptsOwnPull(folder: Folder, url: string) {
  const match = parsePull(url)
  const feed = folder.github
  if (!match || !feed?.authors) return false
  const repo = match.repo.toLowerCase()
  return (
    (!feed.repo || feed.repo.toLowerCase() === repo) &&
    !folder.hiddenRepositories?.some((hidden) => hidden.toLowerCase() === repo) &&
    !folder.hiddenPulls?.includes(match.url.toLowerCase())
  )
}

// Never infer ownership from the signed-in page. Reuse an existing Today
// tab only when the configured public search returned the exact author and
// PR. Preserve the Chromium guest, navigation history and selection.
export function adoptCreatedPull(data: Workspace, folderId: ID, rows: PullRequest[], tabId: ID) {
  const folder = data.items[folderId]
  const tab = tabById(data, tabId)
  if (
    folder?.kind !== 'folder' ||
    !folder.github ||
    !tab ||
    tab.pages.length !== 1 ||
    tab.sleeping ||
    tab.todayGroup ||
    tab.name ||
    tab.icon ||
    tab.originalPull ||
    tab.savedPull ||
    tab.pull ||
    tab.pages[0].home
  )
    return false
  const location = locate(data, tabId)
  if (location?.zone !== 'today' || location.spaceId !== locate(data, folderId)?.spaceId) return false
  const page = tab.pages[0]
  const link = pullRoot(page.url)
  if (!link || !acceptsOwnPull(folder, link.url)) return false
  const key = link.url.toLowerCase()
  const author = folder.github.login.toLowerCase()
  const row = rows.find((r) => r.url.toLowerCase() === key && r.author.toLowerCase() === author)
  if (
    !row ||
    folder.children.some((id) =>
      tabById(data, id)?.pages.some((p) => parsePull(p.home?.url ?? p.url)?.url.toLowerCase() === key),
    )
  )
    return false
  if (!moveItems(data, [tab.id], { spaceId: location.spaceId, zone: 'pinned', folderId }, false))
    return false
  tab.pull = { ...row, managedBy: folderId }
  page.home = { url: row.url, title: row.title, favicon: page.favicon }
  return true
}

export function sidebarPull(data: Workspace, tab: Tab | undefined, profileId: ID) {
  const pull = tab?.pull ?? tab?.savedPull
  if (!tab || !pull) return
  const saved = 'folderId' in pull
  const owner = data.items[saved ? pull.folderId : pull.managedBy]
  if (owner?.kind !== 'folder' || !owner.children.includes(tab.id)) return
  if (!saved) return owner.github ? pull : undefined
  if (
    !owner.pendingGitHub ||
    owner.github ||
    tab.pages.length !== 1 ||
    pull.profileId !== profileId ||
    typeof pull.url !== 'string' ||
    typeof pull.repo !== 'string'
  )
    return
  const page = tab.pages[0]
  const link = parsePull(page.home?.url ?? page.url)
  if (
    !link ||
    link.url.toLowerCase() !== pull.url.toLowerCase() ||
    link.number !== pull.number ||
    link.repo.toLowerCase() !== pull.repo.toLowerCase()
  )
    return
  return pull
}

export function showPullAuthor(data: Workspace, pull: NonNullable<ReturnType<typeof sidebarPull>>) {
  if ('folderId' in pull) return !pull.mine
  const folder = data.items[pull.managedBy]
  return folder?.kind === 'folder' && folder.github?.login.toLowerCase() !== pull.author.toLowerCase()
}

const text = (v: unknown) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
        .trim()
        .slice(0, 280)
    : ''
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

export function parseSearch(body: unknown, review: boolean, feed: GitHubFeed) {
  const data = record(body)
  if (!Array.isArray(data.items) || data.incomplete_results === true)
    throw Error('GitHub returned an incomplete list.')
  const rows: PullRequest[] = []
  for (const item of data.items.slice(0, 100)) {
    const raw = record(item)
    const info = parsePull(text(raw.html_url))
    const author = text(record(raw.user).login)
    const title = text(raw.title)
    const updated = Date.parse(text(raw.updated_at))
    if (!info || !title || !author || !Number.isFinite(updated)) continue
    if (feed.repo && feed.repo.toLowerCase() !== info.repo.toLowerCase()) continue
    if (!review && author.toLowerCase() !== feed.login.toLowerCase()) continue
    if (raw.state !== 'open' || !raw.pull_request) continue
    rows.push({
      ...info,
      author,
      title,
      updated,
      comments: Math.max(0, Math.floor(Number(raw.comments) || 0)),
      review,
      draft: raw.draft === true,
    })
  }
  return rows
}

export function uniquePulls(rows: PullRequest[]) {
  const merged = new Map<string, PullRequest>()
  for (const row of rows) {
    const key = row.url.toLowerCase()
    const prior = merged.get(key)
    if (!prior) merged.set(key, row)
    else
      merged.set(key, {
        ...(row.updated > prior.updated ? row : prior),
        review: row.review || prior.review,
      })
  }
  return [...merged.values()].sort((a, b) => b.updated - a.updated).slice(0, 100)
}

// Repository choices are local to the folder. They do not alter public
// search queries, cache keys, or the requests for other folders.
export function repositoryNames(names: readonly string[]) {
  const valid = new Map<string, string>()
  for (const name of names) {
    if (typeof name !== 'string' || name.length > 140 || !validScope(name)) continue
    const key = name.toLowerCase()
    if (!valid.has(key)) valid.set(key, name)
  }
  return [...valid.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

export function repositoryChoices(data: Workspace, folder: Folder) {
  const hidden = new Set((folder.hiddenRepositories ?? []).map((name) => name.toLowerCase()))
  const names = folder.children.flatMap((id) => {
    const row = tabById(data, id)?.pull
    return row?.managedBy === folder.id ? [row.repo] : []
  })
  return repositoryNames([...names, ...(folder.hiddenRepositories ?? [])]).map((name) => ({
    name,
    visible: !hidden.has(name.toLowerCase()),
  }))
}

function replaceable(tab: Tab) {
  return (
    !tab.originalPull &&
    tab.sleeping &&
    !tab.name &&
    !tab.icon &&
    tab.pages.length === 1 &&
    !tab.pages[0].muted &&
    tab.pages[0].home?.url === tab.pull?.url &&
    tab.pages[0].url === tab.pull?.url
  )
}

// Replay only the feed metadata that was filtered out, never a browsing
// session. An offline toggle needs neither another API call nor a new page.
function lastResults(data: Workspace, folder: Folder) {
  const rows: PullRequest[] = []
  for (const id of folder.children) {
    const pull = tabById(data, id)?.pull
    if (pull?.managedBy !== folder.id) continue
    const { managedBy, ...row } = pull
    rows.push(row)
  }
  for (const { index, pull } of folder.filteredPulls ?? []) {
    const link = parsePull(pull.url)
    if (link && link.url === pull.url && link.repo === pull.repo && link.number === pull.number)
      rows.splice(index, 0, { ...pull })
  }
  // A local menu change must not re-sort the remaining rows.
  return [...new Map(rows.map((row) => [row.url.toLowerCase(), row])).values()]
}

export function filterRepository(data: Workspace, id: ID, config: string, action: string) {
  const folder = data.items[id]
  if (folder?.kind !== 'folder' || !folder.github || feedKey(folder.github) !== config) return false
  if (action === 'repo:restore-pulls') {
    if (!folder.hiddenPulls?.length) return false
    const rows = lastResults(data, folder)
    delete folder.hiddenPulls
    return syncPulls(data, id, config, rows)
  }
  const choices = repositoryChoices(data, folder)
  const hidden = choices.filter((r) => !r.visible).map((r) => r.name)
  if (action === 'repo:all') {
    if (!hidden.length) return false
    hidden.length = 0
  } else {
    const choice = choices.find((r) => action === 'repo:' + (r.visible ? 'hide:' : 'show:') + r.name)
    if (!choice) return false
    if (choice.visible) hidden.push(choice.name)
    else hidden.splice(hidden.indexOf(choice.name), 1)
  }
  const rows = lastResults(data, folder)
  if (hidden.length) folder.hiddenRepositories = repositoryNames(hidden)
  else delete folder.hiddenRepositories
  return syncPulls(data, id, config, rows)
}

// A refresh never navigates or closes a live page, overwrites a renamed
// pin, or removes something that the user dropped into this folder.
export function syncPulls(data: Workspace, folderId: ID, config: string, rows: PullRequest[]) {
  const folder = data.items[folderId]
  const place = locate(data, folderId)
  if (!place || folder?.kind !== 'folder' || !folder.github || feedKey(folder.github) !== config)
    return false
  const previous = [...folder.children]
  const byURL = new Map<string, ID>()
  for (const id of previous) {
    const tab = tabById(data, id)
    if (!tab || tab.pages.length !== 1) continue
    const link = tab.pages[0].home?.url ?? tab.pages[0].url
    const pull = parsePull(link)
    if (pull) {
      const key = pull.url.toLowerCase()
      // A hand-pinned duplicate cannot take over a matched live item.
      if (!byURL.has(key) || tab.originalPull?.url === key || tab.pull?.managedBy === folderId)
        byURL.set(key, id)
    }
  }
  const seen = new Set<ID>()
  const front: ID[] = []
  const hidden = new Set(folder.hiddenRepositories?.map((name) => name.toLowerCase()))
  const excluded = new Set(folder.hiddenPulls)
  const filtered: NonNullable<Folder['filteredPulls']> = []
  for (const [index, row] of rows.entries()) {
    const key = row.url.toLowerCase()
    const id = byURL.get(key)
    if (hidden.has(row.repo.toLowerCase()) || excluded.has(key)) {
      const existing = id && tabById(data, id)
      if (
        !existing ||
        existing.originalPull?.folderId === folderId ||
        (existing.pull?.managedBy === folderId && replaceable(existing))
      ) {
        filtered.push({ index, pull: { ...row } })
        continue
      }
    }
    if (id) {
      const item = tabById(data, id)!
      seen.add(id)
      const binding = item.originalPull
      // An imported pin can display current public status when GitHub
      // returns a match. Its original title, position and lifetime stay local.
      if (binding) {
        if (
          binding.folderId !== folderId ||
          binding.url !== key ||
          !data.spaces.some((s) => s.id === place.spaceId && s.profileId === binding.profileId)
        )
          continue
      } else if (item.pull?.managedBy !== folderId) continue
      if (
        !item.pull ||
        item.pull.updated !== row.updated ||
        item.pull.author !== row.author ||
        item.pull.review !== row.review ||
        item.pull.draft !== row.draft ||
        item.pull.title !== row.title ||
        item.pull.comments !== row.comments
      )
        item.pull = { ...row, managedBy: folderId }
      if (binding) continue
      const p = item.pages[0]
      if (p.home) p.home.title = row.title
      if (item.sleeping) p.title = row.title
      front.push(id)
    } else {
      const tab = openTab(
        data,
        row.url,
        { spaceId: place.spaceId, folderId, zone: 'pinned' },
        row.title,
        false,
      )
      tab.pull = { ...row, managedBy: folderId }
      tab.sleeping = true
      tab.unread = true
      front.push(tab.id)
    }
  }
  for (const id of previous) {
    const tab = tabById(data, id)
    if (!tab || tab.pull?.managedBy !== folderId || seen.has(id)) continue
    if (replaceable(tab)) {
      forgetVisit(data, id)
      delete data.items[id]
    } else delete tab.pull
  }
  if (!filtered.length) delete folder.filteredPulls
  else if (JSON.stringify(filtered) !== JSON.stringify(folder.filteredPulls))
    folder.filteredPulls = filtered
  const listed = new Set(front)
  const next = [...front, ...previous.filter((id) => data.items[id] && !listed.has(id))]
  if (next.length !== folder.children.length || next.some((id, i) => folder.children[i] !== id))
    folder.children = next
  return true
}

export interface PullReview {
  name: string
  state: 'approved' | 'changes' | 'commented' | 'requested'
  id?: number
}

export interface PullDetails {
  reviews: PullReview[]
  moreChecks?: boolean
  moreReviews?: boolean
  comments?: number
  checks?: { name: string; result: 'success' | 'failure' | 'waiting'; run?: number }[]
  state: 'merged' | 'open' | 'closed' | 'draft'
  additions: number
  deletions: number
  files: number
  conflicts: boolean
}
function count(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0
}
export function readDetails(body: unknown) {
  const raw = record(body)
  const sha = text(record(raw.head).sha)
  if (!/^[0-9a-f]{40,64}$/i.test(sha) || !['open', 'closed'].includes(text(raw.state))) return
  const details: PullDetails = {
    state:
      raw.merged === true
        ? 'merged'
        : raw.state === 'closed'
          ? 'closed'
          : raw.draft === true
            ? 'draft'
            : 'open',
    additions: count(raw.additions),
    deletions: count(raw.deletions),
    files: count(raw.changed_files),
    conflicts: raw.state === 'open' && raw.mergeable === false,
    reviews: [],
    comments:
      typeof raw.comments === 'number' ? count(raw.comments) + count(raw.review_comments) : undefined,
  }
  if (details.state === 'open' || details.state === 'draft') {
    for (const [field, team] of [
      ['requested_reviewers', false],
      ['requested_teams', true],
    ] as const) {
      const list = raw[field]
      if (!Array.isArray(list)) continue
      for (const v of list.slice(0, 100)) {
        const name = text(record(v)[team ? 'slug' : 'login'])
        if (team ? repoPattern.test(name) : userPattern.test(name))
          details.reviews.push({ name: team ? 'team/' + name : name, state: 'requested' })
      }
    }
  }
  return { sha, details }
}

// GitHub returns submitted reviews in chronological order. A later comment
// does not withdraw an approval or a request for changes. A new review request
// supersedes the previous opinion. Keep no comments, profile data or API URLs.
export function readReviews(body: unknown, requested: PullReview[] = []): PullReview[] {
  const last = new Map<string, PullReview>()
  if (Array.isArray(body) && body.length <= 100) {
    for (const item of body) {
      const raw = record(item)
      const name = text(record(raw.user).login)
      const login = name.toLowerCase()
      if (!validGitHubAuthor(login)) continue
      const id = count(raw.id) || undefined
      switch (raw.state) {
        case 'APPROVED':
          last.set(login, { name, state: 'approved', id })
          break
        case 'CHANGES_REQUESTED':
          last.set(login, { name, state: 'changes', id })
          break
        case 'COMMENTED':
          if (!last.has(login) || last.get(login)?.state === 'commented')
            last.set(login, { name, state: 'commented', id })
          break
        case 'DISMISSED':
          last.delete(login)
          break
      }
    }
  }
  for (const entry of requested) last.set(entry.name.toLowerCase(), entry)
  const order = { changes: 0, requested: 1, approved: 2, commented: 3 }
  return [...last.values()].sort((a, b) => order[a.state] - order[b.state])
}

export function incompleteChecks(body: unknown) {
  const data = record(body)
  if (!Array.isArray(data.check_runs)) return false
  return data.check_runs.length > 100 || count(data.total_count) > data.check_runs.length
}
export function readChecks(body: unknown): PullDetails['checks'] {
  const runs = record(body).check_runs
  if (!Array.isArray(runs)) return
  return runs.slice(0, 100).map((raw) => {
    const run = record(raw)
    return {
      name: text(run.name) || 'Unnamed check',
      run: count(run.id) || undefined,
      result:
        run.status !== 'completed'
          ? 'waiting'
          : ['success', 'neutral', 'skipped'].includes(text(run.conclusion))
            ? 'success'
            : 'failure',
    }
  })
}
