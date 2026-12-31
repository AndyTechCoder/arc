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

// The frozen image keeps its original coordinate space. A resized
// window fits that image and the selected crop with the same transform.
export function fitCapture(source: Box, view: Box, selection: Box) {
  const scale = Math.min(view.width / source.width, view.height / source.height)
  const width = source.width * scale
  const height = source.height * scale
  const image = { x: (view.width - width) / 2, y: (view.height - height) / 2, width, height }
  const lens = {
    x: image.x + selection.x * scale,
    y: image.y + selection.y * scale,
    width: selection.width * scale,
    height: selection.height * scale,
  }
  return { image, lens }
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

// Round the painted edges independently. A width rounded before adding
// the origin can lose one column or pull in the page beside the image.
export function pixelCrop(
  rect: Box,
  bitmap: Pick<Box, 'width' | 'height'>,
  scaleX = bitmap.width,
  scaleY = bitmap.height,
): Box {
  const x = Math.max(0, Math.min(bitmap.width - 1, Math.round(rect.x * scaleX)))
  const y = Math.max(0, Math.min(bitmap.height - 1, Math.round(rect.y * scaleY)))
  const right = Math.min(bitmap.width, Math.round((rect.x + rect.width) * scaleX))
  const bottom = Math.min(bitmap.height, Math.round((rect.y + rect.height) * scaleY))
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) }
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

export function sliderTint(stops: string[], amount: number) {
  const index = Math.min(1, Math.max(0, amount)) * (stops.length - 1)
  const i = Math.floor(index)
  const a = stops[i],
    b = stops[i + 1] ?? a
  return (
    '#' +
    [1, 3, 5]
      .map((offset) => {
        const left = parseInt(a.slice(offset, offset + 2), 16)
        const right = parseInt(b.slice(offset, offset + 2), 16)
        return Math.round(left + (right - left) * (index - i))
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}

// Portrait Mode's measured gradient uses the site's sRGB hue. The Space
// picker turns its wheel in Display P3, which clips the cyan end here.
export function portraitTint(hex: string) {
  const [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  const hue = !range
    ? 0
    : max === r
      ? (g - b) / range
      : max === g
        ? 2 + (b - r) / range
        : 4 + (r - g) / range
  const saturation = max ? range / max : 0
  // Approximate the boost in saturation in the reference's blue-site sample.
  const strength = saturation + (1 - saturation) * 0.22
  const color = (h: number) =>
    '#' +
    [5, 3, 1]
      .map((i) => {
        const k = (i + h + 6) % 6
        const value = 1 - strength * Math.max(0, Math.min(k, 4 - k, 1))
        return Math.round(value * 255)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  return [color(hue - 0.5), color(hue)]
}

export function coverCrop(width: number, height: number, destWidth: number, destHeight: number) {
  const factor = Math.max(destWidth / width, destHeight / height)
  const w = destWidth / factor,
    h = destHeight / factor
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }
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

export interface CapturedViewport {
  viewport: { width: number; height: number }
  scroll: Point
  // Only present while mapping an in-progress selection to document CSS.
  visible?: Box
}
export interface CaptureLayout extends CapturedViewport {
  rect: Box
}
export function captureLayout(
  original: CapturedViewport | undefined,
  display: Pick<Box, 'width' | 'height'>,
  target?: Box,
): CaptureLayout | undefined {
  if (!original || display.width <= 0 || display.height <= 0) return
  const { viewport, scroll } = original
  const { width, height } = viewport
  const box = target ?? { x: 0, y: 0, width: display.width, height: display.height }
  const visible = original.visible ?? { x: 0, y: 0, width, height }
  const sx = visible.width / display.width,
    sy = visible.height / display.height
  const rect = cropBox(
    {
      x: visible.x + box.x * sx,
      y: visible.y + box.y * sy,
      width: box.width * sx,
      height: box.height * sy,
    },
    width,
    height,
  )
  const layout = { rect, viewport, scroll }
  return validLayout(layout) ? layout : undefined
}
export function validLayout(layout?: Partial<CaptureLayout>): layout is CaptureLayout {
  const { viewport: v, scroll: s, rect: r } = layout ?? {}
  if (
    !v ||
    !s ||
    !r ||
    ![v.width, v.height, s.x, s.y, r.x, r.y, r.width, r.height].every(Number.isFinite)
  )
    return false
  return (
    v.width >= 1 &&
    v.height >= 1 &&
    v.width <= 8192 &&
    v.height <= 8192 &&
    v.width * v.height <= 24_000_000 &&
    r.x >= 0 &&
    r.y >= 0 &&
    r.width >= 1 &&
    r.height >= 1 &&
    r.x + r.width <= v.width + 0.01 &&
    r.y + r.height <= v.height + 0.01 &&
    Math.abs(s.x) < 1e8 &&
    Math.abs(s.y) < 1e8
  )
}
// Keep the same CSS viewport even on Retina monitors. Limit the bitmap
// surface, rather than changing a responsive page's media queries.
export function liveFrame(layout: CaptureLayout) {
  const { viewport, rect } = layout
  const ratio = Math.min(
    1,
    Math.sqrt(4_000_000 / (viewport.width * viewport.height)),
    4096 / viewport.width,
    4096 / viewport.height,
  )
  const width = Math.max(1, Math.round(viewport.width * ratio))
  const height = Math.max(1, Math.round(viewport.height * ratio))
  return { width, height, ratio, crop: pixelCrop(rect, { width, height }, ratio, ratio) }
}

export type LiveRequest =
  | { op: 'start'; doc: string; item: string }
  | { op: 'press'; token: string; x: number; y: number }
  | { op: 'stop' | 'reload'; token: string }
export interface LiveUpdate {
  token: string
  image?: string
  error?: boolean
}
