import test from 'node:test'
import assert from 'node:assert/strict'
import { boostPosition, boostFrame, validBrush } from '../../src/shared/boostPanel'
import type { Boost } from '../../src/shared/types'
import { neutralBoostColors } from '../../src/shared/boost'

const screen = { x: 0, y: 25, width: 1600, height: 975 }
const browser = { x: 30, y: 75, width: 1200, height: 840 }
test('Boost centers on the browser edge and Code expands from the same trailing point', () => {
  const at = boostPosition(browser)
  const base = boostFrame(screen, at, 'palette')!
  assert.deepEqual(base.frame, { x: 1139, y: 290, width: 183, height: 588 })
  assert.equal(base.inset, 0)
  const popover = boostFrame(screen, base.at, 'advanced')!
  assert.deepEqual(popover.frame, { x: 1105, y: 290, width: 250, height: 588 })
  assert.equal(popover.frame.x + 250 - popover.inset, base.at.right)
  assert.deepEqual(boostFrame(screen, base.at, 'code')?.frame, {
    x: 842,
    y: 290,
    width: 480,
    height: 588,
  })
})

test('the palette stays on the owning display, including displays above and left of the primary Mac', () => {
  const work = { x: -1280, y: -800, width: 1280, height: 758 }
  const pin = boostFrame(work, { right: 0, top: 345 }, 'palette')!
  assert.deepEqual(pin.frame, { x: -193, y: -640, width: 183, height: 588 })
  const popover = boostFrame(work, pin.at, 'advanced')!
  assert.equal(popover.inset, 10)
  assert.equal(popover.frame.x, -250)
  const other = boostFrame(work, { right: -2000, top: -900 }, 'advanced')!
  assert.equal(other.inset, 57)
  assert.equal(other.frame.x, -1280)
  assert.equal(other.at.top, -790)
  assert.equal(boostFrame(work, other.at, 'code')?.frame.x, -1270)
  assert.equal(boostFrame({ ...screen, height: 585 }, pin.at, 'palette'), undefined)
  assert.equal(boostFrame(screen, { right: NaN, top: 2 }, 'code'), undefined)
})

test('ordinary editor patches cannot change a Profile, origin, activation, saved script or Zaps', () => {
  assert.equal(validBrush(neutralBoostColors), true)
  assert.equal(
    validBrush({
      font: '',
      hue: 180,
      darkOffset: -179,
      size: 125,
      case: 'capitalize',
      css: 'p{color:gray}',
    }),
    true,
  )
  for (const key of [
    'id',
    'profileId',
    'enabled',
    'host',
    'sharedBy',
    'js',
    'jsEnabled',
    'jsOrigin',
    'cssOrigin',
    'scriptDraft',
    'styleDraft',
    'hidden',
    'zoomOverrides',
    'constructor',
    '__proto__',
  ]) {
    assert.equal(validBrush({ invert: true, [key]: false } as Partial<Boost>), false)
  }
  for (const patch of [
    { hue: NaN },
    { font: 'invalid' },
    { strength: 1.2 },
    { saturation: -2 },
    { size: 101 },
    { name: '  ' },
  ])
    assert.equal(validBrush(patch), false)
})

test('an automatic palette clears Peek even if the display pushes it up into the tool column', () => {
  const area = { x: -1280, y: 20, width: 1280, height: 780 }
  const owner = { x: -844, y: 210, width: 830, height: 570 }
  const at = boostPosition(owner)
  const peek = { owner, tools: 3 as const }
  const ordinary = boostFrame(area, at, 'palette')!
  const clear = boostFrame(area, at, 'palette', peek)!
  assert.equal(ordinary.at.top, 202)
  assert.equal(clear.at.top, ordinary.at.top)
  assert.ok(clear.at.right < owner.x + owner.width - 100)
  for (const layout of ['palette', 'advanced', 'code'] as const) {
    const changed = boostFrame(area, clear.at, layout, peek)!
    assert.equal(changed.at.right, clear.at.right)
    assert.ok(changed.frame.x + changed.frame.width <= owner.x + owner.width - 100)
    assert.ok(changed.frame.x >= area.x + 10)
  }
  assert.deepEqual(
    boostFrame(screen, boostPosition(browser), 'palette', { owner: browser, tools: 3 }),
    boostFrame(screen, boostPosition(browser), 'palette'),
  )
})
