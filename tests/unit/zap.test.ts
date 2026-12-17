import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zapBounds, zapMenu, zapSlot } from '../../src/shared/zap'

test('Zap steps through the ordered groups and keeps the right edge in the last step', () => {
  assert.deepEqual(
    [-1, 0, 0.19, 0.2, 0.41, 0.75, 0.99, 1, 2].map((x) => zapSlot(x, 5)),
    [0, 0, 0, 1, 2, 3, 4, 4, 4],
  )
  assert.equal(zapSlot(1, 1), 0)
})

test('Zap adds four points around a zoomed target and puts the 426 point card under it', () => {
  const el = { x: 0.1, y: 0.25, width: 0.415, height: 0.25 }
  assert.deepEqual(zapBounds(el, 1000, 800), { left: 96, top: 196, width: 423, height: 208 })
  assert.deepEqual(zapMenu(el, 1000, 800), { left: 94, top: 412, width: 426, height: 89.5 })
  assert.equal(zapMenu({ ...el, y: 0.9, height: 0.01 }, 1000, 800).top, 618.5)
})

test('the Zap controls remain inside narrow, short, and partly scrolled panes', () => {
  for (const width of [116, 210, 250, 370, 391, 768, 1942])
    for (const height of [110, 196, 235, 480, 1024])
      for (const x of [-0.2, 0, 0.7, 0.95])
        for (const y of [-0.3, 0, 0.6, 0.9]) {
          const card = zapMenu({ x, y, width: 0.5, height: 0.7 }, width, height)
          assert.ok(card.left >= 6 && card.left + card.width <= width - 6)
          assert.ok(card.top >= 6 && card.top + card.height <= height - 6)
        }
})
