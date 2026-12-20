import type { NativeMenuItem } from '../../shared/bridge'
import { arrowHead, pointsOf } from '../../shared/easel'
import type { EaselObject } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { draw } from './easelDrawing'

export function duplicate(item: EaselObject) {
  return { ...item, id: uid(), x: item.x + 24, y: item.y + 24 }
}

export function drawingMenu(order = true, hints = true): NativeMenuItem[] {
  const edit = (id: string, label: string, key: string) =>
    hints ? { id, label, key: 'Mod+' + key } : { id, label }
  return [
    ...(order
      ? [
          { id: 'front', label: 'Bring to Front' },
          { id: 'back', label: 'Send to Back' },
        ]
      : []),
    { id: 'delete', label: 'Delete' },
    {},
    edit('cut', 'Cut', 'X'),
    edit('copy', 'Copy', 'C'),
    edit('paste', 'Paste', 'V'),
    {},
    edit('duplicate', 'Duplicate', 'D'),
  ]
}

// The handles enclose the shaft, not the wings. Use the complete painted
// extent for the transparent PNG even for perfectly horizontal arrows.
export function drawingPNG(item: EaselObject, options: Parameters<typeof draw>[2]) {
  const [from, to] = item.kind === 'arrow' ? pointsOf(item) : []
  const wings = from && to ? arrowHead(from, to) : []
  const xs = wings.map((w) => w.x),
    ys = wings.map((w) => w.y)
  const left = Math.min(item.x, ...xs) - 4,
    top = Math.min(item.y, ...ys) - 4
  const width = Math.max(item.x + item.width, ...xs) - left + 4
  const height = Math.max(item.y + item.height, ...ys) - top + 4
  const data = document.createElement('canvas')
  const ratio = Math.min(2, 2800 / Math.max(width, height))
  data.width = Math.ceil(width * ratio)
  data.height = Math.ceil(height * ratio)
  const ctx = data.getContext('2d')!
  ctx.scale(ratio, ratio)
  draw(ctx, { ...item, x: item.x - left, y: item.y - top }, options)
  return data.toDataURL()
}
