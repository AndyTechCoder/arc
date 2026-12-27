import type { EaselFormat, EaselObject } from './types'
import { webURL } from './urls'

const blocks = ['h1', 'h2', 'h3', 'orderedList', 'unorderedList'] as const
const marks = ['bold', 'italic', 'underline', 'strikethrough'] as const
const supported: readonly string[] = [...blocks, ...marks, 'link']
export type Mark = (typeof marks)[number]
type Block = (typeof blocks)[number]
export interface EaselRun {
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  strikethrough: boolean
  url?: string
}
export interface Paragraph {
  runs: EaselRun[]
  style?: Block
  level: number
  marker?: string
}
export const maximumRanges = 4096
const insidePair = (text: string, i: number) =>
  i > 0 && i < text.length && /[\ud800-\udbff]/.test(text[i - 1]) && /[\udc00-\udfff]/.test(text[i])

// Arc exports NSRanges in UTF-16 code units, the same units used by
// selection offsets and String.slice. Keep only the portable attributes.
export function readFormats(text: string, input: unknown): EaselFormat[] {
  const clean: EaselFormat[] = []
  if (!Array.isArray(input)) return clean
  for (const raw of input.slice(0, maximumRanges)) {
    if (!raw || typeof raw !== 'object') continue
    const { type, location, length, level, url } = raw
    if (
      !supported.includes(type) ||
      !Number.isSafeInteger(location) ||
      !Number.isSafeInteger(length) ||
      location < 0 ||
      length < 1
    )
      continue
    const end = location + length
    if (end > text.length || insidePair(text, location) || insidePair(text, end)) continue
    const range: EaselFormat = { type, location, length }
    if (type === 'orderedList' || type === 'unorderedList') {
      if (Number.isInteger(level) && level > 0) range.level = Math.min(12, level)
    } else if (type === 'link') {
      const shown = url ?? text.slice(location, end).trim()
      if (typeof shown !== 'string' || shown.length > 8192 || /[\u0000-\u001f\u007f]/.test(shown))
        continue
      const href = webURL(
        !url && !/^[a-z][a-z0-9+.-]*:/i.test(shown) && !/\s/.test(shown) ? 'https://' + shown : shown,
      )
      if (!href) continue
      range.url = href.href
    }
    clean.push(range)
  }
  return clean
}

// Split once at line breaks and style boundaries. Scanning every range for
// each character makes imported long notes pause on every zoom and pan.
export function paragraphs(text: string, formats: EaselFormat[]): Paragraph[] {
  type Event = { offset: number; format: EaselFormat; on: boolean }
  const events: Event[] = []
  for (const format of formats) {
    events.push(
      { offset: format.location, format, on: true },
      { offset: format.location + format.length, format, on: false },
    )
  }
  events.sort((a, b) => a.offset - b.offset || Number(a.on) - Number(b.on))
  const active = new Map<string, Set<EaselFormat>>()
  let cursor = 0
  const advance = (at: number) => {
    while (cursor < events.length && events[cursor].offset <= at) {
      const { format, on } = events[cursor++]
      const key = blocks.includes(format.type as Block) ? 'block' : format.type
      const group = active.get(key) ?? new Set<EaselFormat>()
      if (on) group.add(format)
      else group.delete(format)
      active.set(key, group)
    }
  }
  const first = (key: string) => active.get(key)?.values().next().value
  const result: Paragraph[] = []
  let start = 0,
    ordered = 0
  while (start <= text.length) {
    const nl = text.indexOf('\n', start)
    const end = nl === -1 ? text.length : nl
    advance(start)
    let block = first('block')
    const runs: EaselRun[] = []
    for (let i = start; i < end;) {
      advance(i)
      block ??= first('block')
      const next = Math.min(end, events[cursor]?.offset ?? end)
      runs.push({
        text: text.slice(i, next),
        bold: !!first('bold'),
        italic: !!first('italic'),
        underline: !!first('underline'),
        strikethrough: !!first('strikethrough'),
        url: first('link')?.url,
      })
      i = next
    }
    const style = block?.type as Block | undefined
    if (style !== 'orderedList') ordered = 0
    const marker =
      style === 'orderedList' ? ++ordered + '.' : style === 'unorderedList' ? '•' : undefined
    result.push({ runs, style, marker, level: block?.level ?? 0 })
    start = end + 1
  }
  return result
}

// Carry formatting with the text on either side of one input operation.
// A selected word keeps its style when replaced. A link never grows over
// the following space, and deleting an entire range removes the mark.
type FormattedText = Pick<EaselObject, 'text' | 'formats'>
export function replaceText<T extends FormattedText>(
  item: T,
  start: number,
  end: number,
  insertion: string,
  maximum = 100_000,
): T {
  const old = item.text ?? ''
  const limit = Math.max(0, maximum - old.length + end - start)
  const value = insertion.slice(0, insidePair(insertion, limit) ? limit - 1 : limit)
  const text = old.slice(0, start) + value + old.slice(end)
  const delta = value.length - (end - start)
  const formats: EaselFormat[] = []
  for (const f of item.formats ?? []) {
    const a = f.location,
      b = a + f.length
    if (b <= start) {
      const extend = b === start && end === start && f.type !== 'link' && !value.includes('\n')
      formats.push(extend ? { ...f, length: f.length + value.length } : f)
    } else if (a >= end) {
      formats.push({ ...f, location: a + delta })
    } else {
      if (a >= start && b <= end && (a > start || b < end)) continue
      const location = Math.min(start, a)
      const length = Math.max(start + value.length, b + delta) - location
      if (length > 0) formats.push({ ...f, location, length })
    }
  }
  return { ...item, text, formats }
}

export function toggleMark<T extends FormattedText>(item: T, mark: Mark, start: number, end: number): T {
  if (end <= start || !item.formats) return item
  const formats: EaselFormat[] = []
  const covered = item.formats.some(
    (f) => f.type === mark && f.location <= start && f.location + f.length >= end,
  )
  for (const f of item.formats) {
    const last = f.location + f.length
    if (f.type !== mark || last <= start || f.location >= end) formats.push(f)
    else {
      if (f.location < start) formats.push({ ...f, length: start - f.location })
      if (last > end) formats.push({ ...f, location: end, length: last - end })
    }
  }
  if (!covered) formats.push({ type: mark, location: start, length: end - start })
  return formats.length <= maximumRanges ? { ...item, formats } : item
}
