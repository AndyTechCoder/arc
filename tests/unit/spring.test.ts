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

test('the last Space ring closes inward without overshoot and releases with a separate response', () => {
  const fill = spring(0.245, 1, 12.5, 0)
  const release = spring(0.32, 0.81, 0, 12.5)
  assert.deepEqual(fill(0), [12.5, 0])
  for (let ms = 0; ms <= 300; ms += 5) {
    const [hole, rate] = fill(ms)
    assert.ok(hole >= 0 && rate <= 0)
    assert.ok(hole >= fill(ms + 5)[0])
  }
  assert.ok(Math.abs(fill(50)[0] - 7.9) < 0.1)
  assert.ok(Math.abs(fill(100)[0] - 3.43) < 0.1)
  assert.ok(Math.abs(release(100)[0] - 8.25) < 0.15)
  const [radius, velocity] = release(80)
  const reverse = spring(0.245, 1, radius, 0, velocity)
  assert.deepEqual(reverse(0), [radius, velocity])
  assert.ok(Math.abs((reverse(0.01)[0] - radius) * 100000 - velocity) < 0.1)
})
