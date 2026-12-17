import type { Grant } from './types'

export function permissionKeys(name: string, mediaTypes?: string[]) {
  if (name === 'media') {
    const types = mediaTypes?.filter((t) => t === 'audio' || t === 'video')
    return types?.length ? [...new Set(types)].map((t) => 'media:' + t) : ['media:audio', 'media:video']
  }
  if (name === 'geolocation-approximate') return ['geolocation']
  if (name === 'local-network-access') return ['local-network']
  return [name]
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
  const allowed = (key: string) =>
    siteGrant(grants, key) ?? (blocked?.includes(key) ? 'deny' : undefined)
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
