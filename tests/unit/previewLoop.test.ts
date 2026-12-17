import test from 'node:test'
import assert from 'node:assert/strict'
import {
  previewFrame,
  period,
  sidebarPosition,
  nextFrame,
  deskPosition,
  paletteStep,
} from '../../src/ui/setup/preview/timeline'

test('the setup gallery closes in eleven frames and opens in thirteen', () => {
  assert.equal(period, 548)
  assert.equal(previewFrame(2000), 60)
  assert.equal(previewFrame((548 / 30) * 1000 + 0.1), 0)
  assert.equal(sidebarPosition(46), 1)
  assert.equal(sidebarPosition(47), 88 / 153)
  assert.equal(sidebarPosition(57), 0)
  assert.equal(sidebarPosition(85), 0)
  assert.equal(sidebarPosition(86), 6 / 153)
  assert.equal(sidebarPosition(98), 1)
  assert.equal(deskPosition(219), 0)
  assert.equal(deskPosition(240), 1)
  assert.equal(deskPosition(280), 0)
  assert.deepEqual(
    [393, 396, 399, 402, 405, 408, 416, 428, 440, 455, 480].map(paletteStep),
    [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0],
  )
})

test('preview sleeps through holds and wakes before each movement, including across the cut', () => {
  let frames = 0
  for (let f = 0; f < period; f = nextFrame(f)) {
    const next = nextFrame(f)
    assert.ok(f < next && next <= period + 47)
    for (let k = f + 1; k < next; k++) {
      for (const sample of [sidebarPosition, deskPosition, paletteStep])
        assert.equal(sample(f), sample(k % period))
    }
    frames++
  }
  for (const f of [47, 86, 163, 229, 266, 338, 394, 512]) assert.equal(nextFrame(f - 1), f)
  assert.equal(nextFrame(536), period + 47)
  assert.ok(frames < 220)
})
