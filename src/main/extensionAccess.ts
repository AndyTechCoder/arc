import type { Extension } from 'electron'
import { requestsNativeMessaging, permissionLabel } from '../shared/extensionCompatibility'
import { extensionKeyword } from '../shared/extensionOmnibox'
import { searchOrigin } from '../shared/urls'

type Manifest = Extension['manifest']
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []
}
type Script = {
  matches?: string[]
  all_frames?: boolean
  match_about_blank?: boolean
  match_origin_as_fallback?: boolean
  world?: string
  exclude_matches?: string[]
  exclude_globs?: string[]
  include_globs?: string[]
}
const scripts = (manifest: Manifest): Script[] =>
  Array.isArray(manifest.content_scripts) ? manifest.content_scripts.filter(Boolean) : []

export function extensionLabel(value: unknown) {
  return typeof value === 'string'
    ? value
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .trim()
        .slice(0, 100)
    : ''
}

// A manifest may offer a destination. It cannot grant itself access to
// searches, change the Profile's home page or subscribe to keystrokes.
export function searchOverride(manifest: Manifest) {
  const provider = manifest.chrome_settings_overrides?.search_provider
  const raw = provider?.search_url
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    !raw.includes('{searchTerms}') ||
    raw.includes('%s') ||
    provider.search_url_post_params ||
    (provider.encoding !== undefined &&
      (typeof provider.encoding !== 'string' || !/^utf-?8$/i.test(provider.encoding)))
  )
    return
  const template = raw.replaceAll('{searchTerms}', '%s')
  if (/[{}\s]/.test(template)) return
  const authority = /^https:\/\/([^/?#\\]+)/i.exec(template)?.[1]
  if (!authority || authority.includes('@') || authority.includes('%s')) return
  const origin = searchOrigin(template)
  if (!origin?.startsWith('https://')) return
  const name = extensionLabel(provider.name)
  return {
    name: name && !/^__MSG_/i.test(name) ? name : new URL(origin).hostname,
    template,
  }
}

export function shortcutAccess(manifest: Manifest) {
  const keyword = extensionKeyword(manifest.omnibox?.keyword)
  return keyword ? ['Command Bar searches after typing “' + keyword + '” and pressing Tab'] : []
}

export function manifestAccess(manifest: Manifest) {
  const permissions = strings(manifest.permissions)
  const origins = (s: string) => s === '<all_urls>' || s.includes('://')
  const access = permissions.filter((s) => !origins(s))
  const hosts = [
    ...new Set([
      ...permissions.filter(origins),
      ...strings(manifest.host_permissions),
      ...scripts(manifest).flatMap((s) => strings(s.matches)),
    ]),
  ].sort()
  return {
    permissions: access,
    hosts,
    ...(requestsNativeMessaging(manifest) && { nativeMessaging: true }),
  }
}

// Display labels can combine overlapping site requests. For an update,
// keep each kind of access distinct. Granting a content script access to a
// site does not by itself approve a host permission for the same site.
export function additionalAccess(before: Manifest, after: Manifest) {
  const changes = new Set<string>()
  if (extensionKeyword(before.omnibox?.keyword) !== extensionKeyword(after.omnibox?.keyword))
    for (const shortcut of shortcutAccess(after)) changes.add(shortcut)
  for (const [field, label] of [
    ['permissions', 'Permission'],
    ['host_permissions', 'Site'],
    ['optional_permissions', 'Optional permission'],
    ['optional_host_permissions', 'Optional site'],
  ] as const) {
    const current = new Set(strings(before[field]))
    for (const value of strings(after[field]))
      if (!current.has(value))
        changes.add(
          label +
            ' · ' +
            (field === 'permissions' || field === 'optional_permissions'
              ? permissionLabel(value)
              : value),
        )
    // Non-string permissions such as USB device filters need review too.
    const extra = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x !== 'string') : [])
    if (
      extra(after[field]).length &&
      JSON.stringify(extra(after[field])) !== JSON.stringify(extra(before[field]))
    )
      changes.add(label + ' · device or service restrictions changed')
  }
  const earlier = new Map<string, Set<string>>()
  function scope(s: Script) {
    return JSON.stringify([
      !!s.all_frames,
      !!s.match_about_blank,
      !!s.match_origin_as_fallback,
      s.world || 'ISOLATED',
      strings(s.exclude_matches).sort(),
      strings(s.exclude_globs).sort(),
      strings(s.include_globs).sort(),
    ])
  }
  for (const script of scripts(before)) {
    const key = scope(script)
    const sites = earlier.get(key) ?? new Set<string>()
    for (const site of strings(script.matches)) sites.add(site)
    earlier.set(key, sites)
  }
  for (const script of scripts(after)) {
    const sites = earlier.get(scope(script))
    for (const site of strings(script.matches))
      if (!sites?.has(site)) changes.add('Page script · ' + site)
  }
  for (const [field, label] of [
    ['externally_connectable', 'Connections from websites or extensions'],
    ['chrome_url_overrides', 'Built-in browser page overrides'],
    ['chrome_settings_overrides', 'Browser settings overrides'],
    ['oauth2', 'Account permissions'],
  ] as const) {
    if (after[field] && JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      changes.add(label)
  }
  return [...changes]
}
