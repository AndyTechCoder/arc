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
