import type { Easel, EaselFace, EaselObject, EaselPalette, EaselStyle, Shade } from './types'

export const easelWidth = 1000
export const easelHeight = 2436
export const sampleCaption = 'Start typing to enter text'
export const headingId = 'easel-title'
export const shades: Shade[] = [
  'black',
  'yellow',
  'pink',
  'red',
  'lightGreen',
  'darkGreen',
  'white',
  'gray',
  'purple',
  'lightBlue',
  'darkBlue',
]
const colors: Record<EaselPalette, Record<Shade, string>> = {
  vibrant: {
    black: '#000000',
    white: '#ffffff',
    gray: '#bbbbbb',
    yellow: '#ffd335',
    pink: '#ff994e',
    red: '#f53714',
    lightGreen: '#34e895',
    darkGreen: '#107a00',
    purple: '#c0009f',
    lightBlue: '#00c7f3',
    darkBlue: '#3139fb',
  },
  chill: {
    black: '#000000',
    white: '#ffffff',
    gray: '#bbbbbb',
    yellow: '#c2a12a',
    pink: '#f2c2ac',
    red: '#d74807',
    lightGreen: '#d0d87f',
    darkGreen: '#1d5914',
    purple: '#a6729d',
    lightBlue: '#55a2bd',
    darkBlue: '#3139fb',
  },
}
export function shadeColor(name: Shade, palette: EaselPalette = 'vibrant', dark = false) {
  if (dark && name === 'white') return colors[palette].black
  if (dark && name === 'black') return colors[palette].white
  return colors[palette][name]
}

export function defaultShade(kind: EaselObject['kind']): Shade {
  return kind === 'rectangle'
    ? 'lightGreen'
    : kind === 'ellipse'
      ? 'red'
      : kind === 'arrow'
        ? 'lightBlue'
        : 'black'
}
export function shape(kind: EaselObject['kind']) {
  return kind === 'rectangle' || kind === 'ellipse' || kind === 'pen' || kind === 'arrow'
}
export function ink(item: EaselObject, palette: EaselPalette = 'vibrant', dark = false) {
  return item.shade ? shadeColor(item.shade, palette, dark) : item.color
}

export const textStyles: EaselStyle[] = ['body', 'h2', 'h1', 'h0', 'ultra']
export const textFaces: EaselFace[] = ['clean', 'hip', 'fancy', 'mono']
const fonts: Record<EaselFace, { name: string; sizes: number[]; heights: number; weight: number }> = {
  clean: {
    name: '-apple-system, BlinkMacSystemFont, "Easel Inter", sans-serif',
    sizes: [15, 24, 44, 60, 80],
    heights: 1.2,
    weight: 800,
  },
  hip: {
    name: '"Easel Inter", -apple-system, BlinkMacSystemFont, sans-serif',
    sizes: [18, 21, 44, 60, 80],
    heights: 1.28,
    weight: 900,
  },
  fancy: {
    name: '"EB Garamond", Garamond, Georgia, serif',
    sizes: [16, 28, 48, 60, 80],
    heights: 1.32,
    weight: 400,
  },
  mono: {
    name: '"Space Mono", ui-monospace, Menlo, monospace',
    sizes: [15, 24, 44, 60, 80],
    heights: 1.48,
    weight: 700,
  },
}
export function textMetrics(item: Pick<EaselObject, 'style' | 'face' | 'fontSize'>) {
  const font = fonts[item.face ?? 'clean']
  const style = item.style ?? 'body'
  const size = item.fontSize ?? font.sizes[textStyles.indexOf(style)]
  const weight = style === 'body' ? 400 : style === 'h2' && item.face !== 'fancy' ? 700 : font.weight
  return {
    name: font.name,
    size,
    weight,
    center: style !== 'body',
    line: size * font.heights,
    css: weight + ' ' + size + 'px ' + font.name,
  }
}

export function heading(doc: Easel): EaselObject | undefined {
  if (doc.titleFrame === null) return undefined
  return {
    id: headingId,
    kind: 'text',
    x: 53,
    y: 52,
    width: 894,
    height: 29,
    style: 'h2',
    face: 'clean',
    ...doc.titleFrame,
    text: doc.title,
    shade: 'black',
    color: '#000000',
  }
}
export function elements(doc: Easel) {
  const title = heading(doc)
  return title ? [title, ...doc.objects] : doc.objects.slice()
}

export interface EaselSpacing {
  line: number
  ids: ReadonlySet<string>
  top: number
  delta: number
}

// Freeze everything crossing the line or lying below it on pointer down.
export function spacingAt(items: readonly EaselObject[], line: number): EaselSpacing {
  const ids = new Set<string>()
  let top = Infinity
  for (const item of items) {
    if (item.y + item.height < line) continue
    ids.add(item.id)
    top = Math.min(top, item.y)
  }
  return { line, ids, top, delta: 0 }
}

export function stretchSpacing(cut: EaselSpacing, y: number): EaselSpacing {
  // Stop the group as a whole at the upper boundary, preserving gaps.
  return { ...cut, delta: Math.max(-Math.max(0, cut.top), y - cut.line) }
}

export function shifted(item: EaselObject, cut: EaselSpacing) {
  return cut.delta && cut.ids.has(item.id) ? { ...item, y: item.y + cut.delta } : item
}

// Apply to the live board on release. A link preview or live capture may
// have finished loading during the drag. Never replace those new fields.
export function applySpacing(board: Easel, cut: EaselSpacing) {
  if (!cut.delta || !cut.ids.size) return
  const title = heading(board)
  if (title && cut.ids.has(headingId)) {
    const { x, y, width, height, face, style } = shifted(title, cut)
    board.titleFrame = { x, y, width, height, face, style }
  }
  board.objects = board.objects.map((o) => shifted(o, cut))
}

export interface Point {
  x: number
  y: number
}
export interface Frame extends Point {
  width: number
  height: number
}
export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w' | 'start' | 'end'
export function pointsOf(item: EaselObject): Point[] {
  return (item.points ?? []).map(([x, y]) => ({ x: item.x + x, y: item.y + y }))
}
export function arrowHead(start: Point, end: Point) {
  const delta = Math.PI / 4
  const theta = Math.atan2(end.y - start.y, end.x - start.x)
  const size = Math.min(32, Math.hypot(end.x - start.x, end.y - start.y) * 0.3)
  const wing = (angle: number) => ({
    x: end.x - size * Math.cos(angle),
    y: end.y - size * Math.sin(angle),
  })
  return [wing(theta - delta), wing(theta + delta)]
}
export function fitPoints(item: EaselObject, points: Point[]): EaselObject {
  if (!points.length) return item
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const p of points) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  return {
    ...item,
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
    points: points.map((p) => [p.x - x, p.y - y]),
  }
}

export function cornerAt(item: EaselObject, p: Point, scale: number): Handle | undefined {
  if (item.kind === 'link') return
  const tol = 7 / scale
  if (item.kind === 'arrow') {
    const [a, b] = pointsOf(item)
    const close = (q: Point) => q && Math.hypot(q.x - p.x, q.y - p.y) <= tol + 2 / scale
    return close(b) ? 'end' : close(a) ? 'start' : undefined
  }
  const { x, y, width, height } = item
  if (p.x < x - tol || p.x > x + width + tol || p.y < y - tol || p.y > y + height + tol) return
  const h =
    Math.abs(p.x - x) <= tol && p.x < x + width / 2 ? 'w' : Math.abs(p.x - x - width) <= tol ? 'e' : ''
  const v =
    Math.abs(p.y - y) <= tol && p.y < y + height / 2 ? 'n' : Math.abs(p.y - y - height) <= tol ? 's' : ''
  if (h && v) return (v + h) as Handle
  if (item.kind === 'pen' || item.kind === 'image') return
  return v || h || undefined
}
export function cursor(handle?: Handle) {
  if (!handle) return 'default'
  if (handle === 'start' || handle === 'end') return 'crosshair'
  if (handle === 'e' || handle === 'w') return 'ew-resize'
  if (handle === 's' || handle === 'n') return 'ns-resize'
  return handle === 'nw' || handle === 'se' ? 'nwse-resize' : 'nesw-resize'
}
export function resize(
  item: EaselObject,
  handle: Handle,
  dx: number,
  dy: number,
  constrain = false,
): EaselObject {
  if (handle === 'start' || handle === 'end') {
    const points = pointsOf(item)
    const p = points[handle === 'start' ? 0 : 1]
    if (!p) return item
    p.x += dx
    p.y += dy
    return fitPoints(item, points)
  }
  const left = handle.includes('w'),
    top = handle.includes('n')
  const horiz = left || handle.includes('e')
  const vert = top || handle.includes('s')
  const text = item.kind === 'text'
  if (text && !horiz) return item
  let width = horiz ? Math.max(text ? 42 : 12, item.width + (left ? -dx : dx)) : item.width
  let height = !text && vert ? Math.max(12, item.height + (top ? -dy : dy)) : item.height
  if (!text && horiz && vert && (item.kind === 'image' || item.kind === 'pen' || constrain)) {
    const ratio = Math.max(0.001, item.height / item.width)
    if (Math.abs(dx) >= Math.abs(dy)) height = width * ratio
    else width = height / ratio
  }
  if (width === item.width && height === item.height) return item
  return {
    ...item,
    width,
    height,
    x: left ? item.x + item.width - width : item.x,
    y: !text && top ? item.y + item.height - height : item.y,
    points: item.points?.map(([x, y]) => [(x * width) / item.width, (y * height) / item.height]),
  }
}

function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const n = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(a.x + dx * n - p.x, a.y + dy * n - p.y)
}
export function contains(item: EaselObject, p: Point, scale: number) {
  const tol = 5 / scale
  const { x, y, width: w, height: h } = item
  const px = p.x - x,
    py = p.y - y
  if (item.kind === 'pen' || item.kind === 'arrow') {
    const points = pointsOf(item)
    if (points.length === 1) return Math.hypot(px, py) < tol
    if (item.kind === 'arrow' && points.length === 2) {
      const [a, b] = arrowHead(points[0], points[1])
      if ([a, b].some((pt) => segmentDistance(p, pt, points[1]) <= tol)) return true
    }
    return points.some((q, i) => i > 0 && segmentDistance(p, points[i - 1], q) <= tol)
  }
  if (item.kind === 'ellipse')
    return Math.hypot((px - w / 2) / (w / 2 + tol), (py - h / 2) / (h / 2 + tol)) <= 1
  return px >= -tol && py >= -tol && px <= w + tol && py <= h + tol
}

export function placedShape(item: EaselObject, end: Point, square = false): EaselObject {
  const dx = end.x - item.x,
    dy = end.y - item.y
  if (Math.abs(dx) < 3 && Math.abs(dy) < 3)
    return { ...item, x: item.x - 100, y: item.y - 100, width: 200, height: 200 }
  const side = Math.max(12, Math.abs(dx), Math.abs(dy))
  const width = square ? side : Math.max(12, Math.abs(dx))
  const height = square ? side : Math.max(12, Math.abs(dy))
  return { ...item, x: item.x - (dx < 0 ? width : 0), y: item.y - (dy < 0 ? height : 0), width, height }
}
export type Guide = { axis: 'x' | 'y'; coord: number; start: number; end: number }
function alignment(
  subject: Frame,
  others: Frame[],
  axis: 'x' | 'y',
  tolerance: number,
): { gap: number; guide?: Guide } {
  const size = axis === 'x' ? 'width' : 'height'
  const cross = axis === 'x' ? 'y' : 'x'
  const extent = axis === 'x' ? 'height' : 'width'
  let best: Guide | undefined
  let gap = Infinity
  const marks = (f: Frame) => [f[axis], f[axis] + f[size] * 0.5, f[axis] + f[size]]
  const current = marks(subject)
  for (const other of others)
    for (const coord of marks(other))
      for (const value of current) {
        const delta = coord - value
        if (Math.abs(delta) > tolerance || Math.abs(delta) >= Math.abs(gap)) continue
        gap = delta
        best = {
          axis,
          coord,
          start: Math.min(subject[cross], other[cross]),
          end: Math.max(subject[cross] + subject[extent], other[cross] + other[extent]),
        }
      }
  return { gap: best ? gap : 0, guide: best }
}
export function snapped(item: EaselObject, others: EaselObject[], scale: number) {
  const rest = others.filter((o) => o.id !== item.id)
  const h = alignment(item, rest, 'x', 6 / scale)
  const v = alignment(item, rest, 'y', 6 / scale)
  return {
    item: { ...item, x: item.x + h.gap, y: item.y + v.gap },
    guides: [h.guide, v.guide].filter((g) => !!g),
  }
}

export interface DrawingGesture {
  item: EaselObject
  origin: Point
  handle?: Handle
  create: boolean
  points?: Point[]
  moved?: boolean
  next?: EaselObject
}

// A Capture and an Easel use the same drawing gestures. Keep points in canvas
// coordinates until the last sample so a backwards arrow retains its direction.
export function dragObject(g: DrawingGesture, p: Point, scale: number, constrain: boolean) {
  const dx = p.x - g.origin.x,
    dy = p.y - g.origin.y
  if (!g.moved && Math.hypot(dx, dy) * scale < 2) return
  g.moved = true
  if (g.handle) return resize(g.item, g.handle, dx, dy, constrain)
  if (!g.create) return { ...g.item, x: g.item.x + dx, y: g.item.y + dy }
  if (!g.points) return placedShape(g.item, p, constrain)
  if (g.item.kind === 'pen') g.points.push(p)
  else g.points[1] = p
  return fitPoints(g.item, g.points)
}

export function finishObject(g: DrawingGesture) {
  if (g.next || !g.create) return g.next
  const { item, origin } = g
  if (item.kind === 'pen' || item.kind === 'arrow') {
    const end = { x: origin.x + 140, y: origin.y - 70 }
    return fitPoints(item, item.kind === 'arrow' ? [origin, end] : [origin])
  }
  return placedShape(item, origin)
}
