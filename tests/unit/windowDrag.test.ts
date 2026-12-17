import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gripArea, permitsDrag, moveFrom } from '../../src/shared/windowDrag'

test('the grip ends sixty points from the card top and before the scrollbar', () => {
  for (const height of [0, 32, 40]) {
    const area = gripArea(930, height)
    assert.equal(area.height, 60 - height)
    assert.equal(permitsDrag({ x: 914, y: 59 - height }, area, 'pointer'), true)
    assert.equal(permitsDrag({ x: 400, y: 60 - height }, area, 'default'), false)
    assert.equal(permitsDrag({ x: 916, y: 21 - height / 2 }, area, 'pointer'), false)
    for (const cursor of ['text', 'hand', 'grabbing', 'ew-resize', 'ns-resize', 'move', 'custom']) {
      assert.equal(permitsDrag({ x: 130, y: 5 }, area, cursor), false)
    }
  }
})
test('a one-event slip leaves the window in place', () => {
  const window = { x: 40, y: 440 },
    first = { x: 201, y: 465 }
  assert.deepEqual(moveFrom(first, window, first), window)
  assert.deepEqual(moveFrom(first, window, { x: 260, y: 495 }), { x: 99, y: 470 })
  assert.deepEqual(moveFrom(first, window, { x: -14, y: 476 }), { x: -175, y: 451 })
})
