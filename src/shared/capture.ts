export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export interface Point {
  x: number
  y: number
}

export function boxFor(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

export function cropBox(box: Box, w: number, h: number, space = 0): Box {
  const x = Math.max(0, Math.min(w, box.x - space))
  const y = Math.max(0, Math.min(h, box.y - space))
  return {
    x,
    y,
    width: Math.min(w - x, Math.max(0, box.x + box.width + space - x)),
    height: Math.min(h - y, Math.max(0, box.y + box.height + space - y)),
  }
}

export function scaleBox(box: Box, w: number, h: number): Box {
  return { x: box.x * w, y: box.y * h, width: box.width * w, height: box.height * h }
}

// Prefer a well-defined image or block. Text runs, full-page wrappers and
// tiny buttons should yield to the nearest useful group on the page.
export function scoreBox(
  { width: w, height: h }: Box,
  viewWidth: number,
  viewHeight: number,
  tag: string,
  display: string,
) {
  let score = (w + h) / 1000
  if (Math.min(w, h) < 100) score -= 5
  if (w >= viewWidth) score -= 5
  if (h >= viewHeight) score -= 5
  if (w * h > 0.7 * viewHeight * viewWidth) score -= 5
  if (['IMG', 'PICTURE', 'OBJECT'].includes(tag)) score += 5
  if (display === 'inline') score -= 10
  return score
}

export function portraitGeometry(width: number, height: number) {
  const margin = 384
  const w = 4320
  const h = Math.round((w * height) / width)
  const totalWidth = w + margin * 2,
    totalHeight = h + margin * 2
  const ratio = Math.min(1, Math.sqrt(32_000_000 / (totalWidth * totalHeight)), 16000 / totalHeight)
  return {
    w,
    h,
    margin,
    ratio,
    totalWidth: Math.round(totalWidth * ratio),
    totalHeight: Math.round(totalHeight * ratio),
  }
}

// The image remains at its page size while space permits. The center of the
// card and its menu falls on the page's midline. In a very narrow pane the
// menu may use space next to the pane, as for a regular rectangular capture.
export function centeredImage(box: Box, width: number, height: number): Box {
  const reserve = width >= 400 ? 273 : 0
  const scale = Math.min(
    1,
    Math.max(1, width - reserve - 50) / box.width,
    Math.max(1, height - 24) / box.height,
  )
  const w = box.width * scale,
    h = box.height * scale
  return { x: (width - reserve - w) / 2, y: (height - h) / 2, width: w, height: h }
}
