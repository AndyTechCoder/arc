import type { CSSProperties } from 'react'
import type { EaselFace, EaselObject } from '../../shared/types'
import { sampleCaption, textMetrics, textStyles } from '../../shared/easel'
import { captureEdge, wrapRows } from './easelDrawing'

export const captionWidth = 287
const rotation: EaselFace[] = ['clean', 'fancy', 'hip']
let measurement: CanvasRenderingContext2D | undefined

// At 24 pt the sample spans 269 pt inside a 283 pt black band. System
// font tracking varies between AppKit and Chromium and across platforms.
// Measure a fixed phrase once per size, never adjust to the user's words.
const tracking = new Map<number, number>()
function cleanTracking(size: number, font: string) {
  let value = tracking.get(size)
  if (value === undefined) {
    measurement ??= document.createElement('canvas').getContext('2d')!
    measurement.font = font
    measurement.letterSpacing = '0px'
    const width = measurement.measureText(sampleCaption).width
    value = Math.max(
      -size * 0.06,
      Math.min(size * 0.02, ((269 * size) / 24 - width) / sampleCaption.length),
    )
    tracking.set(size, value)
  }
  return value
}

function format(item: EaselObject) {
  const face = item.face ?? 'clean'
  const current = textMetrics(item)
  const size = current.size
  const weight = face === 'fancy' ? 520 : face === 'hip' ? 900 : 750
  const name =
    face === 'clean'
      ? '-apple-system, BlinkMacSystemFont, "Inter Tight", Inter, sans-serif'
      : current.name
  const line = Math.round(size * (face === 'fancy' ? 1.25 : face === 'hip' ? 1.28 : 7 / 6))
  const padding = Math.max(4, Math.round(size * 0.29))
  const css = weight + ' ' + size + 'px ' + name
  const letterSpacing =
    (face === 'clean' ? cleanTracking(size, css) : face === 'hip' ? size * 0.015 : 0) + 'px'
  return {
    face,
    size,
    weight,
    name,
    line,
    padding,
    letterSpacing,
    css,
  }
}

function measure(ctx: CanvasRenderingContext2D, item: EaselObject) {
  const style = format(item)
  ctx.font = style.css
  ctx.letterSpacing = style.letterSpacing
  const rows = wrapRows(ctx, item.text ?? '', Math.max(1, item.width - 2 * style.padding))
  return { rows, ...style }
}

export function reflow(item: EaselObject) {
  if (item.kind !== 'text') return item
  measurement ??= document.createElement('canvas').getContext('2d')!
  const { rows, line } = measure(measurement, item)
  const height = rows.length * line + 6
  return item.height === height ? item : { ...item, height }
}

export function restyleCaption(
  item: EaselObject,
  action: 'face' | 'larger' | 'smaller',
  maxWidth: number,
) {
  const old = format(item)
  if (action === 'face') {
    const face = rotation[(rotation.indexOf(old.face) + 1) % rotation.length]
    return reflow({ ...item, face })
  }
  const next = textStyles.indexOf(item.style ?? 'h2') + (action === 'larger' ? 1 : -1)
  const style = textStyles[next]
  if (!style) return item
  const resized = { ...item, style }
  const metrics = format(resized)
  // Preserve line breaks as the font scales, unless a page edge intervenes.
  const width = Math.min(
    Math.max(42, maxWidth - item.x),
    Math.max(
      42,
      Math.round(((item.width - 2 * old.padding) * metrics.size) / old.size) + 2 * metrics.padding,
    ),
  )
  return reflow({ ...resized, width })
}

export function captionStyle(item: EaselObject, zoom = 1): CSSProperties {
  const font = format(item)
  return {
    left: item.x * zoom,
    top: item.y * zoom,
    ...(zoom !== 1 && { scale: zoom, transformOrigin: 'top left' }),
    width: item.width,
    height: item.height,
    fontFamily: font.name,
    fontSize: font.size,
    lineHeight: font.line + 'px',
    fontWeight: font.weight,
    letterSpacing: font.letterSpacing,
    padding: '3px ' + font.padding + 'px',
    textAlign: 'center',
    color: 'white',
  }
}

// Walk the complete stepped outline once, rounding both outward and inward
// corners. Independent rounded boxes leave seams and split the lines.
function backing(
  ctx: CanvasRenderingContext2D,
  item: EaselObject,
  rows: string[],
  line: number,
  padding: number,
  size: number,
) {
  const center = item.x + item.width / 2
  const radius = Math.max(3, size / 3)
  const widths = rows.map((text) =>
    Math.min(item.width, Math.max(size, Math.round(ctx.measureText(text).width) + 2 * padding)),
  )
  const start = item.y + 2,
    end = start + line * rows.length + 2
  const points: { x: number; y: number }[] = []
  const edge = (side: 1 | -1) => {
    const first = side === 1 ? 0 : rows.length - 1
    let x = center + (side * widths[first]) / 2
    points.push({ x, y: side === 1 ? start : end })
    for (let i = first + side; i >= 0 && i < rows.length; i += side) {
      const next = center + (side * widths[i]) / 2
      if (next === x) continue
      const y = item.y + 3 + Math.max(i, i - side) * line
      points.push({ x, y }, { x: next, y })
      x = next
    }
    points.push({ x, y: side === 1 ? end : start })
  }
  edge(1)
  edge(-1)
  ctx.beginPath()
  ctx.moveTo(center, start)
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      prev = points.at(i - 1)!,
      next = points[(i + 1) % points.length]
    const r = Math.min(
      radius,
      Math.hypot(p.x - prev.x, p.y - prev.y) / 2,
      Math.hypot(next.x - p.x, next.y - p.y) / 2,
    )
    ctx.arcTo(p.x, p.y, next.x, next.y, r)
  }
  ctx.closePath()
}

export function drawCaption(
  ctx: CanvasRenderingContext2D,
  item: EaselObject,
  editing: boolean,
  hovered = false,
) {
  ctx.save()
  const { rows, line, padding, size } = measure(ctx, item)
  backing(ctx, item, rows, line, padding, size)
  if (hovered) {
    ctx.strokeStyle = captureEdge
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ctx.fillStyle = '#000'
  ctx.fill()
  if (!editing) {
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    rows.forEach((text, i) =>
      ctx.fillText(text, item.x + item.width / 2, item.y + 3 + (i + 0.5) * line + size * 0.035),
    )
  }
  ctx.restore()
}
