import type { Profile, SitePreferences } from './types'
import { setGrant, siteGrant } from './permissions'
import { webURL } from './webURL'

const day = 86_400_000
const week = 7 * day
const epoch = 11_644_473_600_000

// Chromium stores weekly buckets relative to the Windows epoch.
// A record here means a site still has a specific permission to revoke.
// It never stores a visited URL, a navigation count or the time of day.
export function permissionWeek(now: number) {
  return Math.floor((now + epoch) / week) * week - epoch
}

// Only permissions whose initial setting is Ask. Notification grants,
// ordinary content controls, external handlers and device chooser records
// have separate lifetimes. Never relax a block in this pass.
const tracked = new Set([
  'geolocation',
  'media:video',
  'media:audio',
  'clipboard-read',
  'automatic-downloads',
  'local-fonts',
  'midi',
  'idle-detection',
  'window-management',
  'keyboardLock',
  'pointerLock',
  'local-network',
  'loopback-network',
])

function allowed(site: SitePreferences, key: string) {
  return tracked.has(key) && siteGrant(site.permissions, key) === 'allow'
}

function tidy(site: SitePreferences) {
  for (const key of Object.keys(site.permissionChanges ?? {})) {
    if (!site.permissions?.[key]) delete site.permissionChanges?.[key]
  }
  for (const key of ['permissions', 'permissionChanges', 'permissionVisits'] as const) {
    if (site[key] && !Object.keys(site[key]).length) delete site[key]
  }
}

// A later explicit choice always supersedes an old review. In particular,
// a saved denial must never be replaced by clicking Allow again.
export function reconcilePermissionAges(site: SitePreferences, now: number, enabled = true) {
  const visits = site.permissionVisits
  if (visits)
    for (const key of Object.keys(visits))
      if (!allowed(site, key) || (!enabled && visits[key] !== 'keep')) delete visits[key]
  if (enabled && site.permissions) {
    for (const key of tracked) {
      if (!allowed(site, key)) continue
      const age = visits?.[key]
      if (
        age === 'keep' ||
        (typeof age === 'number' && Number.isSafeInteger(age) && age > 0 && age <= now)
      )
        continue
      ;(site.permissionVisits ??= {})[key] = permissionWeek(now)
    }
  }
  const review = site.removedPermissions
  if (review) {
    const remaining = removedChoices(site, now)
    if (!remaining.length) delete site.removedPermissions
    else if (remaining.length !== review.keys.length) review.keys = remaining
  }
  tidy(site)
}

export function removedChoices(site: SitePreferences, now = Date.now()) {
  const review = site.removedPermissions
  if (
    !review ||
    !Number.isSafeInteger(review.until) ||
    review.until <= now ||
    !Array.isArray(review.keys)
  )
    return []
  return [...new Set(review.keys.filter((key) => tracked.has(key) && !siteGrant(site.permissions, key)))]
}

export function unusedSites(profile: Profile, now = Date.now()) {
  return Object.entries(profile.sites)
    .flatMap(([origin, site]) => {
      if (!site.removedPermissions || webURL(origin)?.origin !== origin) return []
      const keys = removedChoices(site, now)
      return keys.length ? [{ origin, keys }] : []
    })
    .sort((a, b) => a.origin.localeCompare(b.origin))
}

export function afterPermissionVisit(site: SitePreferences, now: number) {
  const visits = site.permissionVisits
  if (!visits) return
  const week = permissionWeek(now)
  for (const [key, last] of Object.entries(visits)) {
    if (typeof last === 'number' && last < week && allowed(site, key)) visits[key] = week
  }
}

export function checkUnusedSite(site: SitePreferences, now: number, remove: boolean) {
  // Older workspaces have no visit metadata. Give those grants the current
  // week, even if an old change time exists. History is never queried.
  reconcilePermissionAges(site, now, remove)
  if (!remove || !site.permissions || !site.permissionVisits) return
  const revoked: string[] = []
  for (const [key, last] of Object.entries(site.permissionVisits)) {
    if (typeof last !== 'number' || last >= now - 60 * day || !allowed(site, key)) continue
    setGrant(site.permissions, key)
    delete site.permissionChanges?.[key]
    delete site.permissionVisits[key]
    revoked.push(key)
  }
  if (revoked.length) {
    const keys = [...removedChoices(site, now), ...revoked]
    site.removedPermissions = { keys, until: now + 30 * day }
  }
  tidy(site)
}

export function setPermissionCleanup(profile: Profile, enabled: boolean, now = Date.now()) {
  profile.removeUnusedPermissions = enabled
  // Disabling also stops visit tracking. Re-enabling starts a fresh
  // interval, so visits made with tracking off can't look like inactivity.
  for (const site of Object.values(profile.sites)) {
    if (site.permissions || site.permissionVisits) reconcilePermissionAges(site, now, enabled)
  }
}

export type ReviewChange = { origin: string; keys: string[]; until: number; allowedAt?: number }

export function finishPermissionReview(
  profile: Profile,
  origin: string,
  allowAgain: boolean,
  now = Date.now(),
): ReviewChange | undefined {
  const site = profile.sites[origin]
  if (!site?.removedPermissions || webURL(origin)?.origin !== origin) return
  const keys = removedChoices(site, now)
  const until = site.removedPermissions.until
  if (allowAgain)
    for (const key of keys) {
      setGrant((site.permissions ??= {}), key, 'allow')
      ;(site.permissionChanges ??= {})[key] = now
      ;(site.permissionVisits ??= {})[key] = 'keep'
    }
  delete site.removedPermissions
  if (!Object.keys(site).length) delete profile.sites[origin]
  if (keys.length) return { origin, keys, until, allowedAt: allowAgain ? now : undefined }
  return
}

// Undo can withdraw the grants made during this review. A newer decision
// from Settings or another window always wins, even at the same origin.
export function undoPermissionReview(profile: Profile, changes: ReviewChange[], now = Date.now()) {
  for (const { origin, keys, until, allowedAt } of changes) {
    if (webURL(origin)?.origin !== origin || until <= now) continue
    const site = profile.sites[origin]
    if (site?.removedPermissions || (allowedAt !== undefined && !site)) continue
    const restore: string[] = []
    for (const key of keys) {
      if (!tracked.has(key)) continue
      if (allowedAt !== undefined) {
        if (
          !site?.permissions ||
          !allowed(site, key) ||
          site.permissionVisits?.[key] !== 'keep' ||
          site.permissionChanges?.[key] !== allowedAt
        )
          continue
        setGrant(site.permissions, key)
        delete site.permissionVisits[key]
        delete site.permissionChanges[key]
      }
      if (!siteGrant(site?.permissions, key)) restore.push(key)
    }
    if (restore.length) {
      const target = (profile.sites[origin] ??= {})
      target.removedPermissions = { keys: restore, until }
      tidy(target)
    }
  }
}
