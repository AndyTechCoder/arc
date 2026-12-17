import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pageProgress,
  settleTarget,
  swipeSpeed,
  releaseSpeed,
  settledProgress,
  recedingSidebar,
  libraryWidth,
  bandTravel,
  NewSpacePull,
  newSpaceTravel,
} from '../../src/shared/paging'

test('the Library and Spaces keep a fixed page footprint, and only the edge travel stretches', () => {
  assert.equal(libraryWidth(2, false), 'min(calc(100vw - 56px), 417px)')
  assert.equal(libraryWidth(8, true), 'min(calc(100vw - 56px), 2320px)')
  assert.equal(pageProgress(208.5, 417), 0.5)
  assert.equal(pageProgress(114, 228), 0.5)
  assert.ok(Math.abs(bandTravel(150) - 20.5) < 0.3)
  assert.ok(pageProgress(567, 417) < 1.06)
  assert.equal(recedingSidebar(1).opacity, 0)
  assert.equal(recedingSidebar(0).opacity, 1)
  assert.equal(recedingSidebar(0.13).scale, 0.987)
  assert.equal(settleTarget(0.49, 0), 0)
  assert.equal(settleTarget(0.51, 0), 1)
  assert.equal(settleTarget(0.1, 1.1), 1)
  assert.equal(settleTarget(0.7, -1.2), 0)
  assert.equal(settleTarget(0.01, 2), 0)
})
test('settling is monotonic even when the user swipes rapidly then reverses direction', () => {
  for (const from of [-0.08, 0.18, 0.75, 1.08])
    for (const to of [0, 1])
      for (const speed of [-55, 0, 25]) {
        let prior = from
        for (let i = 0; i < 300; i += 5) {
          const next = settledProgress(from, to, speed, i)
          assert.ok(Math.abs(next - to) <= Math.abs(prior - to) + 1e-9)
          assert.ok((next - to) * (from - to) >= 0)
          prior = next
        }
        assert.equal(prior, to)
      }
  assert.ok(Math.abs(settledProgress(0, 1, 0, 220) - 1) < 0.01)
})

test('New Space arms after a continuous hold and disarms immediately when the pull retreats', () => {
  const feedback = new NewSpacePull()
  assert.equal(newSpaceTravel(-10, 254), 0)
  assert.ok(Math.abs(newSpaceTravel(205, 254) - 14.5) < 0.1)
  assert.ok(newSpaceTravel(329, 254) < 22.5)
  assert.ok(newSpaceTravel(330, 254) >= 22.5)
  assert.equal(feedback.update(14.5, 0), false)
  assert.ok(Math.abs(feedback.ring - 0.6444) < 0.001)
  assert.equal(feedback.ready(500), false)
  assert.equal(feedback.update(22.5, 500), true)
  assert.equal(feedback.update(40, 570), false)
  assert.equal(feedback.ready(600), false)
  assert.equal(feedback.ready(601), true)
  assert.equal(feedback.update(22.4, 602), true)
  assert.equal(feedback.update(23, 610), true)
  assert.equal(feedback.ready(700), false)
  assert.equal(feedback.ready(711), true)
  feedback.update(0, 720, true)
  assert.equal(feedback.shown, 0)
  assert.equal(feedback.ring, 0)
})
test('the feedback disc overshoots, follows a reversal and settles identically at 60 and 120 Hz', () => {
  function simulate(rate: number) {
    const disc = new NewSpacePull()
    disc.update(20, 0)
    const samples: number[] = []
    for (let i = 1; i <= rate * 2; i++) {
      const ms = (1000 * i) / rate
      disc.advance(ms)
      if (i % (rate / 60) === 0) samples.push(disc.shown)
      if (i === rate / 2) disc.update(0, ms)
    }
    assert.equal(disc.shown, 0)
    return samples
  }
  const a = simulate(60),
    b = simulate(120)
  assert.ok(a[0] > 0 && a[0] < 0.05)
  assert.ok(Math.abs(a[19] - 1.015) < 0.001)
  assert.ok(a[31] < a[30] && a[31] > 0.8)
  assert.ok(a.every((n, i) => Math.abs(n - b[i]) < 0.00001))
})

test('flick velocity expires during a hold and never outweighs a reversal', () => {
  const start = swipeSpeed(0, 83, 42, 228)
  assert.ok(start > 8)
  assert.equal(settleTarget(83 / 228, releaseSpeed(start, 10)), 1)
  assert.equal(settleTarget(83 / 228, releaseSpeed(start, 120)), 0)
  const reverse = swipeSpeed(start, -58, 110, 228)
  assert.ok(reverse < 0)
  assert.equal(settleTarget(25 / 228, reverse), 0)
  assert.equal(swipeSpeed(start, -1, 8, 228), swipeSpeed(0, -1, 8, 228))
})
