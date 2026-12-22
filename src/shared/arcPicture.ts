import type { Rectangle } from 'electron'

const corners = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const
type Corner = (typeof corners)[number]
type Size = Pick<Rectangle, 'width' | 'height'>

export type ArcPicturePosition =
  { kind: 'corner'; corner: Corner; size?: Size } | { kind: 'absolute'; box: Rectangle }

function pair(value: unknown, min: number, max: number): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max)
  )
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Arc's property list stores these small Swift Codable enums as JSON data.
// Keep only geometry, never display metadata or unknown fields.
export function readArcPicture(value: unknown): ArcPicturePosition | undefined {
  if (typeof value === 'string' && value.length <= 2048) {
    try {
      value = JSON.parse(value)
    } catch {
      return
    }
  }
  if (!record(value) || Object.keys(value).length !== 1) return
  const screen = value.screen
  if (record(screen) && record(screen._0) && Object.keys(screen._0).length === 1) {
    const name = Object.keys(screen._0)[0]
    const corner = corners.find((c) => c === name)
    if (!corner || !record(screen._0[corner])) return
    const size = screen._1
    if (size == null) return { kind: 'corner', corner }
    if (!pair(size, 1, 16384)) return
    return { kind: 'corner', corner, size: { width: size[0], height: size[1] } }
  }
  const rect = record(value.absolute) ? value.absolute._0 : undefined
  if (
    !Array.isArray(rect) ||
    rect.length !== 2 ||
    !pair(rect[0], -131072, 131072) ||
    !pair(rect[1], 1, 16384)
  )
    return
  const [[x, y], [width, height]] = rect
  return { kind: 'absolute', box: { x, y, width, height } }
}

export function pictureDescription(position: ArcPicturePosition) {
  const size = position.kind === 'absolute' ? position.box : position.size
  const place =
    position.kind === 'absolute'
      ? 'Custom position'
      : {
          topLeft: 'Top left',
          topRight: 'Top right',
          bottomLeft: 'Bottom left',
          bottomRight: 'Bottom right',
        }[position.corner]
  return size ? place + ' · ' + Math.round(size.width) + ' × ' + Math.round(size.height) + ' pt' : place
}

export type PictureTarget<T> = { display: T; corner?: Corner; x?: number; y?: number; width?: number }

// AppKit uses a bottom-left origin at the primary display. Electron's
// window coordinates start at its top-left. Positions on monitors above
// or left of the primary display can legitimately be negative.
export function pictureTarget<T extends { bounds: Rectangle }>(
  position: ArcPicturePosition | undefined,
  primaryHeight: number,
  displays: T[],
  fallback: T,
): PictureTarget<T> {
  if (!position) return { display: fallback }
  if (position.kind === 'corner' && corners.includes(position.corner)) {
    const w = position.size?.width
    return {
      display: fallback,
      corner: position.corner,
      width: w && Number.isFinite(w) && w > 0 ? w : undefined,
    }
  }
  if (position.kind !== 'absolute' || !position.box) return { display: fallback }
  const { x, y: bottom, width, height } = position.box
  if (!pair([x, bottom], -131072, 131072) || !pair([width, height], 1, 16384))
    return { display: fallback }
  const y = primaryHeight - bottom - height
  let best = 0
  let display = fallback
  for (const candidate of displays) {
    const r = candidate.bounds
    const w = Math.min(r.x + r.width, x + width) - Math.max(r.x, x)
    const h = Math.min(r.y + r.height, y + height) - Math.max(r.y, y)
    if (w > 0 && h > 0 && w * h > best) {
      best = w * h
      display = candidate
    }
  }
  return best ? { display, width, x, y } : { display: fallback, width }
}

// Use the actual video aspect or requested call size when placing a
// corner. Each player applies its own size and work area constraints.
export function pictureOrigin(
  frame: Rectangle,
  area: Rectangle,
  target: PictureTarget<unknown>,
): Rectangle {
  if (target.x !== undefined && target.y !== undefined) return { ...frame, x: target.x, y: target.y }
  if (!target.corner) return frame
  return {
    ...frame,
    x: target.corner.endsWith('Left') ? area.x + 10 : area.x + area.width - frame.width - 10,
    y: target.corner.startsWith('top') ? area.y + 10 : area.y + area.height - frame.height - 10,
  }
}
