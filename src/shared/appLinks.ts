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

function parseAppLink(text: string) {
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

// Chromium's Copy Email Address removes the query before decoding the
// recipient path. Neither a copied address nor its message is a request
// to launch an application. In particular, keep literal '+' characters.
export function emailAddressToCopy(text: string) {
  if (!/^mailto:/i.test(text) || /^mailto:[/\\]/i.test(text)) return
  const link = parseAppLink(text)
  if (link?.scheme !== 'mailto:') return
  const url = new URL(link.href)
  if (url.host || url.hash) return
  try {
    const recipient = decodeURIComponent(url.pathname)
    if (!recipient.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(recipient)) return
    return recipient
  } catch {
    return
  }
}

// An email link from another application is not a request from a trusted
// page. Only handle ordinary compose fields. In particular do not pass
// file or attachment directives to a desktop mail application.
export function incomingEmail(text: string) {
  const target = parseAppLink(text)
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

// Preserve familiar search operators even without a space after the colon.
// A deliberately selected Site Search is handled separately by the field.
const searchOperator =
  /^(?:after|before|allinanchor|allintext|allintitle|allinurl|around|author|cache|contains|country|date|define|domain|ext|feed|filetype|group|has|hasfeed|imagesize|in|inanchor|info|intext|intitle|inurl|ip|is|lang|language|link|loc|location|map|movie|near|related|site|source|stocks|tag|title|url|weather)$/

// An incomplete or out-of-range device URL can contain a private path.
// Keep an overflowing port out of searches. Check recognized application
// schemes separately so a phone number can still go to the right handler.
export function invalidWebPort(value: string) {
  if (!value.includes(':')) return false
  const port = /^([\p{L}\p{M}\d._。．｡-]+|\[[0-9a-f:.]+\]):(\d{5,})(?:[/?#]|$)/iu.exec(value)
  return !!port && !searchOperator.test(port[1].toLowerCase()) && Number(port[2]) > 65535
}

// Typing an app link is never permission to start any installed application.
// An unrecognized protocol needs the same protection from search fallback.
export function appAddress(text: string) {
  const value = text.trim()
  const match = /^([a-z][\w+.-]*):/i.exec(value)
  if (!match) return
  const name = match[1].toLowerCase()
  const rest = value.slice(match[0].length)
  if (
    /^(?:http|https|file|arc-file|about|arc|chrome|chrome-extension|chrome-untrusted|devtools|view-source|javascript|vbscript|data|blob)$/.test(
      name,
    )
  )
    return
  if (
    name === 'todoist' ||
    name.startsWith('web+') ||
    handlerScheme(name) ||
    isAppScheme(name + ':') ||
    /^[/\\]{2}/.test(rest)
  )
    return name
  // Scheme-specific paths need not start with two slashes. Keep those
  // addresses local too. A host followed by a numeric port is still a URL,
  // and a sentence with a colon and space is still a search.
  if (!rest || /^\s|^\d+(?:[/?#]|$)/.test(rest) || searchOperator.test(name)) return
  if (!/\s/.test(rest) || /^[\\/]|[?@#%]/.test(rest)) return name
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
  if (link) return { ...link, label: schemes[link.scheme] }
  return undefined
}

// Apply the same operation limits to web page clicks and to typed links.
// A remembered app choice only identifies the receiver.
export function appLink(text: string) {
  const link = parseAppLink(text)
  if (!link || text.includes('\\') || link.href.length > 32768) return
  const { scheme, href } = link
  const url = new URL(href)
  if (scheme === 'mailto:') {
    if (!incomingEmail(href)) return
  } else if (
    scheme === 'tel:' ||
    scheme === 'sms:' ||
    scheme === 'facetime:' ||
    scheme === 'facetime-audio:'
  ) {
    if (url.host || url.hash || href.startsWith(scheme + '//')) return
    // A formatted number often reaches the browser with spaces and the
    // international prefix escaped. Validate the decoded recipient, then
    // hand off the original encoding so the text of the draft is intact.
    try {
      const address = decodeURIComponent(url.pathname)
      const draft = scheme === 'sms:' && /^\?body=[^&]+$/.test(url.search)
      const email = scheme.startsWith('facetime') && /^[\w.+-]+@[\w.-]+$/.test(address)
      const number = /^\+?[\d(). -]{1,48}$/.test(address) && /\d/.test(address)
      const compose = !address && draft
      if (!email && !number && !compose) return
      if (url.search && !draft) return
      if (draft && /\p{Cc}/u.test(decodeURIComponent(url.search).replace(/[\n\r\t]/g, ''))) return
    } catch {
      return
    }
  } else if (scheme === 'spotify:') {
    if (!/^spotify:(?:track|album|playlist|artist|episode|show):[a-z0-9]{1,96}$/i.test(href)) return
  } else if (!['music.apple.com', 'itunes.apple.com'].includes(url.hostname.toLowerCase())) return
  return link
}
