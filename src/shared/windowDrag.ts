export interface Grip {
  width: number
  height: number
}
export interface DragMove {
  x: number
  y: number
}
export function gripArea(pageWidth: number, toolbarHeight: number): Grip {
  return {
    width: Math.max(0, pageWidth - 14),
    height: Math.max(0, 60 - Math.max(0, toolbarHeight)),
  }
}

export function isArrow(cursor: string) {
  // Chromium's "pointer" is the standard arrow, "hand" is a CSS pointer.
  return cursor === 'pointer' || cursor === 'default'
}
export function permitsDrag(point: DragMove, grip: Grip, cursor: string) {
  return isArrow(cursor) && point.x >= 0 && point.x < grip.width && point.y >= 0 && point.y < grip.height
}

// AppKit begins its drag on the first mouseDragged after a press. A click
// with one small amount of slippage should leave the window where it was.
export function moveFrom(first: DragMove, origin: DragMove, point: DragMove) {
  return { x: Math.round(origin.x + point.x - first.x), y: Math.round(origin.y + point.y - first.y) }
}
