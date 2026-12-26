import type { Easel, EaselObject } from '../../../shared/types'
import { arrowHead, elements, ink, shape, textMetrics } from '../../../shared/easel'
import { paragraphs, type EaselRun } from '../../../shared/easelText'
import { portableBoard } from '../../../shared/easelExport'
import { previewTarget } from '../../../shared/easelEmbed'
import { webURL } from '../../../shared/urls'
import { dataBlock, escape, link, page } from './html'

const n = (value: number) => (Number.isFinite(value) ? Number(value.toFixed(5)) : 0)
const color = (value: string) =>
  /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ? value : 'var(--front)'

function run(r: EaselRun) {
  let value = escape(r.text)
  if (r.bold) value = '<strong>' + value + '</strong>'
  if (r.italic) value = '<em>' + value + '</em>'
  if (r.underline) value = '<u>' + value + '</u>'
  if (r.strikethrough) value = '<s>' + value + '</s>'
  return r.url ? link(r.url, r.text, value) : value
}

function label(item: EaselObject) {
  const value = item.text ?? ''
  if (item.formats) {
    let list = ''
    const out: string[] = []
    for (const p of paragraphs(value, item.formats)) {
      const group = p.style === 'orderedList' ? 'ol' : p.style === 'unorderedList' ? 'ul' : ''
      if (group !== list) {
        if (list) out.push('</' + list + '>')
        if (group) out.push('<' + group + '>')
        list = group
      }
      const tag = list ? 'li' : p.style === 'h1' || p.style === 'h2' || p.style === 'h3' ? p.style : 'p'
      const inset = p.level ? ' style="margin-left:' + n(p.level * 1.6) + 'em"' : ''
      out.push('<' + tag + inset + '>' + (p.runs.map(run).join('') || '<br>') + '</' + tag + '>')
    }
    if (list) out.push('</' + list + '>')
    return '<div class="rich">' + out.join('') + '</div>'
  }
  const metrics = textMetrics(item)
  const size = Math.max(1, n(metrics.size))
  const style = [
    'font-size:' + size + 'rem',
    'line-height:' + n(metrics.line / size),
    'text-align:' + (metrics.center ? 'center' : 'left'),
    'font-family:' + metrics.name,
    'font-weight:' + metrics.weight,
  ].join(';')
  return (
    '<div class="text' +
    (item.kind === 'sticky' ? ' sticky' : '') +
    '" data-size="' +
    size +
    '" style="' +
    escape(style) +
    '"><span>' +
    escape(value) +
    '</span></div>'
  )
}

function drawing(item: EaselObject) {
  const w = Math.max(0.01, n(item.width))
  const h = Math.max(0.01, n(item.height))
  const start =
    '<svg class="shape" aria-hidden="true" viewBox="0 0 ' + w + ' ' + h + '" fill="currentColor">'
  const stroke =
    ' fill-opacity=".75" stroke-width="2.5" stroke-linejoin="round" stroke="' +
    (item.shade === 'white' ? 'var(--line)' : 'currentColor') +
    '"'
  if (item.kind === 'rectangle') return start + '<rect width="100%" height="100%"' + stroke + '/></svg>'
  if (item.kind === 'ellipse')
    return start + '<ellipse cx="50%" cy="50%" rx="50%" ry="50%"' + stroke + '/></svg>'
  const points = (item.points ?? []).map(([x, y]) => ({ x: n(x), y: n(y) }))
  if (!points.length) return ''
  const first = points[0]
  if (points.length === 1)
    return start + '<circle cx="' + first.x + '" cy="' + first.y + '" r="1.25"/></svg>'
  const point = ({ x, y }: { x: number; y: number }) => n(x) + ' ' + n(y)
  let d = 'M' + points.map(point).join('L')
  if (item.kind === 'arrow') {
    const end = points.at(-1)!
    const [left, right] = arrowHead(first, end)
    d += 'M' + point(left) + 'L' + point(end) + 'L' + point(right)
  }
  return (
    start +
    '<path d="' +
    d +
    '" stroke="currentColor" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  )
}

type Picture = (ref?: string, alt?: string) => string

function card(item: EaselObject, picture: Picture) {
  const capture = item.kind === 'image'
  const img = picture(capture ? item.href : item.image, item.alt)
  const url = webURL(capture ? (item.source?.url ?? '') : (item.href ?? ''))
  if (!url) return img || '<div class="missing">' + escape(item.alt || 'Image unavailable') + '</div>'
  const host = url.hostname.replace(/^www\./, '')
  const title = item.source?.title || item.text || host
  const destination = (capture || item.embed) && previewTarget(item)
  const video = item.embed?.type === 'video'
  if (!destination) {
    const labels =
      '<div class="copy"><strong>' +
      escape(title) +
      '</strong>' +
      (item.description ? '<span>' + escape(item.description) + '</span>' : '') +
      '<small>' +
      escape(host) +
      '</small></div>'
    return link(url.href, title, (img || '<div class="filler"></div>') + labels, 'card link')
  }
  const action = video ? 'Play video' : capture ? 'Show Live Website' : 'Browse in Easel'
  const bar =
    '<div class="bar">' +
    picture(item.favicon) +
    link(
      url.href,
      'Open ' + title,
      escape(title) +
        '<svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M3 13 13 3M5 3h8v8"/></svg>',
    ) +
    '<button hidden aria-label="Close preview">Close</button></div>'
  const preview =
    '<div class="frame">' +
    img +
    '<button class="play" data-page="' +
    escape(destination) +
    '" aria-label="' +
    action +
    '"><span>' +
    (video ? '▶' : action) +
    '</span></button></div>'
  return (
    '<div class="card media ' +
    (capture ? 'capture' : video ? 'video' : 'browser') +
    '">' +
    bar +
    preview +
    '</div>'
  )
}

export function boardPage(
  doc: Easel,
  icon: string,
  fonts: string,
  refs: ReadonlyMap<string, string>,
  bundle?: Record<string, string>,
) {
  const picture: Picture = (ref, alt = '') => {
    const file = ref && refs.get(ref)
    if (!file) return ''
    return (
      '<img alt="' + escape(alt) + '" ' + (bundle ? 'data-picture' : 'src') + '="' + escape(file) + '">'
    )
  }
  const items = elements(doc)
  const objects = items
    .map((item, index) => {
      const style = [
        'left:' + n(item.x) + 'rem',
        'top:' + n(item.y) + 'rem',
        'width:' + n(item.width) + 'rem',
        'height:' + n(item.height) + 'rem',
        'z-index:' + index,
        '--light:' + color(ink(item, doc.palette)),
        '--dark:' + color(ink(item, doc.palette, true)),
      ].join(';')
      const body = shape(item.kind)
        ? drawing(item)
        : item.kind === 'text' || item.kind === 'sticky'
          ? label(item)
          : card(item, picture)
      return '<div class="item" style="' + style + '">' + body + '</div>'
    })
    .join('')
  const bottom = items.reduce((height, item) => Math.max(height, n(item.y) + n(item.height)), 250)
  const title = doc.title || 'Untitled Easel'
  const markup =
    '<main id="easel" aria-label="' +
    escape(title) +
    '" style="height:' +
    n(bottom + 250) +
    'rem">' +
    objects +
    '</main>' +
    dataBlock('easel-data', portableBoard(doc, refs)) +
    (bundle ? dataBlock('easel-pictures', bundle) : '')
  return page('board', title, markup, { icon, fonts, embedded: !!bundle })
}
