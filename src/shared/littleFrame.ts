import type { Point, Rectangle, Size } from 'electron'

export const littleMinimum = { width: 408, height: 280 }
const initial = { width: 790, height: 610 }

function length(value: number | undefined, axis: keyof Size, limit: number) {
  const preferred =
    typeof value === 'number' && Number.isSafeInteger(value) && value >= littleMinimum[axis]
      ? value
      : initial[axis]
  return Math.min(limit, preferred)
}

// Store the user's size only. A link from a second display should not pull
// the user back to the display where they resized their last Little Arc.
export function littleFrame(area: Rectangle, size?: Size | null) {
  const width = length(size?.width, 'width', area.width)
  const height = length(size?.height, 'height', area.height)
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  }
}

// An opening transform never changes the page viewport. Keep its starting
// rectangle inside the surface even for a pointer at a display edge.
export function littleOrigin(frame: Rectangle, cursor: Point) {
  const scale = Math.min(0.18, 88 / frame.width)
  const offset = (delta: number, length: number) =>
    Math.min(length * (1 - scale / 2), Math.max((length * scale) / 2, delta))
  return {
    x: offset(cursor.x - frame.x, frame.width),
    y: offset(cursor.y - frame.y, frame.height),
    scale,
  }
}
