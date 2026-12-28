import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PeekSwipe, peekTransform } from '../../src/shared/peekSwipe'

test('Peek takes a rightward start, follows a reversal and decides at release', () => {
  const gesture = new PeekSwipe()
  assert.equal(gesture.move(0, 0), false)
  assert.equal(gesture.move(-75, 3), true)
  assert.equal(gesture.closes, true)
  assert.equal(gesture.move(95, -10), true)
  assert.equal(gesture.distance, -20)
  assert.equal(gesture.closes, false)
  assert.equal(gesture.move(-80, 0), true)
  assert.equal(gesture.closes, true)
  for (const [x, y] of [
    [3, 0],
    [-2, 6],
    [0, -12],
  ]) {
    const blocked = new PeekSwipe()
    assert.equal(blocked.move(x, y), false)
    assert.equal(blocked.move(-95, 0), false)
    assert.equal(blocked.closes, false)
  }
})

test('the card keeps yielding to a long swipe while the button column moves back', () => {
  const original = peekTransform(0, 1128, 1074)
  assert.equal(original.scale, 1)
  const small = peekTransform(60, 1128, 1074)
  assert.ok(Math.abs(405 + small.x - 440) < 1)
  assert.ok(Math.abs(13 + small.y - 25) < 1)
  assert.ok(Math.abs(1128 * small.scale - 1102) < 1)
  assert.ok(Math.abs(1557 + small.controls - 1538) < 1)
  const far = peekTransform(165, 1232, 1035)
  assert.ok(Math.abs(1232 * far.scale - 1172) < 1)
  const further = peekTransform(495, 1232, 1035)
  assert.ok(further.x > far.x && further.x < far.x * 3)
  const reverse = peekTransform(-165, 1232, 1035)
  assert.ok(Math.abs(1232 * reverse.scale - 1291) < 1)
  assert.ok(reverse.x < 0 && reverse.y < 0 && reverse.controls > 0)
})

test('a narrow Peek keeps its center travel through a swipe and reversal', () => {
  // Arc for Mac, frames 3650, 3756 and 3731 of the 1086 × 1324 recording.
  // Choose inputs by the observed scale, since it records no wheel deltas.
  const forward = peekTransform(258, 657, 1270)
  assert.ok(Math.abs(657 * forward.scale - 616) < 1)
  assert.ok(Math.abs(345 + forward.x - 428) < 1)
  assert.ok(Math.abs(42 + forward.y - 82) < 1)
  const reverse = peekTransform(-71, 657, 1270)
  assert.ok(Math.abs(657 * reverse.scale - 674) < 1)
  assert.ok(Math.abs(345 + reverse.x - 310) < 1)
  assert.ok(Math.abs(1032 + reverse.controls - 1049) < 2)
  for (const width of [422, 657, 1128, 1232]) {
    const { x, y, scale } = peekTransform(90, width, 621)
    assert.ok(Math.abs(x + ((scale - 1) * width) / 2 - 1000 * (1 - scale)) < 0.001)
    assert.ok(Math.abs(y + ((scale - 1) * 621) / 2) < 0.001)
  }
})
