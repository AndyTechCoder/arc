import type { Rectangle } from 'electron'

// window.open() dimensions describe the viewport. Keep the system's
// title bar reachable even on a small display or one left of the primary.
export function popupFrame(features: string, area: Rectangle, decoration: number) {
  const values = new Map<string, number>()
  for (const match of features.matchAll(
    /(?:^|[\s,])(width|height|innerwidth|innerheight|top|left|screenx|screeny)\s*=\s*([+-]?\d+)(?=$|[\s,])/gi,
  )) {
    const n = Number(match[2])
    if (Number.isSafeInteger(n)) values.set(match[1].toLowerCase(), n)
  }
  function size(name: 'width' | 'height', fallback: number, max: number) {
    const n = values.get(name) ?? values.get('inner' + name)
    return Math.max(1, Math.min(max, n ? Math.max(n, 100) : fallback))
  }
  function position(n: number | undefined, origin: number, remaining: number) {
    const high = Math.max(0, remaining)
    return n === undefined ? origin + Math.round(high / 2) : Math.max(origin, Math.min(n, origin + high))
  }
  const width = size('width', 640, area.width)
  const height = size('height', 720, area.height - decoration)
  const x = position(values.get('left') ?? values.get('screenx'), area.x, area.width - width)
  const y = position(
    values.get('top') ?? values.get('screeny'),
    area.y,
    area.height - height - decoration,
  )
  return { x, y, width, height, useContentSize: true }
}
