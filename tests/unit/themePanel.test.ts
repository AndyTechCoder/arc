import test from 'node:test'
import assert from 'node:assert/strict'
import { themePanelFrame } from '../../src/shared/themePanel'

test('the Library theme panel follows the click past browser edges and stops at the Mac work area', () => {
  const work = { x: 0, y: 30, width: 1800, height: 1087 }
  for (const [browserTop, top] of [
    [32, 30],
    [80, 30],
    [134, 30],
    [203, 30],
    [300, 107],
    [920, 583],
  ]) {
    const y = browserTop + 73
    assert.deepEqual(themePanelFrame(work, 1339, 240, y), {
      frame: { x: 1339, y: top, width: 382, height: 534 },
      pivot: y - top,
      flip: false,
    })
  }
  assert.equal(themePanelFrame(work, 1339, 240, 381)?.frame.y, 115)
})

test('the editor flips toward its card on an adjacent display and falls back on tiny desktops', () => {
  const work = { x: -1280, y: -80, width: 1280, height: 820 }
  assert.deepEqual(themePanelFrame(work, -42, 240, 375), {
    frame: { x: -664, y: 109, width: 382, height: 534 },
    flip: true,
    pivot: 266,
  })
  assert.equal(themePanelFrame({ ...work, height: 500 }, -42, 240, 375), undefined)
  assert.equal(themePanelFrame(work, 42, 240, NaN), undefined)
  assert.equal(themePanelFrame(work, 42, 0, 370), undefined)
  const tight = { x: 480, y: 211, width: 445, height: 611 }
  const a = themePanelFrame(tight, 800, 240, 648)!
  // The right edge misses by 257 points, the left by 302.
  assert.equal(a.flip, false)
  assert.equal(a.frame.x, 543)
  assert.equal(a.frame.y, 288)
})
