import { webURL } from './webURL'

type Run =
  | string
  | { kind: 'link'; text: string; url: string }
  | { kind: 'code' | 'bold' | 'italic'; text: string }
interface Line {
  tag: 'h1' | 'h2' | 'div'
  runs: Run[]
}

function destination(value: string) {
  if (value.length > 8192 || /[\\\s\p{Cc}\p{Bidi_Control}]/u.test(value)) return
  return webURL(value)?.href
}

// Called only on an explicit paste into the editor. Keep ordinary pastes,
// including multi-line selections and relative paths, on the native path.
export function noteLink(label: string, value: string) {
  if (!label.trim() || /[\r\n]/.test(label) || !destination(value.trim())) return
  const title = label.replace(/[\\[\]]/g, '\\$&')
  const url = value.trim().replace(/[()]/g, '\\$&')
  return '[' + title + '](' + url + ')'
}

// A flat Markdown subset rendered as text and browser controls. Stop at
// the next opening bracket instead of scanning the remaining paragraph
// for every unmatched '['. Escaped brackets stay part of a pasted label.
function readLink(line: string, start: number) {
  let i = start + 1
  for (; i < line.length && line[i] !== ']'; ++i) {
    if (line[i] === '[') return
    if (line[i] === '\\') i++
  }
  if (i === start + 1 || line[i + 1] !== '(') return
  const label = line.slice(start + 1, i)
  const angled = line[i + 2] === '<'
  const from = i + (angled ? 3 : 2)
  if (!/^https?:\/\//i.test(line.slice(from, from + 8))) return
  const text = label.replace(/\\([\\[\]])/g, '$1')
  if (angled) {
    for (i = from; i < line.length && i - from <= 8192; ++i) {
      if (line[i] === '<' || /\s/.test(line[i])) return
      if (line[i] === '>') {
        if (line[i + 1] !== ')') return
        const url = destination(line.slice(from, i))
        return url ? { text, url, end: i + 2 } : undefined
      }
    }
    return
  }
  let depth = 1
  for (i = from; i < line.length && i - from <= 16384; ++i) {
    if (line[i] === ']' && line[i + 1] === '(') return
    if (line[i] === '\\') i++
    else if (line[i] === '(') depth++
    else if (line[i] === ')' && !--depth) {
      const url = destination(line.slice(from, i).replace(/\\([()])/g, '$1'))
      if (!url) return
      return { text, url, end: i + 1 }
    } else if (/\s/.test(line[i])) return
  }
  return
}

function inline(line: string, remaining: number): Run[] | undefined {
  const runs: Run[] = []
  let plain = 0
  function add(i: number, end: number, run: Run) {
    if (i > plain) runs.push(line.slice(plain, i))
    runs.push(run)
    plain = end
    return end
  }
  for (let i = 0; i < line.length;) {
    if (runs.length >= remaining) return
    const ch = line[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '[' && line[i - 1] !== '!') {
      const link = readLink(line, i)
      if (link) {
        i = add(i, link.end, { kind: 'link', url: link.url, text: link.text })
        continue
      }
    }
    const marker = ch === '\x60' || ch === '_' ? ch : line.startsWith('**', i) ? '**' : ''
    if (marker) {
      const start = i + marker.length
      const end = line.indexOf(marker, start)
      if (end > start) {
        const kind = marker === '\x60' ? 'code' : marker === '_' ? 'italic' : 'bold'
        i = add(i, end + marker.length, { kind, text: line.slice(start, end) })
        continue
      }
    }
    i++
  }
  if (plain < line.length) runs.push(line.slice(plain))
  return runs
}

// Preserve very dense documents as selectable text instead of creating
// hundreds of thousands of React elements for a single imported Note.
export function notePreview(body: string): Line[] | undefined {
  const lines = body.split(/\r\n?|\n/, 4097)
  if (lines.length > 4096) return
  const result: Line[] = []
  let remaining = 12000
  for (const line of lines) {
    const tag = line.startsWith('## ') ? 'h2' : line.startsWith('# ') ? 'h1' : 'div'
    const text = tag === 'div' ? line.replace(/^- /, '• ') : line.slice(tag === 'h2' ? 3 : 2)
    const runs = inline(text, remaining)
    if (!runs) return
    remaining -= runs.length
    result.push({ tag, runs })
  }
  return result
}
