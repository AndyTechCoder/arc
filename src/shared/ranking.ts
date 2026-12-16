import { COMMANDS, type Command } from './commands'
import type { HistoryEntry, ID, Page, SiteSearch, Space, Workspace } from './types'
import { asAddress, displayURL, navigateTo } from './urls'
import { activePage, descendants, profileFor, tabById, tabsIn, titleOf } from './workspace'

type Base = { title: string; subtitle?: string; trailing?: string }
export type Result = Base &
  (
    | { kind: 'command'; action: Command }
    | { kind: 'space' | 'move'; id: ID; icon: string }
    | { kind: 'tab'; id: ID; page: Page; icon?: string; spaceId: ID }
    | { kind: 'history' | 'address' | 'search'; url: string; favicon?: string }
    | { kind: 'folder'; id: ID }
  )

export function matchScore(needle: string, haystack: string) {
  const hay = haystack.toLowerCase()
  const q = needle.toLowerCase()
  if (!q) return 1
  if (hay === q) return 120
  if (hay.startsWith(q)) return 90 + Math.min(q.length, 10)
  if (hay.includes(' ' + q)) return 72
  if (hay.includes(q)) return 54
  const tokens = q.split(/\s+/)
  if (tokens.length > 1 && tokens.every((w) => hay.includes(w))) return 40
  if (q.length < 3) return 0
  let start = -1
  let next = 0
  for (const char of q) {
    const at = hay.indexOf(char, next)
    if (at < 0) return 0
    if (start < 0) start = at
    next = at + 1
  }
  return Math.max(0, 26 - (next - start - q.length) * 2)
}

export type ResultMode = 'new' | 'location' | 'actions' | 'move' | 'split' | 'vertical'
interface Query {
  data: Workspace
  space: Space
  currentId?: ID
  input: string
  mode: ResultMode
  history: HistoryEntry[]
  recent: ID[]
  suggestions: string[]
  site?: SiteSearch
  actionsOnly: boolean
}

export function matches(args: Query): Result[] {
  const { data, space, currentId, input, mode, history, recent, suggestions, site } = args
  const profile = profileFor(data, space)
  const actionsOnly = args.actionsOnly || mode === 'actions' || /^\/\s/.test(input)
  const q = input.trim().replace(/^\/\s+/, '')
  const options: Array<{ score: number; item: Result }> = []
  const add = (score: number, item: Result) => {
    if (score > 0) options.push({ score, item })
  }
  if (mode === 'move') {
    for (const target of data.spaces)
      add(matchScore(q, target.name), {
        kind: 'move',
        id: target.id,
        icon: target.icon,
        title: target.name,
        trailing: 'Move to Space',
      })
    for (const id of descendants(data, space.pinned)) {
      const folder = data.items[id]
      if (folder.kind === 'folder')
        add(matchScore(q, folder.name), {
          kind: 'folder',
          id,
          title: folder.name,
          trailing: 'Move to Folder',
        })
    }
    return options
      .sort((a, b) => b.score - a.score)
      .map(({ item }) => item)
      .slice(0, 8)
  }
  const split = mode === 'split' || mode === 'vertical'
  if (!site && !split && mode !== 'location') {
    for (const action of COMMANDS) {
      const score = q
        ? Math.max(matchScore(q, action.title), matchScore(q, action.aliases ?? '') * 0.9)
        : actionsOnly
          ? 1
          : 0
      add(score, { kind: 'command', title: action.title, action })
    }
    if (q)
      for (const item of data.spaces) {
        if (item.id === space.id) continue
        add(matchScore(q, item.name), {
          kind: 'space',
          id: item.id,
          icon: item.icon,
          title: item.name,
          trailing: 'Focus Space',
        })
      }
  }
  if (actionsOnly)
    return options
      .sort((a, b) => b.score - a.score)
      .map(({ item }) => item)
      .slice(0, 8)
  const typed = q ? navigateTo(q, profile, site) : null
  const address = !site && asAddress(q)
  const used = new Set<string>()
  if (!site) {
    const seenTabs = new Set<ID>()
    for (const target of [
      space,
      ...data.spaces.filter((s) => s.id !== space.id && s.profileId === profile.id && !split),
    ]) {
      for (const id of tabsIn(data, target)) {
        if (id === currentId || seenTabs.has(id) || mode === 'location') continue
        seenTabs.add(id)
        const tab = tabById(data, id)!
        const title = titleOf(tab)
        const page = activePage(tab)
        const recency = recent.indexOf(id)
        const score = q
          ? Math.max(
              matchScore(q, title),
              matchScore(q, displayURL(page.url)),
              matchScore(q, page.url) * 0.76,
            )
          : recency === -1
            ? tab.sleeping
              ? 8
              : 19
            : 70 - recency
        if (!score) continue
        used.add(page.url)
        add(score + (q ? 5 : 0), {
          kind: 'tab',
          id,
          page,
          icon: tab.icon,
          title,
          spaceId: target.id,
          trailing: target.id !== space.id ? target.name : split ? 'Add to Split' : 'Switch to Tab',
        })
      }
    }
    for (const [i, row] of history.entries()) {
      if (used.has(row.url) || typed === row.url) continue
      used.add(row.url)
      const score = q
        ? Math.max(
            matchScore(q, displayURL(row.url)),
            matchScore(q, row.title),
            matchScore(q, row.url) * 0.8,
          )
        : 42 - i
      if (score)
        add(score - 3 + Math.min(7, row.visits), {
          kind: 'history',
          title: row.title || displayURL(row.url),
          subtitle: row.url.replace(/^https?:\/\//, ''),
          url: row.url,
          favicon: row.favicon,
        })
    }
  }
  if (typed && address === typed && !used.has(typed))
    add(150, { kind: 'address', url: typed, title: q, trailing: 'Go to URL' })
  else if (typed && !address) {
    add(84, { kind: 'search', url: typed, title: q, trailing: site?.name ?? profile.engine })
    for (const [i, word] of suggestions.entries()) {
      if (word.toLowerCase() === q.toLowerCase()) continue
      const url = navigateTo(word, profile, site)
      if (url) add(64 - i, { kind: 'search', title: word, url })
    }
  }
  const limit = 5
  const result = options
    .sort((a, b) => b.score - a.score)
    .map((v) => v.item)
    .slice(0, limit)
  if (!q && !site && result.length < limit && !split) {
    for (const id of ['newSpace', 'newFolder', 'split', 'library', 'shortcuts']) {
      if (result.length >= limit) break
      const action = COMMANDS.find((c) => c.id === id)!
      result.push({ kind: 'command', title: action.title, action })
    }
  }
  return result
}
