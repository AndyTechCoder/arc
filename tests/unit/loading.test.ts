import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrame, finishFrame } from '../../src/shared/loading'
test('load pulse, pause, track expansion and sweep use elapsed time', () => {
  assert.equal(loadFrame(0).track, 0)
  assert.equal(loadFrame(700).track, 0.75)
  assert.equal(loadFrame(1350).track, 0)
  assert.equal(loadFrame(1550).track, 0)
  assert.equal(loadFrame(2300).track, 0.75)
  assert.equal(loadFrame(2999).width, 48)
  assert.equal(loadFrame(3000).width, 48)
  assert.equal(loadFrame(3350).width, 130)
  assert.equal(loadFrame(3185).head, 0.5)
  assert.equal(loadFrame(3555).tail, 0.5)
  assert.equal(loadFrame(3740).tail, 1)
  assert.equal(loadFrame(4120).head, 0)
  assert.equal(loadFrame(4305).head, 0.5)
  const full = loadFrame(6000)
  assert.equal(finishFrame(full, 0).width, 130)
  assert.equal(finishFrame(full, 0).track, 0.76)
  assert.equal(finishFrame(full, 150).opacity, 0.5)
  assert.equal(finishFrame(full, 300).width, 75)
  assert.equal(finishFrame(full, 300).opacity, 0)
})
