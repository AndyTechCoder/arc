import { displayURL, hostOf } from './urls'
import { pageLabel } from './tabTitles'
import type { Bookmark } from './types'

export interface PinNames {
  filtered: string
  rewritten: string
}

// Titles are untrusted. Keep a single line, and strip direction overrides
// without disturbing word shaping, combining marks or emoji joiners.
export function plainLabel(value: unknown, max = 160) {
  if (typeof value !== 'string') return ''
  const text = value
    .slice(0, 4096)
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim()
  return text.length <= max && /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(text) ? text : ''
}

export function pinInput(page: Bookmark) {
  const host = hostOf(page.url)
  const title = plainLabel(pageLabel(page), 512)
  if (!host || !title || title === displayURL(page.url)) return
  return { host, title }
}

const utility =
  /^(?:personal apps|sign in|log in|dashboard|home(?: page)?|overview|welcome|untitled|settings|search results?)$/i
const separator = /\s+(?:[-–—›‹|‣·»«•]{1,2})\s+/
const stop = /^(?:and|or|a|an|for|in|with|the|to|on|of|from|how|this|what|is|at|by|are|why|where)$/i
function shortTitle(title: string) {
  const words = title.split(' ')
  if (words.length <= 3) return title
  const subject = words.filter((w) => !stop.test(w))
  if (subject.length < 2) return title
  return subject
    .slice(0, 3)
    .join(' ')
    .replace(/[,;:…]$/u, '')
}

export function pinNames(
  { host, title }: { host: string; title: string },
  model?: Record<string, unknown>,
): PinNames {
  const filtered = plainLabel(model?.filtered)
  const rewritten = plainLabel(model?.rewritten, 96)
  if (filtered || rewritten) return { filtered, rewritten }
  const parts = title
    .replace(/^\(\d+\+?\)\s+/, '')
    .split(separator)
    .filter(Boolean)
  let main = parts[0] || title
  if (parts.length > 1) {
    const site = main.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (
      utility.test(main) ||
      (site.length > 2 && host.split('.').includes(site)) ||
      (title.includes(' ‹ ') && parts.at(-1) === 'WordPress')
    )
      main = parts[1]
    else if (/\bNews$/i.test(parts.at(-1)!) && main.split(' ').length <= 2 && !/\bnews\b/i.test(main))
      main += ' News'
  }
  main = main.replace(/^(?:welcome to|official site of|explore|buy now:|shop now:)\s+/i, '') || title
  return { filtered: main, rewritten: shortTitle(main) }
}

// Compare grapheme counts first. Of the remaining candidates use the
// widest that fits. When neither fits choose the narrower one.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export function bestPinName(
  { filtered, rewritten }: PinNames,
  width: number,
  measure: (s: string) => number,
) {
  if (!filtered || !rewritten) return filtered || rewritten
  if (Array.from(graphemes.segment(filtered)).length < Array.from(graphemes.segment(rewritten)).length)
    return filtered
  const a = measure(filtered),
    b = measure(rewritten)
  if (a === b) return filtered
  const [narrow, wide] = a < b ? [filtered, rewritten] : [rewritten, filtered]
  return Math.max(a, b) <= width ? wide : narrow
}
