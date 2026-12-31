import type { Profile, SitePreferences } from './types'

// Chromium stores these numbers in browser.clear_data.time_period. Five
// was an older range with no equivalent in the current Mac time picker.
export const timePeriods = [
  { id: 6, minutes: 15, label: 'Last 15 minutes' },
  { id: 0, minutes: 60, label: 'Last hour' },
  { id: 1, minutes: 1440, label: 'Last 24 hours' },
  { id: 2, minutes: 10080, label: 'Last 7 days' },
  { id: 3, minutes: 40320, label: 'Last 4 weeks' },
  { id: 4, minutes: 0, label: 'All time' },
] as const

export type TimePeriod = (typeof timePeriods)[number]['id']
export const timePeriod = (value: unknown) => timePeriods.find((t) => t.id === value)
export function periodStart(value: TimePeriod, now = Date.now()) {
  const { minutes } = timePeriod(value) ?? timePeriods[1]
  return minutes ? Math.max(0, now - minutes * 60_000) : 0
}

export function resetSiteGrants(site: SitePreferences) {
  delete site.permissions
  delete site.permissionChanges
  delete site.permissionVisits
  delete site.removedPermissions
  delete site.handlers
}

export function resetSitePermissions(p: Profile) {
  // Keep the Profile defaults, display and development preferences,
  // translation rules, Boosts and extension-managed policies.
  delete p.blockedSitePatterns
  delete p.timedSiteBlocks
  delete p.fillBlocks
  for (const [origin, site] of Object.entries(p.sites)) {
    if (
      !site.permissions &&
      !site.permissionChanges &&
      !site.handlers &&
      !site.permissionVisits &&
      !site.removedPermissions
    )
      continue
    resetSiteGrants(site)
    if (!Object.keys(site).length) delete p.sites[origin]
  }
}

// Chrome's reset works on a single Profile. Arc's pinned tabs, Favorites,
// Boosts, shortcuts, archive rules, download choices and workspace-wide
// settings are independent. Reset the default search without losing the
// user's site search definitions or activating suggestions.
export function resetBrowserSettings(p: Profile) {
  p.engine = 'Google'
  delete p.engineAliases
  delete p.removeUnusedPermissions
  delete p.preloadPages
  delete p.defaultSearchId
  delete p.extensionSearch
  delete p.siteSearchSpace
  delete p.blockedPermissions
  delete p.requestPresentation
  delete p.allowPopups
  delete p.blockProtocolHandlers
  delete p.downloadPDFs
  delete p.webLanguages
  delete p.defaultEncoding
  delete p.disableWebGL
  delete p.translation
  delete p.spellcheck
  delete p.defaultZoom
  resetSitePermissions(p)
  for (const [origin, site] of Object.entries(p.sites)) {
    delete site.zoom
    if (!Object.keys(site).length) delete p.sites[origin]
  }
}
