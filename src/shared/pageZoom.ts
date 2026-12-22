import { isDraft, current } from 'immer'
import type { Page, Profile } from './types'
import { webURL } from './urls'

// Blink's desktop presets. The two fractional magnifications must not be
// rounded to the nearest percentage before they reach the page.
export const zoomSteps = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  4,
  5,
]
export function pageZoom(now: number, delta: number, base = 1) {
  if (!delta) return base
  const next =
    delta > 0
      ? (zoomSteps.find((n) => n > now + 0.001) ?? 5)
      : (zoomSteps.findLast((n) => n < now - 0.001) ?? 0.25)
  // A nonstandard imported default is also a step on the way back.
  return delta > 0
    ? base > now + 0.001 && base < next
      ? base
      : next
    : base < now - 0.001 && base > next
      ? base
      : next
}
export function zoomLabel(level: number) {
  return Math.round(level * 100) + '%'
}

function valid(value: unknown): value is number {
  return typeof value === 'number' && value >= 0.25 && value <= 5
}
export function defaultZoom(profile?: Profile) {
  return valid(profile?.defaultZoom) ? profile.defaultZoom : 1
}
type HostZoom = { factor: number; origins: string[] }
const cache = new WeakMap<Profile['sites'], ReadonlyMap<string, HostZoom>>()

// Blink stores page magnification per hostname. Keep site permissions
// origin-specific, including ports and scheme. Imported records can have
// both an HTTP and an HTTPS entry for one setting.
function zoomIndex(sites: Profile['sites']) {
  const found = cache.get(sites)
  if (found) return found
  const levels = new Map<string, HostZoom>()
  for (const [origin, site] of Object.entries(sites)) {
    if (!valid(site?.zoom)) continue
    const host = webURL(origin)?.hostname
    if (!host) continue
    const current = levels.get(host)
    if (!current) levels.set(host, { factor: site.zoom, origins: [origin] })
    else {
      current.origins.push(origin)
      if (origin === 'https://' + host) current.factor = site.zoom
    }
  }
  if (Object.isFrozen(sites)) cache.set(sites, levels)
  return levels
}

export function zoomForPage(profile: Profile | undefined, page?: Pick<Page, 'url' | 'zoom'>) {
  const host = webURL(page?.url ?? '')?.hostname
  if (!host || !profile) return valid(page?.zoom) ? page.zoom : 1
  return zoomIndex(profile.sites).get(host)?.factor ?? defaultZoom(profile)
}

export function zoomExceptions(profile: Profile) {
  const base = defaultZoom(profile)
  return Array.from(zoomIndex(profile.sites), ([host, entry]) => ({ host, factor: entry.factor }))
    .filter(({ factor }) => Math.abs(factor - base) > 0.001)
    .sort((a, b) => a.host.localeCompare(b.host))
}

function clear(profile: Profile, origins: string[]) {
  for (const origin of origins) {
    const site = profile.sites[origin]
    if (!site) continue
    delete site.zoom
    if (!Object.keys(site).length) delete profile.sites[origin]
  }
}

function editableLevels(profile: Profile) {
  const sites = profile.sites
  return zoomIndex(isDraft(sites) ? current(sites) : sites)
}

export function removeZoom(profile: Profile, host: string) {
  const entry = editableLevels(profile).get(host)
  if (entry) clear(profile, entry.origins)
}

export function setPageZoom(profile: Profile, url: URL, level: number) {
  if (!valid(level)) return
  removeZoom(profile, url.hostname)
  if (Math.abs(level - defaultZoom(profile)) > 0.001) {
    profile.sites[url.origin] ??= {}
    profile.sites[url.origin].zoom = level
  }
}

export function setDefaultZoom(profile: Profile, level: number) {
  if (!valid(level)) return
  const old = defaultZoom(profile)
  for (const { factor, origins } of editableLevels(profile).values())
    if (Math.abs(factor - old) <= 0.001 || Math.abs(factor - level) <= 0.001) clear(profile, origins)
  if (level === 1) delete profile.defaultZoom
  else profile.defaultZoom = level
}
