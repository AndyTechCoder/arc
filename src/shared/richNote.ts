import type { EaselFormat, Note } from './types'
import { maximumRanges, paragraphs, readFormats, replaceText } from './easelText'
import { webURL } from './webURL'

export type NoteText = { text: string; formats: EaselFormat[] }
export type NoteBlock = 'h1' | 'h2' | 'h3' | 'orderedList' | 'unorderedList' | 'body'
export type NoteSelection = [number, number]

export function readNoteText(note: Pick<Note, 'body' | 'formats'>): NoteText {
  return { text: note.body, formats: readFormats(note.body, note.formats) }
}

export function editNote(item: NoteText, start: number, end: number, value: string) {
  return replaceText(item, start, end, value, 1_000_000)
}

export function linkAddress(input: string) {
  const value = input.trim()
  if (!value || value.length > 8192 || /[\\\s\p{Cc}\p{Bidi_Control}]/u.test(value)) return
  const url = webURL(value)?.href
  return url && url.length <= 8192 ? url : undefined
}

const isBlock = (type: EaselFormat['type']) =>
  type === 'h1' || type === 'h2' || type === 'h3' || type === 'unorderedList' || type === 'orderedList'
function apply(item: NoteText, start: number, end: number, link: boolean, mark?: EaselFormat) {
  const formats: EaselFormat[] = []
  for (const entry of item.formats) {
    const from = entry.location,
      to = from + entry.length
    if (to <= start || from >= end || !(link ? entry.type === 'link' : isBlock(entry.type)))
      formats.push(entry)
    else {
      if (from < start) formats.push({ ...entry, length: start - from })
      if (to > end) formats.push({ ...entry, location: end, length: to - end })
    }
  }
  if (mark) formats.push(mark)
  return formats.length <= maximumRanges ? { ...item, formats } : item
}

// Retain neighboring paragraphs and inline marks even if a single source
// range originally covered several lines.
export function setNoteBlock(item: NoteText, start: number, end: number, type: NoteBlock) {
  const from = start ? item.text.lastIndexOf('\n', start - 1) + 1 : 0
  const nl = item.text.indexOf('\n', Math.max(start, end - 1))
  const to = nl === -1 ? item.text.length : nl
  if (to <= from) return item
  return apply(
    item,
    from,
    to,
    false,
    type === 'body' ? undefined : { type, location: from, length: to - from },
  )
}

export function setNoteLink(item: NoteText, start: number, end: number, input: string) {
  if (end <= start || /[\r\n]/.test(item.text.slice(start, end))) return item
  const url = linkAddress(input)
  if (input && !url) return item
  return apply(
    item,
    start,
    end,
    true,
    url ? { type: 'link', location: start, length: end - start, url } : undefined,
  )
}

export function linkAt(item: NoteText, start: number, end: number) {
  return item.formats.find(
    (f) =>
      f.type === 'link' &&
      f.location <= start &&
      f.location + f.length >= end &&
      f.location + f.length > start,
  )
}

// A long text export may contain hundreds of thousands of line breaks.
// Keep such a body editable as a single text node, retaining its ranges.
export function noteParagraphs(item: NoteText) {
  if (item.text.length >= 4096 && item.text.split('\n', 4097).length > 4096) return
  return paragraphs(item.text, item.formats)
}

function literal(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\*_\x60[\]~#!|]/g, '\\$&')
}

export function richMarkdown(note: Note) {
  const rows = noteParagraphs(readNoteText(note))
  if (!rows) return literal(note.body)
  return rows
    .map(({ style, level, marker, runs }) => {
      const lead = marker
        ? '  '.repeat(level) + (marker === '•' ? '-' : marker) + ' '
        : style === 'h1'
          ? '# '
          : style === 'h2'
            ? '## '
            : style === 'h3'
              ? '### '
              : ''
      const parts: string[] = []
      let link: string | undefined
      const closeLink = () => {
        if (link) parts.push('](' + link.replace(/[()]/g, '\\$&') + ')')
        link = undefined
      }
      for (const run of runs) {
        if (run.url !== link) {
          closeLink()
          link = run.url
          if (link) parts.push('[')
        }
        let value = literal(run.text)
        if (run.italic) value = '_' + value + '_'
        if (run.bold) value = '**' + value + '**'
        if (run.strikethrough) value = '~~' + value + '~~'
        if (run.underline) value = '<u>' + value + '</u>'
        parts.push(value)
      }
      closeLink()
      return lead + parts.join('')
    })
    .join('\n')
}
