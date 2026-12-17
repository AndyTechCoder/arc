import test from 'node:test'
import assert from 'node:assert/strict'
import { duration, frameCount, lessons, tourState, pictureFrame } from '../../src/ui/setup/tour/timeline'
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
  assert.equal(tourState('pin', 216).y, 282)
  assert.equal(tourState('pin', 216).scale, 0.76)
  assert.equal(tourState('pin', 240).scale, 1)
  assert.equal(tourState('spaces', 467).y, 304)
  assert.equal(tourState('split', 384).x, 586)
  assert.equal(tourState('split', 434).x, 418)
  assert.equal(tourState('newTab', 96).x, 108)
})

test('still frames never omit cursor motion or a press', () => {
  let skipped = 0
  for (const lesson of lessons) {
    for (let i = 0; i < frameCount; i++) {
      const frame = pictureFrame(lesson, i)
      if (frame !== i) skipped++
      assert.deepEqual({ ...tourState(lesson, frame), f: i }, tourState(lesson, i))
    }
  }
  assert.ok(skipped > 700)
})
