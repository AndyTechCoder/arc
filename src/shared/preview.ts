import type { HistoryEntry, ID, Workspace } from './types'
import { lastActive } from './tabTimes'
import { activePage, descendants, locate, profileFor, spaceById, tabById, titleOf } from './workspace'
import { hostOf, webURL } from './urls'

export const services = {
  linear: {
    name: 'Linear',
    create: 'https://linear.app/new',
    empty: 'Recent Linear projects and issues appear here.',
  },
  notion: {
    name: 'Notion',
    create: 'https://notion.so/new',
    empty: 'Recent Notion docs appear here.',
  },
  figma: {
    name: 'Figma',
    create: 'https://figma.com/new',
    empty: 'Recent Figma files appear here.',
  },
  confluence: {
    name: 'Confluence',
    create: 'https://confluence.new',
    empty: 'Recent Confluence pages appear here.',
  },
}
export type RecentService = keyof typeof services

export function recentService(url: string): RecentService | undefined {
  const target = webURL(url)
  if (target?.protocol !== 'https:' || target.port) return
  if (target.hostname === 'app.notion.com') return 'notion'
  const host = hostOf(url)
  if (host === 'calendar.notion.so') return
  if (host.endsWith('.atlassian.net') && /^\/wiki(\/|$)/.test(target.pathname)) return 'confluence'
  if (host === 'notion.so' || host.endsWith('.notion.so')) return 'notion'
  if (host === 'figma.com') return 'figma'
  if (host === 'linear.app') return 'linear'
  return undefined
}

export type RecentQuery = { id: ID; profileId: ID; service: RecentService }
export function recentTarget(data: Workspace, spaceId: ID, query: RecentQuery) {
  if (!data.settings.recentPreview || !Object.hasOwn(services, query?.service)) return
  const space = spaceById(data, spaceId)
  if (space.id !== spaceId || profileFor(data, space).id !== query.profileId) return
  const tab = tabById(data, query.id)
  if (!tab) return
  const page = activePage(tab)
  if (!page.home || recentService(page.home.url) !== query.service) return
  const position = locate(data, query.id, spaceId)
  if (position?.spaceId === spaceId && (position.zone === 'favorites' || position.zone === 'pinned'))
    return page.home.url
  return
}

export function recentItems(service: RecentService, entries: Iterable<HistoryEntry>) {
  const pages: HistoryEntry[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (recentService(entry.url) !== service) continue
    const target = new URL(entry.url)
    const path = target.pathname.replace(/\/+$/, '').toLowerCase()
    if (
      !path ||
      /(?:^|\/)(?:new|signin|login|logout|auth|oauth|signup|samlauthcallback|externalintegrationauthcallback|googlepopupcallback|oauth2callback)(?:\/|$)/.test(
        path,
      )
    )
      continue
    if (service === 'figma' && path.startsWith('/files/recent')) continue
    // A rename or the move from notion.so to app.notion.com can
    // change the slug and host without changing the document itself.
    const pageID = service === 'notion' && /(?:-|\/)([0-9a-f]{32})$/.exec(path)?.[1]
    const key = pageID || target.origin + target.pathname
    if (seen.has(key)) continue
    seen.add(key)
    const title = entry.title.replace(/\s+[-–—|·]\s+(?:Notion|Figma|Linear|Confluence)$/i, '').trim()
    pages.push({ ...entry, title: title || entry.title })
    if (pages.length === 8) break
  }
  return pages
}

function normalized(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}
export function folderTabs(data: Workspace, id: ID, query = '') {
  const folder = data.items[id]
  if (folder?.kind !== 'folder') return []
  const words = normalized(query.trim()).split(/\s+/)
  return descendants(data, folder.children)
    .flatMap((key) => {
      const tab = tabById(data, key)
      if (!tab) return []
      const title = titleOf(tab)
      const text = normalized(
        [title, ...tab.pages.flatMap((p) => [p.title, p.url, p.home?.url, p.pane?.name])].join(' '),
      )
      if (!words.every((word) => text.includes(word))) return []
      return [{ page: activePage(tab), tab, title }]
    })
    .sort((a, b) => lastActive(data, b.tab) - lastActive(data, a.tab))
}

export function previewAge(timestamp: number, now = Date.now()) {
  if (!timestamp) return ''
  const minutes = (now - timestamp) / 60000
  const units = [
    [525600, 'year'],
    [43200, 'month'],
    [10080, 'week'],
    [1440, 'day'],
    [60, 'hour'],
    [1, 'minute'],
  ] as const
  for (const [size, name] of units) {
    const n = Math.floor(minutes / size)
    if (n > 0) return n + ' ' + name + (n === 1 ? '' : 's') + ' ago'
  }
  return 'Just now'
}

export function previewFrame(
  right: number,
  center: number,
  rows: number,
  width: number,
  height: number,
  header = 53,
) {
  const w = Math.min(240, width - 36)
  const h = Math.min(320, height - 36, header + 45 * Math.max(1, rows))
  return {
    width: w,
    height: h,
    left: Math.min(right + 4, width - w - 18),
    top: Math.max(18, Math.min(height - h - 18, Math.round(center - h / 2))),
  }
}
