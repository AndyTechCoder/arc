import type { Box } from './capture'

// DOM hit tests and client rects live in layout coordinates. Pinch pans
// a smaller rectangle over that layout without changing the page's CSS
// size. Keep scrollbar space in the bitmap, unlike visualViewport.width.
// This function is also serialized into an isolated Chromium world.
export function documentViewport() {
  const visual = window.visualViewport
  const scale = visual?.scale || 1
  return {
    x: visual?.offsetLeft || 0,
    y: visual?.offsetTop || 0,
    width: window.innerWidth / scale,
    height: window.innerHeight / scale,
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
