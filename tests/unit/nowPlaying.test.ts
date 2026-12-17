import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasTransport, playerStack } from '../../src/shared/nowPlaying'

test('short effects contribute to audibility without creating permanent player cards', () => {
  for (const duration of [1, 4.99, 5]) assert.equal(hasTransport(duration, 'none'), false)
  for (const duration of [5.01, Infinity, Number.NaN]) assert.equal(hasTransport(duration, 'none'), true)
  assert.equal(hasTransport(3, 'playing'), true)
  assert.equal(hasTransport(1, 'paused'), true)
})
test('closing the stack leaves two seven-point reveals and opening a volume drawer keeps the bottom edge', () => {
  const stack = playerStack(false, [false, true, false, true])
  assert.equal(stack.height, 47)
  assert.deepEqual(
    stack.frames.map((f) => [f.height, f.bottom, f.insetInline, f.opacity]),
    [
      [33, 0, 0, 1],
      [33, 7, 5, 0.8],
      [33, 14, 10, 0.6],
    ],
  )
  const open = playerStack(true, [true, false, false])
  assert.deepEqual(
    open.frames.map((f) => [f.height, f.bottom]),
    [
      [98.5, 0],
      [65.5, 103.5],
      [65.5, 174],
    ],
  )
  assert.equal(open.height, 239.5)
  assert.equal(playerStack(true, []).height, 0)
})
