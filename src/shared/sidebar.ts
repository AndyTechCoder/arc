import { DEFAULT_WIDTH } from './workspace'

export const MIN_WIDTH = 164
export const MAX_WIDTH = 500
export const NARROW_WIDTH = 212

export function sidebarDrag(
  start: number,
  translation: number,
  velocity: number,
  windowWidth: number,
  canSnap = true,
  // The stored width can extend past half of a smaller window. A
  // pointer drag can also start partway through the reveal animation.
  visibleStart = Math.min(start, Math.floor(windowWidth / 2)),
) {
  const raw = Math.round(visibleStart + translation)
  const hidden = raw < MIN_WIDTH / 2
  const snap = canSnap && Math.abs(raw - DEFAULT_WIDTH) < 14 && Math.abs(velocity) < 50
  // If the edge is dragged all the way shut the previous docked width is
  // restored by the next toggle. The raw pointer may cross back during a drag.
  return {
    hidden,
    width: hidden
      ? start
      : Math.min(
          Math.floor(windowWidth / 2),
          MAX_WIDTH,
          Math.max(MIN_WIDTH, snap ? DEFAULT_WIDTH : raw),
        ),
  }
}

const music = [
  'bandcamp.com',
  'music.apple.com',
  'music.youtube.com',
  'nts.live',
  'pandora.com',
  'soundcloud.com',
  'spotify.com',
  'tidal.com',
]
export function musicSite(hostname: string) {
  return music.some((domain) => domain === hostname || hostname.endsWith('.' + domain))
}

// Begin at the midpoint of the right edge so the two partial dashes
// meet there, whatever the sidebar width. The line is outside the fill.
export function emptyFavoritesEdge(width: number) {
  const edge = width + 0.5,
    corner = width - 12
  return `M${edge} 46.75V81.5A12.5 12.5 0 0 1 ${corner} 94H12A12.5 12.5 0 0 1 -.5 81.5V12A12.5 12.5 0 0 1 12 -.5H${corner}A12.5 12.5 0 0 1 ${edge} 12Z`
}

// Arc keeps tiles at least 47 pt wide. After finding the minimum number
// of rows, it balances them without stretching an incomplete last row.
export function favoriteGrid(width: number, count: number) {
  const widest = Math.max(1, Math.min(4, Math.floor((width - 8) / 55)))
  const rows = Math.ceil(count / widest)
  const columns = rows ? Math.ceil(count / rows) : 1
  const tileWidth = (width - 8) / columns - 8
  const height = rows ? rows * 55 - 8 : 0
  function frame(i: number, scale = 2) {
    // At 1×, round thirds independently from the original grid. At
    // 349pt the visible tiles begin at 8, 122 and 235 and span 106px.
    // Rounding half-point origins again shifts the last tile right.
    const left = (i % columns) * (tileWidth + 8)
    const thirds = columns === 3 && scale === 1
    return {
      left: thirds ? Math.round(left) : Math.round(left * 2) / 2,
      top: Math.floor(i / columns) * 55,
      width: thirds ? Math.round(tileWidth) : tileWidth,
      height: 47,
    }
  }
  function slot(x: number, y: number) {
    const row = Math.min(rows - 1, Math.max(0, Math.floor((y + 4) / 55)))
    const col = Math.min(columns - 1, Math.max(0, Math.floor((x + 4) / (tileWidth + 8))))
    return Math.max(0, Math.min(count - 1, row * columns + col))
  }
  return { rows, columns, height, frame, slot }
}

export function favoriteDrop(ids: string[], id: string, slot: number) {
  const source = ids.indexOf(id)
  const order = ids.filter((item) => item !== id)
  order.splice(slot, 0, id)
  // Insertion points in the durable model refer to the original order.
  return { order, index: source >= 0 && source < slot ? slot + 1 : slot }
}

type Drop = {
  target?: import('./types').Position
  split?: import('./splitDrop').SplitDrop
}

// Treat the lower half of a row and the upper half of its neighbour
// as the same slot. Keep hover and pointer coordinates out of the key.
export function offeredSlot({ target, split }: Drop) {
  if (split) return ['split', split.tabId, split.kind, split.axis, split.index].join(':')
  if (target) return [target.spaceId, target.zone, target.folderId, target.index].join(':')
  return undefined
}

// Small sets share the address field. When that leaves less than 120 pt
// for the host and its controls the whole set moves above Favorites.
export function extensionGrid(width: number, count: number) {
  if (!count || width - 16 - count * 28 >= 120) return
  const fit = Math.max(1, Math.floor((width - 8) / 36))
  const rows = Math.ceil(count / fit)
  return { rows, columns: Math.ceil(count / rows) }
}

// Keep the domain centred. Reserve its actual width for a long address,
// and at least the space measured with a short domain for the remaining
// controls. Each extension is 32 pt wide with a 4 pt inter-button gap.
export function toolbarPinLimit(width: number, address: number, buttons: number) {
  return Math.max(0, Math.floor(((width - 10 - Math.max(196, address)) / 2 - buttons) / 36))
}

// Holding a lifted row in the narrow band immediately outside the
// tab list pages the sidebar. Leave the active split target to the page.
export const edgeHoldTime = 500
// A direct hit on a footer icon is deliberate. Arc starts showing that
// destination within 205 ms, even while the button is still down.
export const spaceIconHoldTime = 150
export function dragSpaceDirection(
  x: number,
  left: number,
  right: number,
  index: number,
  total: number,
) {
  if (index < 0) return 0
  if (index > 0 && x >= left - 24 && x <= left + 6) return -1
  if (index + 1 < total && x >= right - 6 && x <= right + 24) return 1
  return 0
}

// The 32 pt buttons and the window gutters stay fixed as the strip
// fills. Snap DOWN to half points, so spare space stays at the ends.
export function spaceDock(width: number, count: number) {
  const room = Math.max(22, width - 83)
  const half = (v: number) => Math.floor(2 * v) / 2
  const wide = Math.min(34, Math.max(22, half(room / Math.max(count, 1))))
  const squeezed = count * 22 > room
  // Avoid merging the 4 pt dots for extreme imports. At that point the
  // strip can scroll, with the wide cell kept visible.
  const small = squeezed ? Math.max(8, half((room - wide) / (count - 1))) : wide
  function left(index: number, expanded: number) {
    return small * index + (index > expanded ? wide - small : 0)
  }
  function hit(x: number, expanded: number) {
    const start = expanded * small
    if (x < start) return Math.max(0, Math.floor(x / small))
    if (x < start + wide) return expanded
    return Math.min(count - 1, expanded + 1 + Math.floor((x - start - wide) / small))
  }
  return { small, wide, squeezed, overflow: left(count, 0) > room, left, hit }
}
