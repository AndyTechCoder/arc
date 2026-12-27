import { handlerScheme } from './protocolNames'

// Restrict OS handoff to known communications and media schemes. A
// registration in Launch Services alone doesn't make a URL safe to open.
const schemes = {
  'mailto:': 'email',
  'tel:': 'phone',
  'sms:': 'text message',
  'facetime:': 'FaceTime',
  'facetime-audio:': 'FaceTime Audio',
  'spotify:': 'Spotify',
  'music:': 'Apple Music',
  'musics:': 'Apple Music',
  'itms:': 'iTunes Store',
  'itmss:': 'iTunes Store',
} as const
export type AppScheme = keyof typeof schemes

export function isAppScheme(scheme: string): scheme is AppScheme {
  return Object.hasOwn(schemes, scheme)
}

export function appLink(text: string) {
  if (
    typeof text !== 'string' ||
    !text ||
    text.length > 32768 ||
    text !== text.trim() ||
    /[\p{Cc}\p{Cf}]|%00/iu.test(text)
  )
    return
  const url = URL.parse(text)
  if (!url || !isAppScheme(url.protocol) || url.username || url.password || url.port) return
  return { scheme: url.protocol, href: url.href }
}

export function appGrant(scheme: AppScheme, name: string) {
  return 'open:' + scheme + name
}

export function appGrantLabel(key: string) {
  const result = /^open:([a-z-]+:)(.+)$/.exec(key)
  if (!result || !isAppScheme(result[1])) return
  return 'Open ' + schemes[result[1]] + ' links in ' + result[2]
}

// An email link from another application is not a request from a trusted
// page. Only handle ordinary compose fields. In particular do not pass
// file or attachment directives to a desktop mail application.
export function incomingEmail(text: string) {
  const target = appLink(text)
  if (target?.scheme !== 'mailto:' || target.href.length > 32768 || /^mailto:[/\\]/i.test(text)) return
  const url = new URL(target.href)
  if (url.host || url.hash) return
  const recipients: string[] = []
  try {
    const to = decodeURIComponent(url.pathname)
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(to)) return
    if (to) recipients.push(to)
    // mailto is not form data. A plus in a recipient is a literal plus.
    for (const pair of url.search.slice(1).split('&')) {
      if (!pair) continue
      const index = pair.indexOf('=')
      if (index < 1) return
      const field = pair.slice(0, index).toLowerCase()
      const value = decodeURIComponent(pair.slice(index + 1))
      if (field === 'body') {
        if (/\p{Cc}/u.test(value.replace(/[\n\r\t]/g, ''))) return
        continue
      }
      if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return
      if (field === 'subject') continue
      if (field !== 'to' && field !== 'cc' && field !== 'bcc') return
      if (value) recipients.push((field === 'to' ? '' : field.toUpperCase() + ' ') + value)
    }
  } catch {
    return
  }
  const names = recipients.join(', ')
  return { href: target.href, recipients: names.length > 170 ? names.slice(0, 169) + '…' : names }
}

// Typing an app link is never permission to start any installed application.
// An unrecognized protocol needs the same protection from search fallback.
export function appAddress(text: string) {
  const match = /^([a-z][\w+.-]*):/i.exec(text.trim())
  if (!match) return
  const name = match[1].toLowerCase()
  if (
    /^(?:http|https|file|arc-file|about|arc|chrome|chrome-extension|devtools|view-source|javascript|vbscript|data|blob)$/.test(
      name,
    )
  )
    return
  if (
    name === 'todoist' ||
    name.startsWith('web+') ||
    handlerScheme(name) ||
    isAppScheme(name + ':') ||
    /^[/\\]{2}/.test(text.trim().slice(match[0].length))
  )
    return name
  return undefined
}

export function typedApplication(input: string) {
  const text = input.trim()
  const name = appAddress(text)
  if (!name || text.length > 32768 || /[\p{Cc}\p{Cf}\\]|%00/iu.test(text)) return
  if (name === 'todoist') {
    // Limit this shortcut to opening the app or one of its views.
    if (!/^todoist:\/\/(?:(?:inbox|today|upcoming|search|projects)\/?)?$/i.test(text)) return
    return { scheme: 'todoist:' as const, label: 'Todoist', href: new URL(text).href }
  }
  const link = appLink(text)
  if (!link) return
  const {scheme,href} = link
  const url = new URL(href)
  if (scheme === 'mailto:') {
    if (!incomingEmail(href)) return
  } else if (scheme==='tel:' || scheme==='sms:' || scheme==='facetime:' || scheme==='facetime-audio:') {
    if (url.host || url.hash || href.startsWith(scheme+'//')) return
    const address = url.pathname
    const email = scheme.startsWith('facetime') && /^[\w.+-]+@[\w.-]+$/.test(address)
    if (!email && !/^\+?[\d(). -]{1,48}$/.test(address)) return
    if (url.search && (scheme!=='sms:' || !/^\?body=[^&]*$/.test(url.search))) return
  } else if (scheme==='spotify:') {
    if (!/^spotify:(?:track|album|playlist|artist|episode|show):[a-z0-9]{1,96}$/i.test(href)) return
  } else if (!['music.apple.com','itunes.apple.com'].includes(url.hostname.toLowerCase())) return
  return {scheme,label:schemes[scheme],href}
}
