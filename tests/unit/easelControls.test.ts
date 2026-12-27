import test from 'node:test'
import assert from 'node:assert/strict'
import { captureToolbar, drawingColors, textTools } from '../../src/shared/easelControls'
import type { Frame } from '../../src/shared/easel'

test('Capture preserves the ordinary palette gap and uses either side of a tall drawing', () => {
  const size = { width: 680, height: 540 }
  const screen = { width: 1024, height: 640 }
  const line = { x: 10, y: 180, width: 280, height: 8 }
  assert.deepEqual(drawingColors(line, size, screen), { x: 59, y: 95, side: 'above', scale: 1 })
  assert.deepEqual(drawingColors({ ...line, y: 4 }, size, screen), {
    x: 59,
    y: 25,
    side: 'below',
    scale: 1,
  })
  const tall = { x: 36, y: 11, width: 162, height: 517 }
  assert.equal(drawingColors(tall, size, screen).side, 'right')
  assert.equal(drawingColors({ ...tall, x: 463 }, size, screen).side, 'left')
  assert.deepEqual(captureToolbar({ width: 100, height: 14 }), { x: -86, y: 22, width: 272, height: 44 })
  assert.deepEqual(captureToolbar({ width: 296, height: 68 }), { x: 12, y: 12, width: 272, height: 44 })
})

test('the 36 × 80 type control stays beside the first line of a long Easel field', () => {
  const size = { width: 782, height: 576 }
  const short = { x: 180, y: 180, width: 282, height: 30 }
  const tall = { ...short, height: 184 }
  assert.deepEqual(textTools(short, size), { x: 130, y: 155 })
  assert.deepEqual(textTools(tall, size), { x: 130, y: 180 })
  assert.deepEqual(textTools(tall, size, size), { x: 132, y: 232 })
})

function overlap(a: Frame, b: Frame) {
  return a.x < b.x + b.width && a.y < b.y + b.height && b.x < a.x + a.width && b.y < a.y + a.height
}

test('drawing controls stay between the visible edges and never obscure the fixed tools', () => {
  for (const [width, height] of [
    [640, 379],
    [739, 540],
    [240, 540],
    [98, 22],
    [258, 245],
    [178, 190],
    [950, 800],
  ]) {
    for (const capture of [false, true]) {
      if (!capture && height < 160) continue
      const view = { width, height }
      const screen = capture
        ? { width: Math.max(560, width + 84), height: Math.max(360, height + 100) }
        : undefined
      const dx = screen ? (screen.width - width) / 2 : 0
      const dy = screen ? (screen.height - height) / 2 : 0
      const bar = capture
        ? captureToolbar(view)
        : { x: 0, y: height - (width <= 390 ? 52 : 60), width, height: 44 }
      for (const x of [-47, 0, width * 0.5, width - 12]) {
        for (const y of [-75, 0, 9, 88, height * 0.5, height - 6]) {
          for (const size of [10, 70, 200, height + 250]) {
            const item = { x, y, width: size, height: size }
            const colors = drawingColors(item, view, screen)
            const font = textTools(item, view, screen)
            for (const panel of [
              {
                ...colors,
                width: (capture ? 182 : 180) * colors.scale,
                height: (capture ? 71 : 69) * colors.scale,
              },
              { ...font, width: 36, height: 80 },
            ]) {
              assert.ok(panel.x >= -dx && panel.y >= -dy)
              assert.ok(panel.x + panel.width <= width + dx && panel.y + panel.height <= height + dy)
              assert.ok(!overlap(panel, bar), JSON.stringify({ item, view, screen, bar, panel }))
            }
          }
        }
      }
    }
  }
})
