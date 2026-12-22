import type { EaselObject, EaselPalette } from '../../shared/types'
import { ink, shadeColor, textMetrics, type Point } from '../../shared/easel'
import { paragraphs, type EaselRun, type Paragraph } from '../../shared/easelText'

type Piece = {
  text: string
  font: string
  x: number
  y: number
  width: number
  height: number
  size: number
  run?: EaselRun
}
type Layout = { pieces: Piece[]; height: number }
const layouts = new WeakMap<EaselObject, Layout>()
let ruler: CanvasRenderingContext2D | undefined
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function richMetrics(item: EaselObject, paragraph: Paragraph) {
  const { name, size, weight } = textMetrics(item)
  const base = item.fontSize || (item.style && item.style !== 'body' ? size : 14)
  const { style, marker, level } = paragraph
  const heading = style === 'h1' || style === 'h2' || style === 'h3'
  const scale = style === 'h1' ? 1.7 : style === 'h2' ? 1.4 : style === 'h3' ? 1.15 : 1
  const points = base * scale
  const line = points * (style === 'h1' ? 1.25 : style === 'h2' ? 1.3 : style === 'h3' ? 1.35 : 1.4)
  const margin = heading ? points * (style === 'h3' ? 0.3 : 0.4) : 0
  const indent = marker ? base * (1.6 + level * 1.4) : 0
  const thickness = heading ? (style === 'h3' ? 600 : 700) : weight
  const font = (run?: EaselRun) =>
    (run?.italic ? 'italic ' : '') + (run?.bold ? 700 : thickness) + ' ' + points + 'px ' + name
  return { points, line, margin, indent, font }
}

// All coordinates are local to the text box. The canvas, pointer hit
// targets and offline Web page share one wrap and baseline calculation.
export function richLayout(item: EaselObject): Layout {
  const prior = layouts.get(item)
  if (prior) return prior
  const ctx = (ruler ??= document.createElement('canvas').getContext('2d')!)
  const pieces: Piece[] = []
  let y = 8
  const right = item.width - 10
  for (const para of paragraphs(item.text ?? '', item.formats ?? [])) {
    const { points, line, margin, indent, font } = richMetrics(item, para)
    const left = 10 + indent
    const width = Math.max(1, right - left)
    let x = left
    y += margin
    if (para.marker) {
      ctx.font = font()
      const w = ctx.measureText(para.marker).width
      pieces.push({
        text: para.marker,
        font: ctx.font,
        x: left - w - points * 0.35,
        y,
        width: w,
        height: line,
        size: points,
      })
    }
    const newline = () => {
      x = left
      y += line
    }
    for (const run of para.runs) {
      ctx.font = font(run)
      let piece: Piece | undefined
      const put = (text: string, w: number) => {
        if (piece && piece.y === y) {
          piece.text += text
          piece.width += w
        } else {
          piece = { text, font: ctx.font, x, y, width: w, height: line, size: points, run }
          pieces.push(piece)
        }
        x += w
      }
      for (const token of run.text.match(/\S+|\s+/gu) ?? []) {
        const w = ctx.measureText(token).width
        if (x > left && x + w > right && token.trim()) newline()
        if (w <= width || !token.trim()) put(token, w)
        else {
          for (const { segment } of graphemes.segment(token)) {
            const glyph = ctx.measureText(segment).width
            if (x > left && x + glyph > right) newline()
            put(segment, glyph)
          }
        }
      }
    }
    y += Math.max(line, points * 1.4)
  }
  const layout = { pieces, height: Math.min(50000, Math.ceil(y + 8)) }
  if (Object.isFrozen(item)) layouts.set(item, layout)
  return layout
}

export function paintRich(
  ctx: CanvasRenderingContext2D,
  item: EaselObject,
  palette: EaselPalette | undefined,
  dark: boolean,
) {
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const color = ink(item, palette, dark)
  const link = shadeColor('darkBlue', palette, dark)
  for (const p of richLayout(item).pieces) {
    if (p.y > item.height) break
    const y = item.y + p.y + p.height / 2 + p.size * 0.035
    ctx.fillStyle = p.run?.url ? link : color
    ctx.font = p.font
    ctx.fillText(p.text, item.x + p.x, y)
    const rule = (offset: number) =>
      ctx.fillRect(item.x + p.x, y + offset * p.size, p.width, Math.max(1, p.size * 0.06))
    if (p.run?.url || p.run?.underline) rule(0.46)
    if (p.run?.strikethrough) rule(-0.04)
  }
}

export function richLinks(item: EaselObject) {
  if (!item.formats?.some((f) => f.type === 'link')) return []
  return richLayout(item).pieces.flatMap((p) => {
    const url = p.run?.url
    if (!url || p.y >= item.height || p.x >= item.width) return []
    return [
      {
        url,
        text: p.text,
        x: item.x + p.x,
        y: item.y + p.y,
        width: Math.min(p.width, item.width - p.x),
        height: Math.min(p.height, item.height - p.y),
      },
    ]
  })
}
export function richLinkAt(item: EaselObject, point: Point) {
  return richLinks(item).find(
    (l) => point.x >= l.x && point.y >= l.y && point.x < l.x + l.width && point.y < l.y + l.height,
  )?.url
}
