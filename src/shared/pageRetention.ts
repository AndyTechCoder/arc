import { documentURL, webURL } from './urls'
import type { ID, Tab, Workspace } from './types'

interface Runtime {
  profileId: ID
  lastUsed: number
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

export function keepAlive(address: string) {
  const url = webURL(address)
  if (!url) return false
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

export function livePages(data: Workspace, awake: Awake) {
  const live = new Set<ID>()
  if (!Object.keys(awake).length) return live
  walk(data, (tab, owner) => {
    if (tab.sleeping) return
    for (const page of tab.pages) {
      if (awake[page.id]?.profileId === owner && documentURL(page.url)) live.add(page.id)
    }
  })
  return live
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
  const minutes = savingPower ? Math.min(5, data.settings.sleepMinutes) : data.settings.sleepMinutes
  if (!(minutes > 0) || !Object.keys(awake).length) return ids
  const before = now - minutes * 60000
  walk(data, (tab, owner) => {
    if (tab.sleeping || protectedTabs.has(tab.id) || tab.lastActive > before) return
    for (const page of tab.pages) {
      const runtime = awake[page.id]
      if (!runtime || runtime.profileId !== owner || runtime.lastUsed > before || keepAlive(page.url))
        continue
      ids.push(page.id)
    }
  })
  return ids
}
