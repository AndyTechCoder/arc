import type { Grant, Profile, SitePreferences } from './types'
import { secureControlOrigin, setGrant, siteGrant } from './permissions'
import { activeSiteBlocks, contentPattern, patternLimit, setPatternBlock } from './sitePatterns'
import { notePermissionChanges } from './siteActivity'
import { asAddress, webURL } from './urls'

export function editSiteSettings(p: Profile, origin: string, edit: (site: SitePreferences) => void) {
  const site = (p.sites[origin] ??= {})
  const timed = p.timedSiteBlocks?.[origin]
  const before = { ...site.permissions }
  edit(site)
  notePermissionChanges(site, before, Date.now(), p.removeUnusedPermissions)
  if (timed)
    for (const key of Object.keys(timed)) {
      if (siteGrant(before, key) !== siteGrant(site.permissions, key))
        setPatternBlock(p, origin, key, false)
    }
  if (site.permissions && !Object.keys(site.permissions).length) delete site.permissions
  if (!Object.keys(site).length) delete p.sites[origin]
}

export type Exception = {
  site: string
  grant: Grant
  // Arc and Chromium also store restrictions for whole families of sites.
  pattern: boolean
  until?: number
}

export function canAllowSite(key: string, site: string) {
  return (key !== 'keyboardLock' && key !== 'automatic-fullscreen') || secureControlOrigin(site)
}

function stillPresent(p: Profile, key: string, row: Exception) {
  if (!row.pattern) return siteGrant(p.sites[row.site]?.permissions, key) === row.grant
  if (row.until === undefined) return !!p.blockedSitePatterns?.[row.site]?.includes(key)
  return (
    p.timedSiteBlocks?.[row.site]?.[key] === row.until &&
    row.until > Date.now() &&
    !p.blockedSitePatterns?.[row.site]?.includes(key)
  )
}

// Do not turn a broad block into a broad permission. A submitted exception
// always names either one web origin or a separately validated deny pattern.
export function readException(
  p: Profile,
  key: string,
  grant: Grant,
  raw: string,
  previous?: Exception,
): Exception | string {
  if (previous && (!stillPresent(p, key, previous) || previous.until !== undefined))
    return 'This rule changed. Close the dialog and check the list again.'
  const input = raw.trim()
  if (!input || input.length > 2048 || /[\\@\s\p{Cc}\p{Bidi_Control}]/u.test(input))
    return 'Not a valid web address'
  if (input.includes('*')) {
    if (grant !== 'deny') return 'Enter a single site to allow access.'
    const scope = contentPattern(input.replace(/^(https?:\/\/)?\*\./i, '$1[*.]'))
    if (!scope || !('pattern' in scope)) return 'Enter a site or a pattern such as [*.]example.com.'
    const blocks = activeSiteBlocks(p)
    const replacesLast = previous?.pattern && blocks[previous.site]?.length === 1
    if (!blocks[scope.pattern] && !replacesLast && Object.keys(blocks).length >= patternLimit)
      return 'Remove another rule before adding a site pattern.'
    if (previous && previous.site !== scope.pattern && blocks[scope.pattern]?.includes(key))
      return 'This site already has a rule.'
    return { site: scope.pattern, grant, pattern: true }
  }
  const url = webURL(asAddress(input) ?? '')
  if (
    !url ||
    !url.hostname ||
    url.hostname.length > 253 ||
    url.hostname.startsWith('.') ||
    url.hostname.includes('..')
  )
    return 'Not a valid web address'
  if (
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    /[?#]/.test(input) ||
    /\/.+/.test(input.replace(/^https?:\/\//i, ''))
  )
    return 'Enter a site address without a path, such as https://example.com.'
  if (grant === 'allow' && !canAllowSite(key, url.origin)) return 'Enter a secure site address.'
  if (previous && previous.site !== url.origin && siteGrant(p.sites[url.origin]?.permissions, key))
    return 'This site already has a rule.'
  return { site: url.origin, grant, pattern: false }
}

function update(p: Profile, key: string, row: Exception, remove: boolean) {
  if (row.pattern) setPatternBlock(p, row.site, key, !remove)
  else
    editSiteSettings(p, row.site, (site) =>
      setGrant((site.permissions ??= {}), key, remove ? undefined : row.grant),
    )
}

export function removeException(p: Profile, key: string, row: Exception) {
  if (stillPresent(p, key, row)) update(p, key, row, true)
}

// Revalidate in the same workspace change as the removal. A second window
// may have edited a rule while this dialog was open.
export function saveException(
  p: Profile,
  key: string,
  grant: Grant,
  input: string,
  previous?: Exception,
) {
  const next = readException(p, key, grant, input, previous)
  if (typeof next === 'string') return next
  if (previous && (previous.site !== next.site || previous.pattern !== next.pattern))
    update(p, key, previous, true)
  update(p, key, next, false)
  return undefined
}
