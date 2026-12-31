import test from 'node:test'
import assert from 'node:assert/strict'
import { captureLayout, fitCapture, liveFrame, pixelCrop, validLayout } from '../../src/shared/capture'

test('capture requests preserve CSS coordinates across zoom, centered image lifts and window sizes', () => {
  const viewport = { width: 800, height: 500 }
  const scroll = { x: 0, y: 901 }
  const view = { viewport, scroll }
  const screen = { x: 350, y: 95, width: 1200, height: 750 }
  const region = captureLayout(view, screen, { x: 90, y: 195, width: 210, height: 138 })!
  assert.deepEqual(region, { viewport, scroll, rect: { x: 60, y: 130, width: 140, height: 92 } })
  assert.deepEqual(liveFrame(region), { ...viewport, ratio: 1, crop: region.rect })
  assert.deepEqual(captureLayout(view, screen)?.rect, { x: 0, y: 0, ...viewport })
  assert.deepEqual(captureLayout(view, screen, { x: 900, y: 600, width: 450, height: 300 })?.rect, {
    x: 600,
    y: 400,
    width: 200,
    height: 100,
  })
})
test('a pinch stores the lifted pixels in the original layout without changing responsive breakpoints', () => {
  const viewport = { width: 960, height: 640 }
  const scroll = { x: 15, y: 530 }
  const visible = { x: 183, y: 97, width: 480, height: 320 }
  const view = { viewport, scroll, visible }
  const display = { width: 1200, height: 800 }
  assert.deepEqual(captureLayout(view, display), { viewport, scroll, rect: visible })
  const rect = { x: 233, y: 177, width: 130, height: 90 }
  const selected = captureLayout(view, display, { x: 125, y: 200, width: 325, height: 225 })!
  assert.deepEqual(selected, { viewport, scroll, rect })
  assert.deepEqual(liveFrame(selected), { ...viewport, ratio: 1, crop: rect })
})

test('a large viewport has a bounded bitmap and malformed rectangles cannot start a live website', () => {
  const layout = {
    viewport: { width: 4000, height: 4000 },
    scroll: { x: 0, y: 1200 },
    rect: { x: 3500, y: 3470, width: 500, height: 530 },
  }
  assert.ok(validLayout(layout))
  assert.deepEqual(liveFrame(layout), {
    width: 2000,
    height: 2000,
    ratio: 0.5,
    crop: { x: 1750, y: 1735, width: 250, height: 265 },
  })
  assert.equal(validLayout({}), false)
  assert.equal(validLayout({ ...layout, scroll: { x: 0, y: NaN } }), false)
  assert.equal(validLayout({ ...layout, viewport: { width: 25600, height: 720 } }), false)
  assert.equal(validLayout({ ...layout, rect: { ...layout.rect, x: 3610 } }), false)
  assert.equal(validLayout({ ...layout, rect: { ...layout.rect, width: -1 } }), false)
})

test('a resized Capture fits the frozen page and crop together without changing the saved coordinates', () => {
  const page = { x: 248, y: 66, width: 800, height: 600 }
  const crop = { x: 70, y: 140, width: 640, height: 220 }
  const live = { viewport: { width: 1600, height: 1200 }, scroll: { x: 0, y: 81 } }
  const saved = captureLayout(live, page, crop)
  assert.deepEqual(fitCapture(page, page, crop), {
    image: { x: 0, y: 0, width: 800, height: 600 },
    lens: crop,
  })
  assert.deepEqual(fitCapture(page, { x: 10, y: 15, width: 400, height: 500 }, crop), {
    image: { x: 0, y: 100, width: 400, height: 300 },
    lens: { x: 35, y: 170, width: 320, height: 110 },
  })
  assert.deepEqual(fitCapture(page, { x: 291, y: 33, width: 800, height: 300 }, crop), {
    image: { x: 200, y: 0, width: 400, height: 300 },
    lens: { x: 235, y: 70, width: 320, height: 110 },
  })
  assert.deepEqual(captureLayout(live, page, crop), saved)
  assert.deepEqual(saved?.rect, { x: 140, y: 280, width: 1280, height: 440 })
})

test('live cards use both edges of the original selection on every backing surface', () => {
  const layout = {
    viewport: { width: 4000, height: 4000 },
    scroll: { x: 0, y: 0 },
    rect: { x: 226.7, y: 167.4, width: 230.7, height: 57.35 },
  }
  const { width, height, ratio, crop } = liveFrame(layout)
  assert.equal(ratio, 0.5)
  assert.deepEqual(crop, { x: 113, y: 84, width: 116, height: 28 })
  assert.deepEqual(
    pixelCrop(layout.rect, { width: width * 2, height: height * 2 }, ratio * 2, ratio * 2),
    { x: 227, y: 167, width: 230, height: 58 },
  )
  const page = { width: 1280, height: 960 }
  assert.deepEqual(pixelCrop({ x: 0.201, y: 0.201, width: 0.301, height: 0.301 }, page), {
    x: 257,
    y: 193,
    width: 386,
    height: 289,
  })
  assert.deepEqual(pixelCrop({ x: 1279.8, y: 959.8, width: 1, height: 1 }, page, 1, 1), {
    x: 1279,
    y: 959,
    width: 1,
    height: 1,
  })
})
