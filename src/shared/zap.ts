// Bounds are fractions of the page viewport. Page zoom, window scale and the
// browser chrome's points are different coordinate systems.
export interface ZapBox {
  x: number
  y: number
  width: number
  height: number
}
export interface ZapGroup {
  selector: string
  count: number
}
export interface ZapPick {
  box: ZapBox
  groups: ZapGroup[]
}
export type ZapRequest =
  // Both axes use fractions of the view width. The shelf can commit on
  // the main thread before the guest receives its new viewport height.
  | { type: 'hover' | 'select'; x: number; y: number }
  | { type: 'preview'; index: number }
  | { type: 'clear' }
export type ZapResponse =
  | { type: 'hover'; box?: ZapBox }
  | { type: 'select'; pick?: ZapPick }
  | { type: 'preview'; index: number; boxes: ZapBox[] }
  | { type: 'layout'; box: ZapBox }
  | { type: 'scroll' }

export function zapSlot(fraction: number, groups: number) {
  return Math.max(0, Math.min(groups - 1, Math.floor(fraction * groups)))
}
export function zapBounds(box: ZapBox, width: number, height: number) {
  return {
    left: box.x * width - 4,
    top: box.y * height - 4,
    width: box.width * width + 8,
    height: box.height * height + 8,
  }
}
export function zapMenu(box: ZapBox, width: number, height: number) {
  const outline = zapBounds(box, width, height)
  const available = Math.max(0, width - 12)
  const w = Math.min(available, Math.max(394, outline.width + 3))
  const h = w < 238 ? 185.5 : w < 378 ? 137.5 : 89.5
  const left = Math.max(6, Math.min(width - 6 - w, outline.left - 2))
  const below = outline.top + outline.height + 8
  const above = outline.top - 8 - h
  const top = Math.max(6, Math.min(height - 6 - h, below + h + 6 <= height || above < 6 ? below : above))
  return { left, top, width: w, height: Math.min(h, Math.max(0, height - 12)) }
}
