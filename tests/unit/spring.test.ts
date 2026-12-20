import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spring } from '../../src/shared/spring'
import { peekClose, peekOpen, peekProgress } from '../../src/shared/peekMotion'

test('a row can reverse during a press with its presented position and velocity', () => {
  const pressed = spring(0.2, 0.5, 1, 0.992)
  const [position, velocity] = pressed(50)
  assert.ok(position < 1 && velocity < 0)
  const released = spring(0.2, 0.5, position, 1, velocity)
  assert.deepEqual(released(0), [position, velocity])
  assert.ok(released(1)[0] < position)
  assert.ok(Math.abs(released(450)[0] - 1) < 0.00002)
})

test('Peek passes the measured 95% marks and retains the small overshoot in each direction', () => {
  for (const [closing, ms, peak, amount] of [
    [false, 147, 245, 0.0044],
    [true, 143, 252, 0.0018],
  ] as const) {
    const { card } = peekProgress(ms, closing)
    assert.ok(Math.abs(card - 0.95) < 0.001)
    assert.ok(Math.abs(peekProgress(peak, closing).card - 1 - amount) < 0.0001)
    assert.equal(peekProgress(ms, !closing).backdrop, card)
  }
  for (const { frames } of [peekOpen, peekClose]) {
    assert.equal(frames[0].offset, 0)
    assert.equal(frames.at(-1)!.offset, 1)
    assert.ok(frames.every((f, i) => !i || f.offset > frames[i - 1].offset))
  }
})

test('the link fades on its own spring, delayed by 35% of the response on close', () => {
  assert.equal(peekProgress(0, false).image, 1)
  assert.ok(Math.abs(peekProgress(40, false).image - 0.373) < 0.001)
  assert.equal(peekProgress(60, false).tools, 0)
  assert.equal(peekProgress(130, false).tools, 1)
  assert.equal(peekProgress(50, true).tools, 0)
  assert.equal(peekProgress(78.75, true).image, 0)
  assert.ok(Math.abs(peekProgress(118.75, true).image - 0.528) < 0.001)
})
