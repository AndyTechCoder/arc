import test from 'node:test'
import assert from 'node:assert/strict'
import {
  duration,
  frameCount,
  lessons,
  tourState,
  pictureFrame,
  spaceOffset,
  searchFrame,
  splitFrame,
  noteCaret,
} from '../../src/ui/setup/tour/timeline'
import { welcomeFrame, shadeAlpha, shadeDuration } from '../../src/shared/welcomeFrame'

test('the welcome window leaves room for the menu on both measured Mac display sizes', () => {
  assert.deepEqual(welcomeFrame({ x: 0, y: 0, width: 1024, height: 768 }, 25), {
    x: 36,
    y: 31,
    width: 952,
    height: 696,
  })
  assert.deepEqual(welcomeFrame({ x: 0, y: 0, width: 1440, height: 900 }, 25), {
    x: 80,
    y: 36,
    width: 1280,
    height: 800,
  })
  assert.deepEqual(welcomeFrame({ x: 0, y: 0, width: 1920, height: 1080 }, 25), {
    x: 320,
    y: 70,
    width: 1280,
    height: 800,
  })
  assert.deepEqual(welcomeFrame({ x: -1400, y: -100, width: 1400, height: 870 }, -60), {
    x: -1340,
    y: -60,
    width: 1280,
    height: 798,
  })
})
test('the launch dimmer fades in, holds through the glow and fades out under the lettering', () => {
  assert.equal(shadeAlpha(0), 0)
  assert.ok(shadeAlpha(380) < shadeAlpha(970))
  assert.equal(Math.round(255 * (1 - shadeAlpha(1800))), 38)
  assert.equal(shadeAlpha(1800), shadeAlpha(4000))
  assert.ok(shadeAlpha(4500) > shadeAlpha(6200))
  assert.equal(shadeAlpha(shadeDuration), 0)
  assert.equal(shadeAlpha(shadeDuration + 400), 0)
})
test('lesson timing follows each drag and clamps at the end of the 60 Hz reference', () => {
  assert.equal(duration, 8500)
  assert.equal(frameCount, 510)
  for (const step of lessons) {
    for (let i = 0; i < frameCount; i++) {
      const { x, y, scale } = tourState(step, i)
      assert.ok(x > 0 && x < 960 && y > 0 && y < 600)
      assert.ok(scale > 0 && scale <= 1)
    }
    assert.deepEqual(tourState(step, 510), tourState(step, 509))
  }
  assert.equal(tourState('pin', 216).y, 280)
  assert.equal(tourState('pin', 216).scale, 0.79)
  assert.equal(tourState('pin', 240).scale, 1)
  assert.equal(tourState('spaces', 470).y, 303.5)
  assert.equal(tourState('split', 383).x, 584.5)
  assert.equal(tourState('split', 434).x, 417)
  assert.equal(tourState('newTab', 96).x, 108)
  assert.equal(tourState('newTab', 139).opacity, 1)
  assert.equal(tourState('newTab', 140).opacity, 0)
  assert.equal(tourState('newTab', 240).opacity, 0)
  assert.equal(tourState('newTab', 263).opacity, 1)
  assert.equal(tourState('split', 446).scale, 0.79)
  assert.equal(tourState('split', 491).scale, 1)
  assert.equal(tourState('pin', 423).scale, 1)
  assert.equal(tourState('pin', 509).opacity, 0)
})

test('still frames preserve motion, key presses, split geometry and both blinking carets', () => {
  let skipped = 0
  for (const lesson of lessons) {
    for (let i = 0; i < frameCount; i++) {
      const frame = pictureFrame(lesson, i)
      if (frame !== i) skipped++
      if (lesson === 'spaces') {
        assert.equal(spaceOffset(i), spaceOffset(frame))
        assert.equal(noteCaret(i), noteCaret(frame))
      }
      if (lesson === 'newTab') assert.deepEqual(searchFrame(frame), searchFrame(i))
      if (lesson === 'split') assert.deepEqual(splitFrame(frame), splitFrame(i))
      assert.deepEqual({ ...tourState(lesson, frame), f: i }, tourState(lesson, i))
    }
  }
  assert.ok(skipped > 700)
})

test('the two Space swipes differ by a frame and split content paints after the outline arrives', () => {
  assert.deepEqual([140, 141, 142, 143, 154].map(spaceOffset), [0, 60, 60, 132, 214])
  assert.deepEqual([289, 290, 291, 292, 303].map(spaceOffset), [214, 154, 109, 82, 0])
  assert.equal(splitFrame(140).right, 319)
  assert.equal(splitFrame(151).right, 587)
  assert.equal(splitFrame(196).ready, false)
  assert.equal(splitFrame(197).ready, true)
  assert.equal(splitFrame(381).right, 587)
  assert.equal(splitFrame(423).right, 429.5)
})
test('Command‑T types before results arrive, blinks on a pause and reveals close on hover', () => {
  assert.deepEqual(searchFrame(138), { text: 'g', results: '', caret: true, hover: false })
  assert.deepEqual(searchFrame(156), { text: 'ge', results: 'g', caret: true, hover: false })
  assert.deepEqual(searchFrame(183), { text: 'get', results: 'get', caret: true, hover: false })
  assert.deepEqual(searchFrame(211), { text: 'get', results: 'get', caret: false, hover: false })
  assert.deepEqual(searchFrame(235), { text: 'gett', results: 'get', caret: true, hover: false })
  assert.deepEqual(searchFrame(265), { text: 'gett', results: 'gett', caret: false, hover: false })
  assert.deepEqual(searchFrame(302), { text: 'gett', results: 'gett', caret: true, hover: true })
})
