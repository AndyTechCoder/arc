import punycode from 'punycode/punycode.js'
import { webURL } from './webURL'

export const nonASCII = /[^\x00-\x7f]/

// Keep a title's spelling, including meaningful accents. Two canonically
// equivalent spellings and the two forms of Greek sigma compare alike.
export function searchText(value: string) {
  const lower = value.toLowerCase()
  return nonASCII.test(lower) ? lower.normalize('NFC').replaceAll('ς', 'σ') : lower
}

// A secondary search key only. Keep the ASCII host for display, inline
// completion and navigation. Never turn URL paths into host aliases.
export function internationalHost(url: string) {
  if (!/xn--/i.test(url)) return ''
  const host = webURL(url)?.hostname
  if (!host || host.length > 254 || !/(?:^|\.)xn--/.test(host)) return ''
  if (host.split('.').some((label) => label.length > 63)) return ''
  try {
    const unicode = punycode.toUnicode(host)
    if (
      !nonASCII.test(unicode) ||
      /[\p{Cc}\p{Bidi_Control}]/u.test(unicode) ||
      webURL('https://' + unicode)?.hostname !== host
    )
      return ''
    return searchText(unicode.replace(/^www\./, ''))
  } catch {
    return ''
  }
}
