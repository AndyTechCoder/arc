import type { Grant, Profile } from './types'
import { blockedAt } from './sitePatterns'
import { webURL } from './webURL'

// Powerful display and input permissions are restricted to secure top
// frames. Keep plain HTTP loopback development consistent with Chromium.
export function secureControlOrigin(origin: string) {
  const url = webURL(origin)
  if (!url) return false
  if (url.protocol === 'https:') return true
  const host = url.hostname.replace(/\.$/, '')
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    /^127(\.\d+){3}$/.test(host)
  )
}

// Chromium content switches allow ordinary page behavior until blocked.
// Access to devices, private data and sensors still needs a permission.
const enabledByDefault = new Set(['javascript', 'images', 'sound', 'background-sync'])
export function permissionDefault(name: string, blocked?: string[]): Grant | undefined {
  if (blocked?.includes(name) || name === 'popups' || name === 'automatic-fullscreen') return 'deny'
  return enabledByDefault.has(name) ? 'allow' : undefined
}

// Pop-ups are blocked by default. Allow is an explicit choice, so a
// previously saved Profile never starts allowing background requests.
export function profileDefault(profile: Profile, name: string, origin?: string) {
  const blocks = origin ? blockedAt(profile, origin) : profile.blockedPermissions
  if (name === 'popups' && profile.allowPopups && !blocks?.includes(name)) return 'allow'
  return permissionDefault(name, blocks)
}

export function sitePermission(profile: Profile | undefined, origin: string, key: string) {
  return (
    siteGrant(profile?.sites[origin]?.permissions, key) ??
    permissionDefault(key, blockedAt(profile, origin))
  )
}

export function checkSiteGrants(profile: Profile | undefined, origin: string, keys: string[]) {
  return checkGrants(profile?.sites[origin]?.permissions, keys, blockedAt(profile, origin))
}

export function popupRule(profile: Profile | undefined, origin: string | undefined) {
  if (!profile || !origin) return
  const site = profile.sites[origin]?.permissions?.popups
  if (site) return site
  if (blockedAt(profile, origin)?.includes('popups')) return 'deny'
  // No rule means that only a user-initiated window may open.
  return profile.allowPopups === true ? 'allow' : undefined
}

export function permissionKeys(name: string, mediaTypes?: string[]) {
  if (name === 'media') {
    const types = mediaTypes?.filter((t) => t === 'audio' || t === 'video')
    return types?.length ? [...new Set(types)].map((t) => 'media:' + t) : ['media:audio', 'media:video']
  }
  if (name === 'geolocation-approximate') return ['geolocation']
  // Older Chromium builds issue a combined request. A decision about
  // one destination can't grant access to the other.
  if (name === 'local-network-access') return ['local-network', 'loopback-network']
  return [name]
}

export function promptPermission(unanswered: string[]) {
  if (unanswered.length <= 1) return unanswered[0]
  return unanswered.includes('loopback-network') ? 'local-network-access' : 'media'
}

export function siteGrant(grants: Record<string, Grant> | undefined, key: string) {
  return grants?.[key] ?? (key.startsWith('media:') ? grants?.media : undefined)
}

export function checkGrants(
  grants: Record<string, Grant> | undefined,
  keys: string[],
  blocked?: string[],
) {
  // Older settings may contain a joint camera/microphone permission.
  // An explicit decision for a device always takes precedence over it.
  const allowed = (key: string) => siteGrant(grants, key) ?? permissionDefault(key, blocked)
  const denied = keys.some((k) => allowed(k) === 'deny')
  const unanswered = keys.filter((k) => !allowed(k))
  return { denied, unanswered, allowed: !denied && keys.length > 0 && !unanswered.length }
}

export function setGrant(grants: Record<string, Grant>, key: string, value?: Grant) {
  if (key.startsWith('media:') && grants.media) {
    const other = key === 'media:video' ? 'media:audio' : 'media:video'
    grants[other] ??= grants.media
    delete grants.media
  }
  if (value) grants[key] = value
  else delete grants[key]
}
