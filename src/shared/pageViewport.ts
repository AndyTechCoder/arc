import type { Box } from './capture'

// DOM hit tests and client rects live in layout coordinates. Pinch pans
// a smaller rectangle over that layout without changing the page's CSS
// size. Keep scrollbar space in the bitmap, unlike visualViewport.width.
// This function is also serialized into an isolated Chromium world.
export function documentViewport(layout?: Pick<Box, 'width' | 'height'>) {
  const visual = window.visualViewport
  const scale = visual?.scale || 1
  // innerWidth and innerHeight round CSS pixels before site zoom.
  // A measured size can recover the fraction. Ignore a stale measurement
  // if the document has reflowed between the menu and the action.
  const extent = (inner: number, measured?: number) =>
    (measured && Math.abs(measured - inner) <= 1 ? measured : inner) / scale
  return {
    x: visual?.offsetLeft || 0,
    y: visual?.offsetTop || 0,
    width: extent(window.innerWidth, layout?.width),
    height: extent(window.innerHeight, layout?.height),
    scale,
  }
}

export function viewportFraction(box: Box, view: Box) {
  return {
    x: (box.x - view.x) / view.width,
    y: (box.y - view.y) / view.height,
    width: box.width / view.width,
    height: box.height / view.height,
  }
}

// Peek positions its first frame relative to the source view. The host
// applies site zoom separately when it converts the result to points.
export function visibleLink(box: Box, view: ReturnType<typeof documentViewport>) {
  const x = Math.max(box.x, view.x)
  const y = Math.max(box.y, view.y)
  const width = Math.min(box.x + box.width, view.x + view.width) - x
  const height = Math.min(box.y + box.height, view.y + view.height) - y
  if (width <= 0 || height <= 0) return
  return {
    x: (x - view.x) * view.scale,
    y: (y - view.y) * view.scale,
    width: width * view.scale,
    height: height * view.scale,
  }
}

// HTML <area> has no client rect. Chromium measures its coordinates in
// local CSS pixels from the image's origin, independently of intrinsic size.
// This only places UI after a real hit test. The browser chooses the link.
export function areaBounds(shape: string, coords: string, box: Box, width: number, height: number): Box {
  const name = shape.toLowerCase()
  if (name === 'default' || !width || !height || coords.length > 65536) return box
  const values = coords
    .trim()
    .split(/[,;\s]+/)
    .map(parseFloat)
  if (!values.every(Number.isFinite)) return box
  let [x, y, right, bottom] = values
  if (name === 'circle' || name === 'circ') {
    const r = values[2]
    if (!(r > 0)) return box
    right = x + r
    bottom = y + r
    x -= r
    y -= r
  } else if (name === 'polygon' || name === 'poly') {
    if (values.length < 6) return box
    right = x
    bottom = y
    for (let i = 2; i + 1 < values.length; i += 2) {
      x = Math.min(x, values[i])
      y = Math.min(y, values[i + 1])
      right = Math.max(right, values[i])
      bottom = Math.max(bottom, values[i + 1])
    }
  } else {
    if (values.length < 4) return box
    if (x > right) [x, right] = [right, x]
    if (y > bottom) [y, bottom] = [bottom, y]
  }
  x = Math.max(0, x)
  y = Math.max(0, y)
  right = Math.min(width, right)
  bottom = Math.min(height, bottom)
  if (right <= x || bottom <= y) return box
  const sx = box.width / width,
    sy = box.height / height
  return { x: box.x + x * sx, y: box.y + y * sy, width: (right - x) * sx, height: (bottom - y) * sy }
}
