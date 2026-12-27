import type { Extension } from 'electron'
import type { ExtensionInfo } from '../shared/bridge'
import { panelURL } from '../shared/extensionPanel'
import { extensionLabel } from './extensionAccess'

// The disabled row already contains name, version and declared permissions.
// Keep only the extra public manifest fields needed for management.get().
// In particular, "hosts" in the UI includes content-script matches. Chrome
// reports explicit host grants separately and ignores the path component.
type Listing = {
  shortName?: string
  versionName?: string
  explicit?: string[]
  homepage?: string
  offline?: true
  sizes?: number[]
}
type Entry = ExtensionInfo & { listing?: Listing }
function home(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 4096) return
  const url = URL.parse(raw)
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) return
  return url.href
}
function hosts(raw: unknown) {
  const values = new Set<string>()
  if (Array.isArray(raw))
    for (const pattern of raw) {
      if (typeof pattern !== 'string' || pattern.length > 4096) continue
      if (pattern === '<all_urls>') values.add(pattern)
      const match = /^((?:\*|https?|ftp|file):\/\/[^\s/@?#\\]*)\//i.exec(pattern)
      if (match) values.add(match[1].toLowerCase() + '/*')
    }
  return [...values].sort()
}
function iconSizes(keys: unknown[]) {
  return [
    ...new Set(keys.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 1024)),
  ].sort((a, b) => a - b)
}
export function disabledEntry(item: ExtensionInfo, manifest: Extension['manifest']): Entry {
  return {
    ...item,
    disabled: true,
    options: item.options ?? manifest.options_ui?.page ?? manifest.options_page,
    description:
      item.description ?? (typeof manifest.description === 'string' ? manifest.description : undefined),
    listing: {
      shortName: extensionLabel(manifest.short_name),
      versionName: extensionLabel(manifest.version_name),
      homepage: home(manifest.homepage_url),
      sizes: iconSizes(Object.keys(manifest.icons ?? {})),
      ...(manifest.offline_enabled === true && { offline: true }),
      explicit: hosts(
        manifest.manifest_version === 3 ? manifest.host_permissions : manifest.permissions,
      ),
    },
  }
}

export function disabledListing(item: Entry) {
  const extra = item.listing
  const name = extensionLabel(item.name)
  const homepage = home(extra?.homepage)
  const sizes = Array.isArray(extra?.sizes) ? iconSizes(extra.sizes) : []
  const permissions = Array.isArray(item.permissions)
    ? item.permissions.filter((key) => typeof key === 'string' && /^[a-zA-Z0-9._-]+$/.test(key))
    : []
  // Never spread a saved extension row into an API response. It has a
  // local installation path, private browser settings and artwork.
  return {
    id: item.id,
    name,
    shortName: extensionLabel(extra?.shortName) || name,
    version: extensionLabel(item.version),
    versionName: extensionLabel(extra?.versionName) || '',
    description: typeof item.description === 'string' ? item.description : '',
    optionsUrl: panelURL(item.id, item.options)?.href ?? '',
    homepageUrl: homepage ?? '',
    ...(sizes.length && {
      icons: sizes.map((size) => ({
        size,
        url: 'chrome://extension-icon/' + item.id + '/' + size + '/0',
      })),
    }),
    permissions: [...new Set(permissions)].sort(),
    hostPermissions: hosts(extra?.explicit),
    disabledReason: 'unknown',
    enabled: false,
    mayEnable: true,
    mayDisable: true,
    offlineEnabled: extra?.offline === true,
    type: 'extension',
    isApp: false,
    // Both developer and store packages run as unpacked in Electron.
    installType: 'development',
  } satisfies chrome.management.ExtensionInfo & { versionName?: string; mayEnable: true }
}
