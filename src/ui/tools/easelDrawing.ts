import type { CSSProperties } from 'react'
import { arrowHead, elements, ink, pointsOf, textMetrics, type Point } from '../../shared/easel'
import type { EaselObject, EaselPalette, Easel } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { previewTarget } from '../../shared/easelEmbed'
import { references } from '../../shared/easelExport'
import { paintRich, richLayout } from './richText'

export type Images = ReadonlyMap<string, HTMLImageElement>
export const captureEdge = '#79b6ce'

interface Options {
  capture?: 'draft' | 'edge'
  dark?: boolean
  palette?: EaselPalette
  images?: Images
  editing?: boolean
  live?: HTMLImageElement
}

export function loadImage(href: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error('Image could not be loaded.'))
    image.src = href
  })
}
export const sources = references
export async function illustrations(doc: Easel) {
  const result = new Map<string, HTMLImageElement>()
  await Promise.all(
    sources(doc).map(async (ref) => {
      try {
        result.set(ref, await loadImage(ref))
      } catch {
        /* Retain missing assets' frames. */
      }
    }),
  )
  return result
}

function line(ctx: CanvasRenderingContext2D, a: Point, b: Point) {
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
}
function picture(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const ratio = Math.max(width / img.naturalWidth, height / img.naturalHeight)
  const w = width / ratio,
    h = height / ratio
  ctx.drawImage(
    img,
    (img.naturalWidth - w) * 0.5,
    (img.naturalHeight - h) * 0.5,
    w,
    h,
    x,
    y,
    width,
    height,
  )
}
function clipped(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text
  const letters = Array.from(text)
  let lo = 0,
    hi = letters.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (ctx.measureText(letters.slice(0, mid).join('') + '…').width <= width) lo = mid
    else hi = mid
  }
  return letters.slice(0, lo).join('') + '…'
}

function linkCard(ctx: CanvasRenderingContext2D, item: EaselObject, { dark, images }: Options) {
  const { x, y, width: w, height: h } = item
  const foot = Math.min(59, h * 0.42)
  const image = item.image && images?.get(item.image)
  const icon = item.favicon && images?.get(item.favicon)
  const label = item.text || webURL(item.href ?? '')?.host || 'Website'
  const domain = webURL(item.href ?? '')?.host ?? label
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 10)
  ctx.save()
  ctx.clip()
  ctx.fillStyle = dark ? '#000' : '#fff'
  ctx.fillRect(x, y, w, h)
  if (image) picture(ctx, image, x, y, w, h - foot)
  else {
    ctx.fillStyle = item.embed?.type === 'video' ? '#19191e' : dark ? '#363948' : '#edf0f4'
    ctx.fillRect(x, y, w, h - foot)
    ctx.fillStyle = dark ? '#dbdcec' : '#74798b'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '550 18px -apple-system, Inter, sans-serif'
    if (!item.embed || !previewTarget(item)) {
      if (icon) picture(ctx, icon, x + w / 2 - 20, y + (h - foot) / 2 - 38, 40, 40)
      ctx.fillText(clipped(ctx, domain, w - 18), x + w / 2, y + (h - foot) / 2 + (icon ? 25 : 0))
    }
  }
  const mid = y + h - foot / 2
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x + 16, mid - 13, 26, 26, 6)
  ctx.clip()
  if (icon) picture(ctx, icon, x + 16, mid - 13, 26, 26)
  else {
    ctx.fillStyle = dark ? '#333541' : '#edf0f4'
    ctx.fillRect(x + 16, mid - 13, 26, 26)
    ctx.fillStyle = dark ? '#bfc2d2' : '#6f7586'
    ctx.font = '650 15px -apple-system, Inter, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(domain[0]?.toUpperCase() || '↗', x + 29, mid)
  }
  ctx.restore()
  ctx.fillStyle = dark ? '#d8d8d8' : '#21232d'
  ctx.textAlign = 'left'
  ctx.font = '550 15px -apple-system, Inter, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText(clipped(ctx, label, w - 110), x + 53, mid + 0.5)
  const arrow = x + w - 29
  ctx.fillStyle = dark ? '#272935' : '#f0f1f3'
  ctx.beginPath()
  ctx.arc(arrow, mid, 18, 0, 2 * Math.PI)
  ctx.fill()
  ctx.strokeStyle = dark ? '#fafafa' : '#23242b'
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.moveTo(arrow - 5, mid + 5)
  ctx.lineTo(arrow + 5, mid - 5)
  ctx.moveTo(arrow - 4, mid - 5)
  ctx.lineTo(arrow + 5, mid - 5)
  ctx.lineTo(arrow + 5, mid + 4)
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = dark ? '#686a6b' : '#0000001a'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 10)
  ctx.stroke()
}

// Match the editable text area's pre-wrap and break-word behavior, including
// blank lines and long words, for both the canvas and offline image export.
export function textRows(ctx: CanvasRenderingContext2D, item: EaselObject) {
  const metrics = textMetrics(item)
  const inset = item.kind === 'sticky' || item.fontSize ? 10 : 5
  const width = item.width - inset * 2
  ctx.font = metrics.css
  return { rows: wrapRows(ctx, item.text ?? '', width), inset, metrics }
}
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export function wrapRows(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const rows: string[] = []
  for (const paragraph of text.split('\n')) {
    let row = ''
    for (const word of paragraph.match(/\S+|\s+/gu) ?? []) {
      if (row && word.trim() && ctx.measureText(row + word).width > width) {
        rows.push(row.trimEnd())
        row = ''
      }
      if (!word.trim() || ctx.measureText(word).width <= width) row += word
      else {
        for (const { segment: glyph } of graphemes.segment(word)) {
          if (row && ctx.measureText(row + glyph).width > width) {
            rows.push(row)
            row = ''
          }
          row += glyph
        }
      }
    }
    rows.push(row.trimEnd())
  }
  return rows
}
let measurement: CanvasRenderingContext2D | undefined
// At rest a text field can be much wider than its contents. Use the same
// lines as the canvas, including internal blank lines but not empty tails.
export function textOutline(item: EaselObject) {
  if (item.kind !== 'text') return
  let width = 0,
    height = 0,
    center = false
  if (item.formats) {
    for (const piece of richLayout(item).pieces) {
      if (!piece.text.trim() || piece.y >= item.height) continue
      width = Math.max(width, piece.x + piece.width + 10)
      height = Math.max(height, piece.y + piece.height + 8)
    }
  } else {
    measurement ??= document.createElement('canvas').getContext('2d')!
    const { rows, inset, metrics } = textRows(measurement, item)
    const padding = item.fontSize ? 10 : 0
    center = metrics.center
    for (const [i, line] of rows.entries()) {
      if (i * metrics.line + padding >= item.height) break
      if (!line.trim()) continue
      width = Math.max(width, measurement.measureText(line).width + 2 * inset)
      height = (i + 1) * metrics.line + 2 * padding
    }
  }
  if (!width || !height) return
  width = Math.min(item.width, Math.ceil(width))
  return {
    x: item.x + (center ? (item.width - width) / 2 : 0),
    y: item.y,
    width,
    height: Math.min(item.height, Math.ceil(height)),
  }
}

export function reflow(item: EaselObject) {
  if (item.kind !== 'text') return item
  if (item.formats) return { ...item, height: richLayout(item).height }
  measurement ??= document.createElement('canvas').getContext('2d')!
  const { rows, metrics } = textRows(measurement, item)
  const height = Math.max(1, Math.ceil(rows.length * metrics.line) + (item.fontSize ? 20 : 0))
  return height === item.height ? item : { ...item, height }
}

// During drawing, Capture shows just a blue path. Once placed, the
// normal stroke covers the center so each side keeps one point of blue.
// The plain drawing and clipboard paths never request these decorations.
function stroke(ctx: CanvasRenderingContext2D, capture: Options['capture']) {
  if (capture) {
    ctx.save()
    ctx.strokeStyle = captureEdge
    ctx.lineWidth = capture === 'edge' ? ctx.lineWidth + 2 : 2
    ctx.stroke()
    ctx.restore()
  }
  if (capture !== 'draft') ctx.stroke()
}

export function draw(ctx: CanvasRenderingContext2D, item: EaselObject, options: Options = {}) {
  const { x, y, width: w, height: h, kind } = item
  const { dark = false, palette, images, editing } = options
  const color = ink(item, palette, dark)
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = 2.5
  if (kind === 'pen' || kind === 'arrow') {
    const points = pointsOf(item)
    if (points.length === 1) {
      ctx.beginPath()
      ctx.arc(points[0].x, points[0].y, 1.25, 0, Math.PI * 2)
      if (options.capture) {
        ctx.strokeStyle = captureEdge
        ctx.lineWidth = 2
        ctx.stroke()
      }
      if (options.capture !== 'draft') ctx.fill()
    } else {
      ctx.beginPath()
      for (const p of points) ctx.lineTo(p.x, p.y)
      if (kind === 'arrow' && points.length === 2) {
        for (const tip of arrowHead(points[0], points[1])) line(ctx, points[1], tip)
      }
      stroke(ctx, options.capture)
    }
  } else if (kind === 'ellipse' || kind === 'rectangle') {
    ctx.beginPath()
    if (kind === 'ellipse')
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(0, w / 2), Math.max(0, h / 2), 0, 0, Math.PI * 2)
    else ctx.rect(x, y, w, h)
    if (options.capture !== 'draft') {
      ctx.globalAlpha = 0.75
      ctx.fill()
      ctx.globalAlpha = 1
      if (item.shade === 'white') ctx.strokeStyle = dark ? '#ffffff1a' : '#0000001a'
    }
    stroke(ctx, options.capture)
  } else if (kind === 'image') {
    const img = options.live ?? (item.href && images?.get(item.href))
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, item.source ? 10 : 8)
    ctx.clip()
    if (img) ctx.drawImage(img, x, y, w, h)
    else {
      ctx.fillStyle = dark ? '#555667' : '#00000010'
      ctx.fillRect(x, y, w, h)
      ctx.textAlign = 'center'
      ctx.fillStyle = dark ? '#ddd' : '#555'
      ctx.font = '14px -apple-system, Inter, sans-serif'
      ctx.fillText(item.alt || 'Image unavailable', x + w / 2, y + h / 2, Math.max(1, w - 10))
    }
  } else if (kind === 'link') linkCard(ctx, item, options)
  else {
    if (kind === 'sticky') {
      ctx.shadowColor = '#0002'
      ctx.shadowBlur = 12
      ctx.shadowOffsetY = 3
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, 4)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = '#23212b'
    }
    if (!editing) {
      ctx.beginPath()
      ctx.rect(x, y, w, h)
      ctx.clip()
      if (item.formats) {
        paintRich(ctx, item, palette, dark)
        ctx.restore()
        return
      }
      const { rows, inset, metrics } = textRows(ctx, item)
      ctx.textAlign = metrics.center ? 'center' : 'left'
      ctx.textBaseline = 'middle'
      const top = y + (kind === 'sticky' || item.fontSize ? 10 : 0)
      rows.forEach((text, i) =>
        ctx.fillText(
          text,
          metrics.center ? x + w / 2 : x + inset,
          top + (i + 0.5) * metrics.line + metrics.size * 0.035,
        ),
      )
    }
  }
  ctx.restore()
}

export function drawEasel(ctx: CanvasRenderingContext2D, doc: Easel, images: Images, dark = false) {
  for (const item of elements(doc)) draw(ctx, item, { dark, palette: doc.palette, images })
}

export function textStyle(item: EaselObject, scale: number, dark: boolean): CSSProperties {
  const font = textMetrics(item)
  return {
    width: item.width,
    height: item.height,
    left: item.x * scale,
    top: item.y * scale,
    transform: 'scale(' + scale + ')',
    fontFamily: font.name,
    fontWeight: font.weight,
    fontSize: font.size,
    lineHeight: font.line + 'px',
    padding: item.kind === 'sticky' || item.fontSize ? '10px' : '0 5px',
    textAlign: font.center ? 'center' : 'left',
    color: item.kind === 'sticky' ? '#23212b' : ink(item, undefined, dark),
  }
}
