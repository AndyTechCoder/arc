import type { Rectangle } from 'electron'

export interface DocumentPicture {
  width: number
  height: number
  back: boolean
  initial: boolean
}
// Electron's integer conversion for window positions rejects JavaScript
// negative zero. An edge slide can pass through (-0.5, 0) on any frame.
export const pixelPoint = (value: number) => Math.round(value) || 0
export const headerHeight = 32
export function validDocumentPicture(v: DocumentPicture) {
  return (
    !!v &&
    typeof v.back === 'boolean' &&
    typeof v.initial === 'boolean' &&
    [v.width, v.height].every((n) => Number.isFinite(n) && n >= 0) &&
    !!v.width === !!v.height
  )
}

function documentLimits(area: Rectangle) {
  const minWidth = Math.min(228, area.width)
  const minHeight = Math.min(104 + headerHeight, area.height)
  const maxWidth = Math.max(minWidth, Math.floor(area.width * 0.8))
  const maxHeight = Math.max(minHeight, Math.floor(area.height * 0.8))
  return { minWidth, minHeight, maxWidth, maxHeight }
}

export function documentFrame(area: Rectangle, request: DocumentPicture, last?: Rectangle) {
  const prior = request.initial ? undefined : last
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, pixelPoint(v)))
  const { minWidth, minHeight, maxWidth, maxHeight } = documentLimits(area)
  const width = clamp(prior?.width ?? (request.width || 384), minWidth, maxWidth)
  const height = clamp(prior?.height ?? (request.height || 240) + headerHeight, minHeight, maxHeight)
  const right = area.x + area.width - width
  const bottom = area.y + area.height - height
  const x = clamp(prior?.x ?? right - 10, area.x, right)
  const y = clamp(prior?.y ?? bottom - 10, area.y, bottom)
  return { x, y, width, height, minWidth, minHeight, maxWidth, maxHeight }
}

// A floating document slides straight back across a crossed edge. Even a
// position just one point inside an edge is a deliberate placement.
export function documentLanding(box: Rectangle, area: Rectangle): Rectangle {
  const axis = (point: number, size: number, min: number, room: number) => {
    const spare = Math.max(0, room - size)
    const inset = Math.min(10, Math.floor(spare / 2))
    if (point < min) return min + inset
    if (point > min + spare) return min + spare - inset
    return pixelPoint(point)
  }
  return {
    x: axis(box.x, box.width, area.x, area.width),
    y: axis(box.y, box.height, area.y, area.height),
    width: box.width,
    height: box.height,
  }
}

export function slideDocument(start: Rectangle, target: Rectangle, elapsedMs: number) {
  const t = Math.max(0, elapsedMs) * 0.024
  const rest = elapsedMs >= 400 ? 0 : (1 + t) * Math.exp(-t)
  return {
    ...target,
    x: pixelPoint(target.x + (start.x - target.x) * rest),
    y: pixelPoint(target.y + (start.y - target.y) * rest),
  }
}

// Creating the native control window can block the main loop, especially
// on its first launch. Advance by real time at normal frame rates, but don't
// spend the entire spring while AppKit is still constructing the window.
export function pictureFlight(start: Rectangle, target: Rectangle, since: number) {
  let elapsed = 0
  let previous = since
  return (now: number) => {
    elapsed += Math.min(50, Math.max(0, now - previous))
    previous = Math.max(previous, now)
    return slideDocument(start, target, elapsed)
  }
}

export interface DocumentPinch {
  frame: Rectangle
  precise: Rectangle
}

export function sameFrame(a: Rectangle, b: Rectangle) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

// Use the fractional bounds between samples. A slow pinch can change each
// dimension by less than half a point for the entire gesture. A native move
// or a size change outside this gesture invalidates the previous anchor.
export function magnifyDocument(
  box: Rectangle,
  area: Rectangle,
  x: number,
  y: number,
  amount: number,
  previous?: DocumentPinch,
): DocumentPinch {
  if (![x, y, amount].every(Number.isFinite)) return { frame: box, precise: box }
  const start = previous && sameFrame(previous.frame, box) ? previous.precise : box
  const scale = Math.min(2, Math.max(0.5, 1 + amount))
  const { minWidth, minHeight, maxWidth, maxHeight } = documentLimits(area)
  const content = Math.max(1, start.height - headerHeight)
  const width = Math.min(maxWidth, Math.max(minWidth, start.width * scale))
  const height = Math.min(maxHeight, Math.max(minHeight, content * scale + headerHeight))

  // Convert the point in the native window to the unrounded frame. The
  // header stays fixed and only the document below it scales vertically.
  const left = start.x + (box.x + x - start.x) * (1 - width / start.width)
  const top =
    start.y + Math.max(0, box.y + y - start.y - headerHeight) * (1 - (height - headerHeight) / content)
  const next = {
    x: pixelPoint(left),
    y: pixelPoint(top),
    width: pixelPoint(width),
    height: pixelPoint(height),
  }
  const frame = documentLanding(next, area)
  // Forget overshoot on a constrained axis so reversing direction responds
  // immediately at an edge or a size limit.
  const precise = {
    x: frame.x === next.x ? left : frame.x,
    y: frame.y === next.y ? top : frame.y,
    width,
    height,
  }
  return { frame, precise }
}
