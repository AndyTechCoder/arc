import type { Frame } from './easel'

type Size = Pick<Frame, 'width' | 'height'>
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

// Both positions and occlusion tests use the same seven-tool rectangle.
// A tiny capture can use the dimmed area around the image.
export function captureToolbar({ width, height }: Size): Frame {
  return {
    x: width < 296 ? (width - 272) / 2 : 12,
    y: height < 68 ? height + 8 : height - 56,
    width: 272,
    height: 44,
  }
}

function limits(view: Size, screen: Size | undefined) {
  const dx = screen ? (screen.width - view.width) / 2 : 0
  const dy = screen ? (screen.height - view.height) / 2 : 0
  const bar = screen
    ? captureToolbar(view)
    : {
        // Easel has a second button on the right, with both bars in the
        // same bottom strip even while the document scrolls underneath.
        x: 0,
        y: view.height - (view.width <= 390 ? 52 : 60),
        width: view.width,
        height: 44,
      }
  const ceiling = 6 - dy
  const floor = view.height + dy - 8
  const left = 8 - dx
  const right = view.width + dx - 8
  const bottom = (x: number, width: number, y: number) =>
    x < bar.x + bar.width + 8 && x + width > bar.x - 8 && y < bar.y + bar.height + 8
      ? Math.min(floor, bar.y - 8)
      : floor
  return { left, right, ceiling, floor, bottom }
}

// The returned position is relative to the image (Capture) or the
// visible part of the drawing surface (Easel), in points at the current zoom.
export function drawingColors(item: Frame, view: Size, screen?: Size) {
  const { left, right, ceiling, floor, bottom } = limits(view, screen)
  const scale = Math.max(0, Math.min(1, (right - left) / (screen ? 182 : 180)))
  const w = (screen ? 182 : 180) * scale
  const h = (screen ? 71 : 69) * scale
  const cx = item.x + item.width / 2
  const cy = item.y + item.height / 2
  const x = clamp(cx - w / 2, left, right - w)
  const above = item.y - h - (screen ? 14 : 13)
  const below = item.y + item.height + 13
  const fit = (y: number) => y >= ceiling && y + h <= floor && y + h <= bottom(x, w, y)
  if (fit(above)) return { x, y: above, side: 'above', scale }
  if (fit(below)) return { x, y: below, side: 'below', scale }

  // With a tall selection, try the two sides before covering any of the
  // drawing. Keep the pointer on the edge that faces the object.
  const moreOnRight = cx < (left + right) / 2
  for (const useRight of [moreOnRight, !moreOnRight]) {
    const beside = useRight ? item.x + item.width + 14 : item.x - w - 14
    const side = useRight ? 'right' : 'left'
    if (beside < left || beside + w > right) continue
    const desired = clamp(cy - h / 2, ceiling, floor - h)
    const y = clamp(desired, ceiling, bottom(beside, w, desired) - h)
    if (y + h >= item.y && y <= item.y + item.height) return { x: beside, y, side, scale }
  }

  // A shape can span the whole viewport. Leave the fixed controls exposed.
  const side = above >= ceiling ? 'above' : 'below'
  const desired = clamp(side === 'above' ? above : below, ceiling, floor - h)
  return { x, y: clamp(desired, ceiling, bottom(x, w, desired) - h), side, scale }
}

export function textTools(item: Frame, view: Size, screen?: Size) {
  const { left, right, ceiling, floor, bottom } = limits(view, screen)
  const w = 36
  const h = 80
  const x = clamp(item.x - w - (screen ? 12 : 14), left - 4, right - w)
  const offset = (item.height - h) / 2
  // Capture always follows the middle. Easel pins the control to the top
  // of tall selections so it stays beside the first line at high zoom.
  const desired = clamp(item.y + (screen ? offset : Math.min(0, offset)), ceiling + 1, floor - h - 6)
  return { x, y: clamp(desired, ceiling + 1, bottom(x, w, desired) - h) }
}
