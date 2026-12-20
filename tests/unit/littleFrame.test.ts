import { test } from 'node:test'
import assert from 'node:assert/strict'
import { littleFrame, littleOrigin } from '../../src/shared/littleFrame'

test('Little Arc keeps a size but centers each new window on the display of the link', () => {
  const display = { x: -1728, y: -163, width: 1728, height: 1042 }
  assert.deepEqual(littleFrame(display), { x: -1259, y: 53, width: 790, height: 610 })
  const size = { width: 895, height: 728 }
  assert.deepEqual(littleFrame(display, size), { x: -1311, y: -6, ...size })
  assert.deepEqual(littleFrame({ x: 12, y: 46, width: 700, height: 613 }, size), {
    x: 12,
    y: 46,
    width: 700,
    height: 613,
  })
  assert.deepEqual(littleFrame(display, { width: 0, height: NaN }), littleFrame(display))
  assert.deepEqual(littleFrame(display, null), littleFrame(display))
})

test('the Little Arc starting rectangle follows the link without going outside the live surface', () => {
  const frame = { x: 390, y: 70, width: 880, height: 620 }
  assert.deepEqual(littleOrigin(frame, { x: 545, y: 433 }), { x: 155, y: 363, scale: 0.1 })
  assert.deepEqual(littleOrigin(frame, { x: 10, y: 900 }), { x: 44, y: 589, scale: 0.1 })
  assert.deepEqual(littleOrigin(frame, { x: 1870, y: 5 }), { x: 836, y: 31, scale: 0.1 })
})
