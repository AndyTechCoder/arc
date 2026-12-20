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
