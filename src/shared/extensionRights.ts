import { reviewAccess } from './extensionCompatibility'

type Manifest = {
  manifest_version?: unknown
  permissions?: unknown
  host_permissions?: unknown
  optional_permissions?: unknown
}

function strings(items: unknown) {
  return Array.isArray(items)
    ? [...new Set(items.filter((s): s is string => typeof s === 'string'))]
    : []
}

// Only offer optional APIs whose data is gated at each response and event.
// A local ledger cannot give a native Chromium API new host privileges.
export function optionalRights(manifest: Manifest) {
  const required = strings(manifest.permissions)
  return strings(manifest.optional_permissions).filter(
    (item) =>
      ((item !== 'tts' && item !== 'sidePanel' && item !== 'favicon') ||
        manifest.manifest_version === 3) &&
      [
        'tabs',
        'tabGroups',
        'sidePanel',
        'webNavigation',
        'bookmarks',
        'readingList',
        'history',
        'sessions',
        'topSites',
        'notifications',
        'downloads',
        'downloads.open',
        'downloads.ui',
        'downloads.shelf',
        'browsingData',
        'pageCapture',
        'favicon',
        'privacy',
        'fontSettings',
        'contentSettings',
        'contextMenus',
        'search',
        'tts',
      ].includes(item) &&
      !required.includes(item),
  )
}

export function declaredRights(manifest: Manifest) {
  const required = strings(manifest.permissions)
  const host = (s: string) => s === '<all_urls>' || s.includes('://')
  return {
    permissions: required.filter((s) => !host(s)),
    origins: [...new Set([...strings(manifest.host_permissions), ...required.filter(host)])],
  }
}

export function permissionSet(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const keys = Object.keys(input)
  if (keys.some((key) => key !== 'permissions' && key !== 'origins')) return
  const { permissions = [], origins = [] } = input as Record<string, unknown>
  if (
    !Array.isArray(permissions) ||
    !Array.isArray(origins) ||
    permissions.length + origins.length > 8192
  )
    return
  if (!reviewAccess(permissions, origins)) return
  return { permissions: strings(permissions), origins: strings(origins) }
}

// A host permission's path is ignored by Chromium. Check the requested
// scheme and the entire domain, including the bare host for *.example.com.
export function coversOrigin(grants: string[], pattern: string) {
  if (grants.includes(pattern)) return true
  const parts = /^(\*|https?):\/\/(\*|(?:\*\.)?[a-zA-Z0-9._-]+)\/[^\s]*$/
  const requested = parts.exec(pattern)
  if (!requested) return false
  const host = requested[2].toLowerCase()
  return grants.some((grant) => {
    if (grant === '<all_urls>') return true
    const scope = parts.exec(grant)
    if (!scope || (scope[1] !== '*' && scope[1] !== requested[1])) return false
    const site = scope[2].toLowerCase()
    return (
      site === '*' ||
      site === host ||
      (site.startsWith('*.') && (site.slice(2) === host || host.endsWith(site.slice(1))))
    )
  })
}
