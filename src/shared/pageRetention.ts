import { memoryLevel, sleepDelay } from './memorySaver'
import { alwaysActive } from './activeSites'
import { documentURL, webURL } from './urls'
import { lastActive } from './tabTimes'
import { sidebarOrder } from './sidebarOrder'
import type { ID, Tab, Workspace } from './types'

interface Runtime {
  autoDiscardable?: boolean
  profileId: ID
  lastUsed: number
  revisits?: number
}
type Awake = Record<ID, Runtime>

// Arc 1.177 lists site families and, for hosted apps, a path. Check the
// hostname separately so a query string or userinfo cannot match a rule.
const sites: Record<string, readonly string[]> = {
  twitter: [],
  'app.slack': ['client'],
  'mail.google': ['mail'],
  'calendar.google': ['calendar'],
  dropbox: [],
  'aws.amazon': [],
  'open.spotify': [],
  instagram: [],
  messenger: [],
  facebook: [],
  'web.whatsapp': [],
  figma: ['file/'],
  'docs.google': ['document', 'presentation', 'spreadsheets'],
  'outlook.live': ['mail', 'calendar'],
}

export function keepAlive(address: string, rules?: readonly string[]) {
  const url = webURL(address)
  if (!url) return false
  if (alwaysActive(url, rules)) return true
  const host = url.hostname.replace(/^www\./, '')
  if (
    /^(?:(?:dev|stg)\.)?notion\.so$/.test(host) ||
    host === 'linear.app' ||
    host === 'sentry.io' ||
    url.hostname === 'app.notion.com'
  )
    return true
  const head = host.replace(/\.(?:(?:com|co)\.)?[a-z]{2,}$/, '')
  if (head === host || !Object.hasOwn(sites, head)) return false
  const routes = sites[head]
  return (
    !routes.length ||
    routes.some((route) => {
      const base = '/' + route
      return url.pathname === base || url.pathname.startsWith(route.endsWith('/') ? base : base + '/')
    })
  )
}

// Walk a Space's Today and Pinned lists and a Profile's Favorites once.
// Repeatedly asking "which Space owns this page?" is quadratic with many
// live tabs and can mount a page under the wrong Profile during a move.
function walk(data: Workspace, visit: (tab: Tab, profileId: ID) => void) {
  const scan = (ids: ID[], owner: ID) => {
    for (const id of ids) {
      const item = data.items[id]
      if (!item) continue
      if (item.kind === 'folder') scan(item.children, owner)
      else visit(item, owner)
    }
  }
  const visible = new Set<ID>()
  for (const space of data.spaces) {
    scan(space.today, space.profileId)
    scan(space.pinned, space.profileId)
    visible.add(space.profileId)
  }
  for (const profile of data.profiles) if (visible.has(profile.id)) scan(profile.favorites, profile.id)
}

// Keep IDs alone so closed documents and old workspaces can be released.
// The tab's sleep state, page URL and guest Profile are always read live.
const positions = new WeakMap<object, Map<ID, { tab: ID; owner: ID; pane: number }>>()

// Inactive markers describe a specific unloaded page. Reuse the same
// ownership index for them, dropping a marker if a different URL takes
// the place of the old one (for instance after resetting a pinned tab).
export function livePages(data: Workspace, awake: Record<ID, { profileId: ID; discardedURL?: string }>) {
  const live = new Set<ID>()
  const pages = Object.keys(awake)
  if (!pages.length) return live
  const order = sidebarOrder(data)
  let index = positions.get(order)
  if (!index) {
    const rows = new Map<ID, { tab: ID; owner: ID; pane: number }>()
    walk(data, (tab, owner) => {
      for (let pane = 0; pane < tab.pages.length; pane++)
        rows.set(tab.pages[pane].id, { tab: tab.id, owner, pane })
    })
    positions.set(order, (index = rows))
  }
  for (const id of pages) {
    const position = index.get(id)
    if (!position || awake[id].profileId !== position.owner) continue
    const tab = data.items[position.tab]
    if (tab?.kind !== 'tab' || tab.sleeping) continue
    const page = tab.pages[position.pane]
    const discardedURL = awake[id].discardedURL
    if (
      page?.id === id &&
      (discardedURL === undefined || discardedURL === page.url) &&
      documentURL(page.url)
    )
      live.add(id)
  }
  return live
}

// Undo may remove a row, send a page back to a sleeping pin or move
// it into a different Profile. Reparenting a live pane within one Profile
// keeps its guest. Include owners in other windows in the confirmation.
export function departingPages(before: Workspace, after: Workspace, previews: ReadonlyMap<ID, ID>) {
  const retained = new Map<ID, { owner: ID; url: string }>()
  const parents = new Map<ID, ID>()
  walk(after, (tab, owner) => {
    if (tab.sleeping) return
    parents.set(tab.id, owner)
    for (const page of tab.pages) retained.set(page.id, { owner, url: page.url })
  })
  const pages: ID[] = []
  const tabs: ID[] = []
  walk(before, (tab, owner) => {
    if (tab.sleeping) return
    if (parents.get(tab.id) !== owner) {
      tabs.push(tab.id)
      const peek = previews.get(tab.id)
      if (peek) pages.push(peek)
    }
    for (const page of tab.pages) {
      const next = retained.get(page.id)
      if (!next || next.owner !== owner || next.url !== page.url) pages.push(page.id)
    }
  })
  return { pages, tabs }
}

export function tabsForPages(data: Workspace, pages: Set<ID>) {
  const tabs: ID[] = []
  if (pages.size) {
    for (const item of Object.values(data.items))
      if (item.kind === 'tab' && item.pages.some((page) => pages.has(page.id))) tabs.push(item.id)
  }
  return tabs
}

export function pagesToSleep(
  data: Workspace,
  awake: Awake,
  protectedTabs: ReadonlySet<ID>,
  now: number,
  savingPower = false,
) {
  const ids: ID[] = []
  const minutes = sleepDelay(data.settings, savingPower)
  const maxRevisits = memoryLevel(data.settings)?.revisits ?? Infinity
  if (!(minutes > 0) || !Object.keys(awake).length) return ids
  const before = now - minutes * 60000
  const rules = new Map(data.profiles.map((profile) => [profile.id, profile.activeSites]))
  walk(data, (tab, owner) => {
    if (tab.sleeping || protectedTabs.has(tab.id) || lastActive(data, tab) > before) return
    for (const page of tab.pages) {
      const runtime = awake[page.id]
      if (
        !runtime ||
        runtime.profileId !== owner ||
        runtime.lastUsed > before ||
        (runtime.revisits ?? 0) > maxRevisits ||
        runtime.autoDiscardable === false ||
        keepAlive(page.url, rules.get(owner))
      )
        continue
      ids.push(page.id)
    }
  })
  return ids
}
