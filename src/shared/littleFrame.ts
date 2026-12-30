import type { Point, Rectangle, Size } from 'electron'

export const littleMinimum = { width: 408, height: 280 }
const initial = { width: 1185, height: 832 }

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

// Empty Little Arc is the search card itself. Its native window is inset
// from the usable top-right corner of the display under the pointer.
export function littleSearchFrame(area: Rectangle) {
  const x = Math.min(20, Math.max(0, area.width - 490))
  const y = Math.min(20, Math.max(0, area.height - 329))
  const width = Math.min(490, area.width - x)
  return {
    x: area.x + area.width - width - x,
    y: area.y + y,
    width,
    height: Math.min(329, area.height - y),
  }
}

// A moved search card supplies the same anchor. Keep as much of the
// preferred size as fits, moving the anchor only to meet the minimum.
export function expandedLittleFrame(area: Rectangle, card: Rectangle, size?: Size | null) {
  const preferred = littleFrame(area, size)
  const right = Math.min(
    area.x + area.width,
    Math.max(area.x + Math.min(area.width, littleMinimum.width), card.x + card.width),
  )
  const y = Math.max(area.y, Math.min(area.y + Math.max(0, area.height - littleMinimum.height), card.y))
  const width = Math.min(right - area.x, preferred.width)
  return { x: right - width, y, width, height: Math.min(area.y + area.height - y, preferred.height) }
}

// An opening transform never changes the page viewport. Keep its starting
// rectangle inside the surface even for a pointer at a display edge.
export function littleOrigin(frame: Rectangle, cursor: Point, search = false) {
  // An empty search card settles in place, even if the shortcut was
  // pressed with the pointer at the opposite edge of the display.
  if (search) return { x: frame.width / 2, y: frame.height / 2, scale: 0.98 }
  // An external link grows from the pointer, including the toolbar.
  const scale = 0.2
  const offset = (delta: number, length: number) =>
    Math.min(length * (1 - scale / 2), Math.max((length * scale) / 2, delta))
  return {
    x: offset(cursor.x - frame.x, frame.width),
    y: offset(cursor.y - frame.y, frame.height),
    scale,
  }
}
