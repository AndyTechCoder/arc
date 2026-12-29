import { dict, list, pairs, string, unwrap, type Dict } from '../../shared/arcFormat'
import { parsePull, validScope, validGitHubAuthor } from '../../shared/pulls'
import type { ImportItem, ImportSpace } from '../../shared/transfer'
import type { SavedPull } from '../../shared/types'
import { activityDirectory, label, MB, type SourceFolder } from './files'
import { arcMillis } from './layout'

type Pin = Extract<ImportItem, { type: 'tab' }>
type Saved = Omit<SavedPull, 'folderId' | 'profileId'>
type Match = { folder: ImportItem; card: Saved }
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000
    ? value
    : undefined
function tag(raw: unknown) {
  const keys = Object.keys(dict(raw))
  return string(raw) || (keys.length === 1 ? keys[0] : '')
}

function address(raw: unknown) {
  const key = unwrap(raw)
  const value = string(key) || string(unwrap(dict(key).url))
  if (!value || value.length > 2048) return
  const link = parsePull(value)
  if (!link || link.url.toLowerCase() !== value.replace(/\/$/, '').toLowerCase()) return
  return link.url.toLowerCase()
}

function stats(raw: Dict) {
  const values = raw.diffStats ? dict(unwrap(raw.diffStats)) : raw
  const additions = count(values.linesAdded),
    deletions = count(values.linesRemoved),
    files = count(values.filesChanged)
  if (additions !== undefined && deletions !== undefined && files !== undefined)
    return { additions, deletions, files }
  return
}

function checks(raw: unknown) {
  const values = dict(unwrap(raw))
  const passed = count(values.passedCount),
    failed = count(values.failingCount)
  const running = count(values.inProgressCount),
    pending = count(values.pendingCount)
  if (
    passed === undefined ||
    failed === undefined ||
    running === undefined ||
    pending === undefined ||
    !(passed + failed + running + pending)
  )
    return
  // Check URLs may include unrelated servers. The card links only to
  // the existing pin's own /checks page on github.com.
  const failures = list(values.failingChecks)
    .slice(0, Math.min(failed, 10))
    .map((entry) => label(dict(entry).name, 120))
    .filter(Boolean)
  return { passed, failed, waiting: running + pending, failures }
}

function review(raw: unknown) {
  const decision = tag(raw)
  if (decision === 'approved' || decision === 'commented' || decision === 'changesRequested')
    return decision
  return
}

function card(item: Dict, key: string): Saved | undefined {
  const data = dict(unwrap(item.data))
  if (Object.keys(data).length !== 1) return
  // Older caches use github.pullRequest. Newer models put the provider
  // inside pullRequest. Other live content is outside this import.
  const payload = dict(unwrap(data.pullRequest))
  const value = data.github
    ? dict(unwrap(data.github)).pullRequest
    : tag(payload) === 'github'
      ? payload.github
      : undefined
  const raw = dict(unwrap(value))
  const repo = dict(unwrap(raw.repo))
  const name = string(repo.owner) + '/' + string(repo.name)
  // Arc 1.178.2 declares PullRequest.number as a String. Retain the
  // integer form too, without coercing signs, decimals or padded IDs.
  const id = raw.number
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return
  const number = String(id)
  if (tag(repo.provider) !== 'github' || !validScope(name) || !/^[1-9]\d{0,9}$/.test(number)) return
  const link = parsePull('https://github.com/' + name + '/pull/' + number)
  if (!link || link.url.toLowerCase() !== key) return
  const user = unwrap(raw.author)
  const author = string(user) || string(dict(user).login ?? dict(user).username)
  const title = label(raw.title, 280)
  const state = tag(raw.status)
  const updated = arcMillis(raw.updatedAt) || arcMillis(item.lastModified)
  if (
    !title ||
    !author ||
    !validGitHubAuthor(author) ||
    !updated ||
    (state !== 'open' && state !== 'closed' && state !== 'draft' && state !== 'merged')
  )
    return
  const decision = review(raw.reviewStatus)
  const mine = review(raw.myReviewStatus)
  const stack = dict(unwrap(raw.stack))
  const size = count(stack.size)
  const position = count(stack.position)
  const changes = stats(raw),
    jobs = checks(raw.checks)
  return {
    ...link,
    title,
    author,
    state,
    updated,
    draft: state === 'draft',
    review: raw.isAwaitingMyReview === true || raw.isReviewRequestedFromMe === true,
    mine: raw.createdByMe === true,
    ...(decision && { decision }),
    ...(mine && { myDecision: mine }),
    ...(raw.hasUnresolvedConversations === true && { unresolved: true as const }),
    ...(raw.hasKnownStackMembership === true &&
      size &&
      size > 1 &&
      size <= 10000 &&
      position !== undefined &&
      position <= size && { stackSize: size }),
    ...(raw.hasConflicts === true && { conflicts: true as const }),
    ...(changes && { stats: changes }),
    ...(jobs && { checks: jobs }),
  }
}

function cached(raw: unknown, keys: Set<string>) {
  const source = unwrap(dict(unwrap(raw)).items)
  const results = new Map<string, Saved>()
  if (Array.isArray(source) && (source.length % 2 || source.length > 60000)) return results
  const seen = new Set<string>()
  for (const [id, value] of pairs(source).slice(0, 30000)) {
    const key = address(id)
    if (!key || !keys.has(key)) continue
    if (seen.has(key)) {
      results.delete(key)
      continue
    }
    seen.add(key)
    const item = dict(unwrap(value))
    if (item.id !== undefined && address(item.id) !== key) continue
    const saved = card(item, key)
    if (saved) results.set(key, saved)
  }
  return results
}

// Pin identity and ownership come from the selected sidebar. A cache
// cannot add a tab, make a request or opt a folder in to a new feed.
export function livePulls(files: SourceFolder, groups: Map<string, ImportSpace[]>) {
  const eligible = new Map<string, { tab: Pin; folder: ImportItem; key: string }[]>()
  function walk(items: ImportItem[], directory: string) {
    for (const folder of items) {
      if (folder.type !== 'group') continue
      walk(folder.children, directory)
      if (!folder.live) continue
      for (const tab of folder.children) {
        if (tab.type !== 'tab' || !tab.livePull || tab.pages.length !== 1) continue
        const rows = eligible.get(directory) ?? []
        rows.push({ folder, tab, key: tab.livePull })
        eligible.set(directory, rows)
      }
    }
  }
  for (const [directory, spaces] of groups) for (const space of spaces) walk(space.pinned, directory)
  if (!eligible.size) return
  const data = files.json(['StorableLiveData.json'], 16 * MB, 'Live Folders')
  const entries = data.liveDataPerProfile
  if (
    !entries ||
    (data.version !== undefined && data.version !== 1) ||
    (Array.isArray(entries) && (entries.length % 2 || entries.length > 200))
  )
    return
  const profiles = new Map<string, Map<Pin, Match>>()
  const seen = new Set<string>()
  for (const [identity, value] of pairs(entries).slice(0, 100)) {
    const key = activityDirectory(identity)
    if (!key) continue
    if (seen.has(key)) {
      profiles.delete(key)
      continue
    }
    seen.add(key)
    const pins = eligible.get(key)
    if (!pins) continue
    const cards = cached(value, new Set(pins.map((p) => p.key)))
    const match = new Map<Pin, Match>()
    for (const pin of pins) {
      const saved = cards.get(pin.key)
      if (saved && match.size < 1000) match.set(pin.tab, { folder: pin.folder, card: saved })
    }
    if (match.size) profiles.set(key, match)
  }
  return profiles
}
