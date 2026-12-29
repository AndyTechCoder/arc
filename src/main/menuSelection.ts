import { asAddress, webURL } from '../shared/urls'

const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Only the caption is elided. Chromium's regular Mac page menu uses the
// last word boundary before 50 UTF-16 units, reserving one for the ellipsis.
// A single long word can still contain combining characters or emoji.
export function printableSelection(value: string) {
  const text = value
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()
    .toWellFormed()
  if (text.length <= 50) return text
  const prefix = text.slice(0, 100)
  const boundary = words.segment(prefix).containing(49)?.index
  const end = boundary || letters.segment(prefix).containing(49)?.index || 0
  return text.slice(0, end).trimEnd() + '…'
}

// A selection is untrusted page text. Only a complete, single web
// address can supply this action. Never resolve a selection relative to
// its page or send an application, internal or file URL to the browser.
export function selectedWebAddress(text: string) {
  if (!text || text.length > 8192 || /[\s\p{Cc}\p{Bidi_Control}\\]/u.test(text)) return
  const url = asAddress(text)
  return url ? webURL(url)?.href : undefined
}
