import { Parser } from 'htmlparser2'
import { imageSlot, noteImages } from '../../shared/noteImages'
import { readNotePNG } from './notePNG'
import { maximumRanges, readFormats } from '../../shared/easelText'
import { linkAddress } from '../../shared/richNote'
import type { EaselFormat } from '../../shared/types'
import { label, SwitchError } from './files'

const excluded = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'iframe',
  'object',
  'embed',
  'template',
  'svg',
  'math',
  'audio',
  'video',
  'canvas',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'title',
])
const block = new Set([
  'article',
  'section',
  'header',
  'footer',
  'main',
  'aside',
  'blockquote',
  'div',
  'p',
  'pre',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'table',
])
const marks = ['bold', 'italic', 'underline', 'strikethrough'] as const
type Styling = Partial<Record<(typeof marks)[number] | 'pre' | 'hidden', boolean>>
type Context = Styling & {
  url?: string
  paragraph?: 'orderedList' | 'unorderedList' | 'h1' | 'h2' | 'h3'
  list?: 'orderedList' | 'unorderedList'
  depth: number
  start: number
  metadata?: 'style' | 'title'
  head?: boolean
}

// NSAttributedString exports use simple class rules (p.p1, span.s2).
// Interpret four text attributes, spacing and visibility. No CSS string
// from this file ever becomes a stylesheet or a renderer style.
function styling(value: string) {
  const styles: Styling = {}
  for (const entry of value.toLowerCase().split(';')) {
    const [key, raw] = entry.split(':', 2)
    if (!raw) continue
    const v = raw.trim()
    switch (key.trim()) {
      case 'font':
      case 'font-weight':
      case 'font-style':
        if (/\b(?:bold|[6-9]00)\b/.test(v)) styles.bold = true
        if (/\b(?:italic|oblique)\b/.test(v)) styles.italic = true
        break
      case 'text-decoration':
      case 'text-decoration-line':
        if (/\bunderline\b/.test(v)) styles.underline = true
        if (/\bline-through\b/.test(v)) styles.strikethrough = true
        break
      case 'white-space':
        if (/^pre(?:-wrap)?$/.test(v)) styles.pre = true
        break
      case 'visibility':
        if (v.startsWith('hidden')) styles.hidden = true
        break
      case 'display':
        if (v.startsWith('none')) styles.hidden = true
        break
    }
  }
  return styles
}

export type AttachPNG = (source: string, add: (png: string) => boolean) => boolean

// Parse an inert byte stream, never a browsing context. Convert supported
// elements directly to text and UTF-16 ranges. The only destinations are
// explicit, validated web links which require a click after importing.
export function readHTMLNote(source: string, fallback: string, attach?: AttachPNG) {
  // A base element can turn a local-looking path into an external URL.
  if (attach && /<base[\s/>]/i.test(source)) attach = undefined
  const stack: Context[] = [{ depth: 0, start: 0 }]
  const classes = new Map<string, Styling>()
  const formats: EaselFormat[] = []
  const pictures = noteImages()
  const latest = new Map<string, EaselFormat>()
  const chunks: string[] = []
  let size = 0,
    nodes = 0,
    title = '',
    css = '',
    omitted = 0
  let recognized = false,
    newline = true,
    gap: Context | undefined
  function range(type: EaselFormat['type'], length: number, level?: number, url?: string) {
    const previous = latest.get(type)
    if (
      previous &&
      previous.location + previous.length === size &&
      previous.level === level &&
      previous.url === url
    ) {
      previous.length += length
      return
    }
    if (formats.length >= maximumRanges) {
      omitted++
      return
    }
    const mark: EaselFormat = {
      type,
      length,
      location: size,
      ...(level && { level }),
      ...(url && { url }),
    }
    formats.push(mark)
    latest.set(type, mark)
  }
  function put(text: string, context?: Context) {
    if (!text) return
    if (context) {
      const { paragraph, depth, url } = context
      if (paragraph)
        range(paragraph, text.length, paragraph.endsWith('List') && depth > 1 ? depth - 1 : undefined)
      for (const type of marks) if (context[type]) range(type, text.length)
      if (url) range('link', text.length, undefined, url)
    }
    chunks.push(text)
    size += text.length
    newline = text.endsWith('\n')
    // At most a 200-character title and two line breaks can disappear
    // when the exported heading and trailing newline are removed below.
    if (size > 1_000_000 + 200 + 2)
      throw new SwitchError('A formatted Note is over one million characters.')
  }
  function line(force = false) {
    gap = undefined
    if (force || !newline) put('\n')
  }
  function append(text: string, context: Context) {
    if (context.pre) {
      gap = undefined
      put(text, context)
      return
    }
    const collapsed = text.replace(/[ \n\t\f]+/g, ' ')
    const visible = collapsed.replace(/^ | $/g, '')
    if (!newline && collapsed.startsWith(' ')) gap ??= context
    if (!visible) return
    if (gap) put(' ', gap)
    put(visible, context)
    gap = collapsed.endsWith(' ') ? context : undefined
  }
  const parser = new Parser({
    onopentag(name, attrs) {
      if (++nodes > 100_000 || stack.length > 128)
        throw new SwitchError('The formatted Note is too complex to read.')
      const parent = stack.at(-1)!
      const next: Context = {
        ...parent,
        start: size,
        metadata: undefined,
        head: name === 'head' && !parent.hidden,
      }
      stack.push(next)
      if (((name === 'title' && !title) || name === 'style') && (!parent.hidden || parent.head)) {
        next.metadata = name
        if (name === 'style') css = ''
      }
      for (const key of (attrs.class ?? '').split(/\s+/).slice(0, 12)) {
        Object.assign(next, classes.get('.' + key), classes.get(name + '.' + key))
      }
      if (attrs.style) Object.assign(next, styling(attrs.style))
      if (
        next.hidden ||
        excluded.has(name) ||
        Object.hasOwn(attrs, 'hidden') ||
        attrs['aria-hidden'] === 'true'
      ) {
        next.hidden = true
        return
      }
      if (name === 'body' || block.has(name)) recognized = true
      if (block.has(name)) {
        line()
        next.start = size
      }
      switch (name) {
        case 'ol':
        case 'ul':
          next.list = name === 'ol' ? 'orderedList' : 'unorderedList'
          next.depth = Math.min(13, next.depth + 1)
          break
        case 'li':
          next.paragraph = next.list ?? 'unorderedList'
          break
        case 'pre':
          next.pre = true
          break
        case 'h1':
        case 'h2':
        case 'h3':
          next.paragraph = name
          break
        case 'b':
        case 'strong':
          next.bold = true
          break
        case 'em':
        case 'i':
          next.italic = true
          break
        case 'u':
          next.underline = true
          break
        case 'del':
        case 's':
        case 'strike':
          next.strikethrough = true
          break
        case 'br':
          line(true)
          break
        case 'a':
          next.url = linkAddress(attrs.href ?? '')
          if (attrs.href && !next.url) omitted++
          break
        case 'img': {
          const png = readNotePNG(attrs.src)
          const add = (data: string) => pictures.add(size + Number(!!gap && !next.pre), data, attrs.alt)
          if (png ? add(png) : attrs.src && attach?.(attrs.src, add)) {
            recognized = true
            append(imageSlot, next)
          } else {
            omitted++
            if (attrs.alt) {
              recognized = true
              append(attrs.alt, next)
            }
          }
          break
        }
      }
    },
    ontext(text) {
      const context = stack.at(-1)!
      if (context.metadata === 'title' && title.length < 256) title += text.slice(0, 256)
      if (context.metadata === 'style' && css.length < 128_000) css += text.slice(0, 128_000)
      if (!context.hidden) append(text, context)
    },
    onclosetag(name) {
      if (stack.length === 1) return
      const current = stack.pop()!
      if (current.metadata === 'style') {
        for (const raw of css.split('}')) {
          const [sel, defs] = raw.split('{', 2)
          const key = sel.trim()
          if (defs && classes.size < 1024 && /^(?:p|span|li|div|a)?\.[\w-]{1,60}$/.test(key))
            classes.set(key, styling(defs))
        }
        css = ''
      }
      if (!current.hidden && block.has(name)) line(name === 'p' && current.start === size)
    },
  })
  parser.end(source.replace(/\r\n?/g, '\n'))
  if (!recognized) return
  let body = chunks.join('').replace(/\n$/, '')
  if (!body.trim()) return
  let heading = label(title, 200)
  const images = pictures.finish()
  const first = body.split('\n', 1)[0]
  if (
    first.length <= 200 &&
    !first.includes(imageSlot) &&
    first.trim() &&
    (!heading || first.trim() === heading) &&
    formats.some((f) => f.type === 'h1' && f.location === 0 && f.length === first.length)
  ) {
    heading = label(first, 200)
    const cut = Math.min(body.length, first.length + 1)
    body = body.slice(cut)
    for (const f of formats) f.location -= cut
    for (const image of images.images ?? []) image.location -= cut
  }
  if (body.length > 1_000_000) throw new SwitchError('A formatted Note is over one million characters.')
  return {
    title: heading || fallback,
    body,
    formats: readFormats(body, formats),
    ...images,
    ...(omitted > 0 && { omitted }),
  }
}
