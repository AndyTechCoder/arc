import { getDomain } from 'tldts'
import type { Profile } from './types'
import { webURL } from './webURL'

export type SiteMeasure = { origin: string; bytes?: number; visits: number }
export type SiteCounts = { domain: string; count: number }[]
export type SiteInventory = { sites: SiteMeasure[]; cookies: SiteCounts; partial: boolean }
export type SiteOrder = 'visits' | 'storage' | 'name'

// A cookie scope is a hostname, independent of both scheme and port.
// An entry without an origin represents just that scope, never a guess at
// a URL whose site permissions could be reset.
export interface SiteEntry {
  domain: string
  origin?: string
  bytes?: number
  cookies: number
  visits: number
}
export interface SiteGroup {
  name: string
  entries: SiteEntry[]
  bytes: number
  cookies: number
  visits: number
}

// Zoom, mute and Developer Mode live in the same record as grants.
// They are neither site data nor permissions this page can remove.
export function permissionOrigins({ sites }: Pick<Profile, 'sites'>) {
  return Object.keys(sites).filter((origin) => {
    const site = sites[origin]
    return site.permissions || site.handlers?.length || site.removedPermissions
  })
}

// The deadline can interrupt a large scan. Measure origins with evidence
// of stored data first, without inventing a URL from a cookie domain.
export function quotaOrigins(activity: Map<string, number>, saved: string[], cookies: SiteCounts) {
  const hosts = new Set(cookies.map(({ domain }) => domain))
  const likely = new Set<string>()
  const recent = []
  for (const origin of activity.keys()) {
    const url = webURL(origin)
    if (!url || url.origin !== origin) continue
    if (hosts.has(url.hostname)) likely.add(origin)
    else recent.push(origin)
  }
  for (const origin of saved) if (webURL(origin)?.origin === origin) likely.add(origin)
  for (const origin of recent) likely.add(origin)
  return [...likely]
}

export function measuredSites(
  activity: Map<string, number>,
  saved: string[],
  cookies: SiteCounts,
  measured: Map<string, number>,
  partial: boolean,
): SiteInventory {
  const sites: SiteMeasure[] = []
  const known = new Set(saved)
  const hosts = new Set(cookies.map((c) => c.domain))
  const represented = new Set<string>()
  for (const [origin, bytes] of measured) if (bytes > 0) known.add(origin)
  for (const origin of known) {
    const url = webURL(origin)
    if (!url || url.origin !== origin) continue
    sites.push({ origin, bytes: measured.get(origin), visits: activity.get(origin) ?? 0 })
    represented.add(url.hostname)
  }
  // Prefer an actual recent address for a host with cookies, even if it
  // uses plain HTTP or a custom port. Never expose a history-only site.
  for (const [origin, visits] of activity) {
    const url = webURL(origin)
    if (!url || url.origin !== origin || !hosts.has(url.hostname) || represented.has(url.hostname))
      continue
    sites.push({ origin, bytes: measured.get(origin), visits })
    represented.add(url.hostname)
  }
  return { sites, cookies, partial }
}

export function siteGroups(
  inventory: SiteInventory,
  saved: string[],
  order: SiteOrder,
  filter: string,
): SiteGroup[] {
  const query = filter.trim().toLowerCase()
  const byHost = new Map<string, SiteEntry[]>()
  const current = new Set(saved)
  const cookies = new Map(inventory.cookies.map(({ domain, count }) => [domain, count]))
  const measured = new Map(inventory.sites.map((item) => [item.origin, item]))
  for (const origin of new Set([...current, ...measured.keys()])) {
    const url = webURL(origin)
    if (!url || url.origin !== origin) continue
    const domain = url.hostname
    const value = measured.get(origin)
    if (!current.has(origin) && !value?.bytes && !cookies.has(domain)) continue
    const entries = byHost.get(domain) ?? []
    entries.push({ domain, origin, bytes: value?.bytes, cookies: 0, visits: value?.visits ?? 0 })
    byHost.set(domain, entries)
  }
  for (const [domain, count] of cookies) {
    const entries = byHost.get(domain) ?? []
    if (entries.length === 1) entries[0].cookies = count
    else entries.push({ domain, cookies: count, visits: 0 })
    byHost.set(domain, entries)
  }
  const groups = new Map<string, SiteGroup>()
  const compare = (a: SiteEntry | SiteGroup, b: SiteEntry | SiteGroup) => {
    const difference = order === 'visits' ? b.visits - a.visits : 0
    const usage = order !== 'name' ? (b.bytes ?? 0) - (a.bytes ?? 0) || b.cookies - a.cookies : 0
    const label = (item: SiteGroup | SiteEntry) => ('name' in item ? item.name : item.domain)
    return (
      difference ||
      usage ||
      label(a).localeCompare(label(b)) ||
      ('origin' in a && 'origin' in b ? (a.origin ?? '').localeCompare(b.origin ?? '') : 0)
    )
  }
  for (const [domain, entries] of byHost) {
    const name = getDomain(domain, { allowPrivateDomains: true }) ?? domain
    for (const entry of entries) {
      if (query && !(entry.origin ?? domain).includes(query)) continue
      const group: SiteGroup = groups.get(name) ?? { name, entries: [], bytes: 0, cookies: 0, visits: 0 }
      group.entries.push(entry)
      group.bytes += entry.bytes ?? 0
      group.visits += entry.visits
      group.cookies += entry.cookies
      groups.set(name, group)
    }
  }
  for (const group of groups.values()) group.entries.sort(compare)
  return [...groups.values()].sort(compare)
}
