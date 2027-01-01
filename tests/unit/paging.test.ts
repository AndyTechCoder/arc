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
  spaceCardRange,
  libraryRelease,
  libraryProgress,
  bandTravel,
  edgeReturn,
  SidebarWheel,
  NewSpacePull,
  newSpaceTravel,
  newSpaceInput,
} from '../../src/shared/paging'

test('the Spaces strip keeps both sides of each visible card ready at any scroll position', () => {
  const count = 1002
  for (const width of [360, 719.5, 1024, 2756]) {
    const max = 24 + count * 264 + 48 + 24 - width
    for (const offset of [0, 24, 239.5, 264, 2714.5, max / 2, max]) {
      const { start, end } = spaceCardRange(offset, width, count)
      assert.ok(start >= 0 && end <= count && end - start <= Math.ceil(width / 264) + 6)
      const left = Math.max(0, Math.floor((offset - 24) / 264) - 1)
      const right = Math.min(count, Math.ceil((offset + width - 24) / 264) + 1)
      assert.ok(start <= left && end >= right)
    }
  }
  assert.deepEqual(spaceCardRange(0, 740, 2), { start: 0, end: 2 })
})

test('the Library and Spaces keep a fixed page footprint, and only the edge travel stretches', () => {
  assert.equal(libraryWidth(2, false), 'min(calc(100vw - 56px), 417px)')
  assert.equal(libraryWidth(2, true), 'min(calc(100vw - 56px), 744.5px)')
  assert.equal(libraryWidth(8, true), 'min(calc(100vw - 56px), 2328.5px)')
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
  feedback.update(0, 720)
  assert.equal(feedback.shown, 0)
  assert.equal(feedback.ring, 0)
})
test('the disc arrives on the same frame and the returning ring follows the column at 60 and 120 Hz', () => {
  const disc = new NewSpacePull()
  assert.ok(Math.abs(newSpaceTravel(240, 298) - 16.6) < 0.5)
  for (const [travel, inset] of [
    [15, 27],
    [13.5, 22],
    [9.5, 10],
  ]) {
    disc.update(travel, 0)
    assert.ok(Math.abs(disc.shown * 47 - 20 - inset) < 0.5)
    assert.equal(disc.ring, travel / 22.5)
  }
  function simulate(rate: number) {
    const samples: number[] = []
    for (let i = 0; i <= rate / 2; i++) {
      const ms = (1000 * i) / rate
      const position = 15 * edgeReturn(ms)
      disc.update(position, ms)
      if (i % (rate / 60) === 0) samples.push(disc.shown)
      assert.ok(Math.abs(disc.ring * 22.5 - position) < 0.00001)
    }
    assert.equal(disc.shown, 0)
    return samples
  }
  const a = simulate(60)
  assert.equal(a[0], 1)
  assert.ok(a[2] > 0.89 && a[2] < 0.91)
  assert.ok(a.every((n, i) => !i || n <= a[i - 1]))
  assert.deepEqual(a, simulate(120))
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

test('Library rail stretches by the same distance on the lists and the full-width strip', () => {
  for (const width of [417, 744.5, 1440]) {
    assert.equal(libraryProgress(418, 836, true, width), 0.5)
    const x = libraryProgress(1136, 836, true, width)
    const y = libraryProgress(-300, 836, false, width)
    assert.ok(Math.abs((x - 1) * width - 21.244) < 0.01)
    assert.ok(Math.abs(x - 1 + y) < 1e-8)
    assert.equal(libraryRelease(412 / 836, 0, width), 0)
    assert.equal(libraryRelease(424 / 836, 0, width), 1)
  }
  assert.equal(libraryRelease(30 / 836, 1250 / 836, 417), 1)
  assert.equal(libraryRelease(80 / 836, 200 / 836, 417), 1)
  assert.equal(libraryRelease(300 / 836, 3750 / 836, 1044), 0)
  assert.ok(Math.abs(recedingSidebar(0.38, true).opacity - 0.24) < 1e-8)
  assert.ok(Math.abs(recedingSidebar(0.34).opacity - 0.449) < 1e-8)
  assert.ok(Math.abs(recedingSidebar(0.35).opacity - 0.43) < 1e-8)
  assert.equal(recedingSidebar(0.5).opacity, 0)
  assert.equal(recedingSidebar(0.5, true).opacity, 0)
})

test('a notched wheel subtracts reversals and ignores the entire 250 ms cooldown', () => {
  const wheel = new SidebarWheel()
  assert.equal(wheel.add(1, 0), 0)
  assert.equal(wheel.add(1, 51), 0)
  assert.equal(wheel.add(-1, 53), 0)
  assert.equal(wheel.add(-1, 60), 0)
  assert.equal(wheel.add(-1, 110), -1)
  for (let t = 111; t < 360; t += 2) assert.equal(wheel.add(3, t), 0)
  assert.equal(wheel.add(1, 360), 0)
  assert.equal(wheel.add(1, 395), 1)
  assert.equal(wheel.add(-3, 645), -1)
  assert.equal(wheel.add(0.25, 895), 0)
  assert.equal(wheel.add(0.75, 905), 0)
  assert.equal(wheel.add(0.01, 908), 1)
})

test('a second pull can catch the returning edge without a position jump', () => {
  for (const width of [164, 228, 263, 404]) {
    for (const delta of [1, 26, 151, 400, 1120]) {
      const travel = newSpaceTravel(delta, width)
      assert.ok(Math.abs(newSpaceInput(travel, width) - delta) < 1e-9)
      for (const elapsed of [0, 16, 60, 120, 220]) {
        const current = travel * edgeReturn(elapsed)
        const input = newSpaceInput(current, width)
        assert.ok(Math.abs(newSpaceTravel(input, width) - current) < 1e-9)
        assert.ok(newSpaceTravel(input + 2, width) > current)
      }
    }
  }
})
