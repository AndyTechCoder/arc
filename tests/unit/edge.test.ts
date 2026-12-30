import test from 'node:test'
import assert from 'node:assert/strict'
import { EdgeDwell, edgeRegion, revealProgress } from '../../src/shared/edge'

const size = { width: 1100, height: 800, sidebarWidth: 264 }
test('the floating sidebar ignores a brush and a pointer coming from outside', () => {
  const tracker = new EdgeDwell()
  const sample = (x: number, t: number, y = 300) => tracker.sample({ x, y }, size, t, false)
  assert.equal(sample(-65, 0), undefined)
  assert.equal(sample(-100, 2000), undefined)
  assert.equal(sample(450, 2010), undefined)
  assert.equal(sample(2, 2040), 130)
  assert.equal(sample(60, 2125), undefined)
  assert.equal(sample(-100, 2130), 130)
  assert.equal(sample(-100, 2259), 1)
  assert.equal(sample(-100, 2260), 'show')
  tracker.reset()
  assert.equal(sample(500, 3000), undefined)
  assert.equal(sample(-350, 3100), undefined)
  assert.equal(sample(-150, 3200), undefined)
  assert.equal(sample(-2, 3400), 130)
  assert.equal(sample(-2, 3530), 'show')
})
test('continuous motion can extend the wait by 75 ms and keeps the full leave distance', () => {
  const tracker = new EdgeDwell()
  const sample = (x: number, t: number, open = false) => tracker.sample({ x, y: 455 }, size, t, open)
  sample(840, 0)
  assert.equal(sample(-8, 100), 130)
  assert.equal(sample(-40, 140), 130)
  assert.equal(sample(-65, 180), 125)
  assert.equal(sample(-90, 240), 65)
  assert.equal(sample(-118, 304), 1)
  assert.equal(sample(-119, 305), 'show')
  assert.equal(sample(-250, 350, true), undefined)
  assert.equal(sample(345, 420, true), undefined)
  assert.equal(sample(346, 460, true), 'hide')
  assert.equal(sample(-257, 610, true), 'hide')
})
test('the outside region avoids the titlebar and extends slightly below the window', () => {
  for (const y of [8, 15, 30, 818]) assert.equal(edgeRegion({ x: -55, y }, size), 'away')
  for (const y of [45, 60, 740, 792, 816]) assert.equal(edgeRegion({ x: -95, y }, size), 'outside')
  assert.equal(edgeRegion({ x: 3, y: 25 }, size), 'near')
  assert.equal(edgeRegion({ x: 4, y: 44 }, size), 'strip')
  assert.equal(edgeRegion({ x: -256, y: 100 }, size), 'outside')
  assert.equal(edgeRegion({ x: -270, y: 100 }, size), 'away')
})
test('the reveal lands near 115 ms and peaks inside the page margin for all widths', () => {
  assert.equal(revealProgress(0, 264), 0)
  assert.ok(Math.abs(revealProgress(115, 264) - 1) < 0.004)
  assert.ok(revealProgress(146, 264) > 1.014)
  for (const width of [164, 228, 264, 400, 500]) {
    for (let ms = 0; ms < 256; ms++)
      assert.ok((width + 5.5) * (revealProgress(ms, width) - 1) + 5.5 < 10)
    assert.ok(Math.abs(revealProgress(254, width) - 1) < 0.002)
  }
})

test('full screen opens at five points after 100 ms including a slow approach', () => {
  const window = { ...size, fullscreen: true }
  for (const x of [6, 8, 10, 12, 20]) {
    const tracker = new EdgeDwell()
    for (const now of [0, 100, 1000])
      assert.equal(tracker.sample({ x, y: 200 }, window, now, false), undefined)
  }
  for (const x of [0, 3, 5]) {
    const tracker = new EdgeDwell()
    const sample = (x: number, t: number) => tracker.sample({ x, y: 300 }, window, t, false)
    assert.equal(sample(30, 0), undefined)
    assert.equal(sample(x, 40), 100)
    assert.equal(sample(x, 139), 1)
    assert.equal(sample(x, 140), 'show')
  }
  for (const [delta, delay] of [
    [1, 60],
    [0.5, 80],
  ]) {
    const tracker = new EdgeDwell()
    const sample = (x: number, t: number) => tracker.sample({ x, y: 300 }, window, t, false)
    assert.equal(sample(5 + delta, 0), undefined)
    assert.equal(sample(5, delay), 100)
    assert.equal(sample(5 - delta, 2 * delay), 100 - delay)
    assert.equal(sample(5 - delta, delay + 100), 'show')
  }
  const ordinary = new EdgeDwell()
  assert.equal(ordinary.sample({ x: 5, y: 200 }, size, 0, false), undefined)
  assert.equal(ordinary.sample({ x: 4, y: 200 }, size, 10, false), 130)
})
