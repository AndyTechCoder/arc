import type { Page, Profile, Tab } from './types'
import { webURL } from './urls'

export type BadgeApp = 'gmail' | 'x' | 'whatsapp'

function source(address: string): { host: string; app: BadgeApp } | undefined {
  const url = webURL(address)
  if (!url || url.protocol !== 'https:' || url.port) return
  const host = url.hostname
  if (host === 'mail.google.com') return { host, app: 'gmail' }
  if (host === 'web.whatsapp.com') return { host, app: 'whatsapp' }
  if (/^(?:(?:mobile|www)\.)?(?:twitter|x)\.com$/.test(host)) return { host, app: 'x' }
  return undefined
}

export function badgeSite(page: Page) {
  return source(page.home?.url ?? page.url)
}

export function countedTitle(app: BadgeApp, title: string) {
  // Gmail's translated mailbox name precedes the count. A parenthesized
  // number in a message subject or in an X display name isn't an indicator.
  const clean = title.replace(/\p{Bidi_Control}/gu, '').trim()
  const match =
    app === 'gmail'
      ? /^.+?\s+\(([\p{Nd},.\u066c\u00a0\u202f]+)\+?\)(?=\s*[-–—]|$)/u.exec(clean)
      : /^\(([\p{Nd},.\u066c\u00a0\u202f]+)\+?\)(?=\s|$)/u.exec(clean)
  if (!match) return false
  if (/[1-9]/.test(match[1])) return true
  // Unicode encodes decimal digits in contiguous sets of ten, starting at
  // zero. This also handles adjacent sets, e.g. mathematical bold + italic.
  const decimal = /\p{Nd}/u
  for (const char of match[1]) {
    if (char === '0' || !decimal.test(char)) continue
    const code = char.codePointAt(0)!
    let first = code
    while (decimal.test(String.fromCodePoint(first - 1))) first--
    if ((code - first) % 10) return true
  }
  return false
}

export function unreadBadge(item: Tab, profile: Pick<Profile, 'badgingDisabledHosts'>) {
  for (const page of item.pages) {
    const site = badgeSite(page)
    if (!site || profile.badgingDisabledHosts?.includes(site.host)) continue
    if (page.home && page.url !== page.home.url && source(page.url)?.app !== site.app) continue
    if (countedTitle(site.app, page.title)) return site.app
  }
  return undefined
}
export function setBadging(profile: Profile, host: string, enabled: boolean) {
  const disabled = new Set(profile.badgingDisabledHosts)
  if (enabled) disabled.delete(host)
  else disabled.add(host)
  if (disabled.size) profile.badgingDisabledHosts = [...disabled]
  else delete profile.badgingDisabledHosts
}
