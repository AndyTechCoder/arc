import { test } from 'node:test'
import assert from 'node:assert/strict'
import { coverCrop, portraitGeometry, portraitTint, sliderTint } from '../../src/shared/capture'

test('a portrait frames desktop pixels inside four 384 px margins and caps extreme surfaces', () => {
  assert.deepEqual(portraitGeometry(2520, 1323), {
    w: 4320,
    h: 2268,
    ratio: 1,
    margin: 384,
    totalWidth: 5088,
    totalHeight: 3036,
  })
  assert.equal(portraitGeometry(1387, 917).totalHeight, 3624)
  const tall = portraitGeometry(100, 5000)
  assert.ok(tall.totalHeight <= 16000 && tall.totalWidth * tall.totalHeight < 32_010_000)
})
test('desktop pictures fill the portrait, cropping from both sides of the longer axis', () => {
  assert.deepEqual(coverCrop(400, 400, 400, 200), { x: 0, y: 100, width: 400, height: 200 })
  assert.deepEqual(coverCrop(800, 400, 400, 400), { x: 200, y: 0, width: 400, height: 400 })
})
test('Portrait gradients keep both endpoints near the measured blue-site gradient and track the slider continuously', () => {
  const samples = portraitTint('#1f6feb')
  const arc = [
    [22, 223, 254],
    [29, 115, 254],
  ]
  samples.forEach((hex, i) => {
    for (let c = 0; c < 3; c++)
      assert.ok(Math.abs(parseInt(hex.slice(1 + c * 2, 3 + c * 2), 16) - arc[i][c]) <= 7)
  })
  const stops = ['#ff0000', '#0000ff', '#00ffff']
  assert.equal(sliderTint(stops, 0), '#ff0000')
  assert.equal(sliderTint(stops, 0.25), '#800080')
  assert.equal(sliderTint(stops, 0.99), '#00faff')
  assert.equal(sliderTint(stops, 1), '#00ffff')
})
