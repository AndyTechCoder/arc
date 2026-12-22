import type { Profile } from './types'
import { secureWebOrigin, webURL } from './urls'

// Standard web handlers are separate from the small set of native app
// links. A web+ scheme never authorizes a Launch Services handoff.
const schemes = new Set([
  'bitcoin',
  'ftp',
  'ftps',
  'geo',
  'im',
  'irc',
  'ircs',
  'magnet',
  'mailto',
  'matrix',
  'mms',
  'news',
  'nntp',
  'openpgp4fpr',
  'sftp',
  'sip',
  'sms',
  'smsto',
  'ssh',
  'tel',
  'urn',
  'webcal',
  'wtai',
  'xmpp',
])

export function handlerScheme(scheme: string) {
  return typeof scheme === 'string' && (schemes.has(scheme) || /^web\+[a-z]{1,60}$/.test(scheme))
}

export function protocolLabel(scheme: string) {
  if (scheme === 'mailto') return 'email'
  if (scheme === 'webcal') return 'web calendar'
  return scheme
}

export type WebHandler =
  { scheme: string; state: 'default' | 'allowed'; url: string } | { scheme: string; state: 'blocked' }

export function handlerTemplate(origin: string, scheme: string, text: string) {
  if (
    !handlerScheme(scheme) ||
    typeof text !== 'string' ||
    text.length > 8192 ||
    /[\p{Cc}\p{Cf}]|%00/iu.test(text)
  )
    return
  const url = webURL(text)
  if (
    !url ||
    url.origin !== origin ||
    secureWebOrigin(text) !== origin ||
    !url.href.slice(url.origin.length).includes('%s') ||
    url.href.length > 8192
  )
    return
  return url.href
}

export function handlerLink(text: string) {
  if (
    typeof text !== 'string' ||
    text.length > 32768 ||
    text !== text.trim() ||
    /[\p{Cc}\p{Cf}]|%00/iu.test(text)
  )
    return
  const url = URL.parse(text)
  if (!url || url.username || url.password || url.port) return
  const scheme = url.protocol.slice(0, -1)
  if (handlerScheme(scheme)) return { scheme, href: url.href }
  return
}

export function registeredHandlers(profile: Profile) {
  return Object.entries(profile.sites).flatMap(([origin, site]) =>
    (site.handlers ?? []).map((handler) => ({ origin, ...handler })),
  )
}

export function defaultHandler(profile: Profile, scheme: string) {
  if (profile.blockProtocolHandlers) return
  const match = registeredHandlers(profile).find(
    (item) => item.scheme === scheme && item.state === 'default',
  )
  if (match?.state === 'default' && handlerTemplate(match.origin, scheme, match.url) === match.url)
    return match
  return
}

// Validate both the saved template and the final address. Replace just
// the first placeholder and encode the entire serialized link once.
export function handleProtocol(profile: Profile, text: string) {
  const target = handlerLink(text)
  if (!target) return
  const match = defaultHandler(profile, target.scheme)
  if (!match) return
  const address = match.url.replace('%s', encodeURIComponent(target.href))
  if (secureWebOrigin(address) === match.origin) return address
  return
}

export const handlerLimit = 64

export function canRegisterHandler(profile: Profile, origin: string, scheme: string, url: string) {
  if (!url || profile.blockProtocolHandlers || handlerTemplate(origin, scheme, url) !== url) return false
  const existing = profile.sites[origin]?.handlers?.find((item) => item.scheme === scheme)
  if (existing)
    return existing.state !== 'blocked' && (existing.state !== 'default' || existing.url !== url)
  return registeredHandlers(profile).length < handlerLimit
}

export function removeHandler(profile: Profile, origin: string, scheme: string) {
  const site = profile.sites[origin]
  if (!site?.handlers) return
  site.handlers = site.handlers.filter((item) => item.scheme !== scheme)
  if (!site.handlers.length) delete site.handlers
  if (!Object.keys(site).length) delete profile.sites[origin]
}

export function registerHandler(
  profile: Profile,
  origin: string,
  scheme: string,
  url: string,
  allow: boolean,
) {
  if (!canRegisterHandler(profile, origin, scheme, url)) return
  removeHandler(profile, origin, scheme)
  if (allow) {
    for (const site of Object.values(profile.sites)) {
      for (const item of site.handlers ?? [])
        if (item.scheme === scheme && item.state === 'default') item.state = 'allowed'
    }
  }
  const site = (profile.sites[origin] ??= {})
  const list = (site.handlers ??= [])
  list.push(allow ? { scheme, state: 'default', url } : { scheme, state: 'blocked' })
}
