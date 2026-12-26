import assert from 'node:assert/strict'
import test from 'node:test'
import { CastAudioClock } from '../../src/shared/castAudio'

test('queued Opus packets keep their own capture times across dropped frames and device clock resets', () => {
  const clock = new CastAudioClock()
  assert.equal(clock.output(0), undefined)
  assert.equal(clock.input(960, 8_000_000, 1_000_000), 0)
  assert.equal(clock.input(960, 8_020_000, 1_021_000), 20_000)
  // 1.2 seconds with no samples. Resume with the old device timestamp base.
  assert.equal(clock.input(960, 9_240_000, 2_240_000), 40_000)
  // Another device starts its clock at zero after a separate interruption.
  assert.equal(clock.input(960, 0, 3_120_000), 60_000)
  assert.equal(clock.input(960, 20_000, 3_150_000), 80_000)
  assert.deepEqual(
    [0, 20, 40, 60, 80].map((t) => clock.output(t * 1000)),
    [1_000_000, 1_020_000, 2_240_000, 3_120_000, 3_140_000],
  )
})

test('a packet spanning a gap starts with its first sample and the next rejoins video', () => {
  const clock = new CastAudioClock()
  assert.equal(clock.input(480, 0, 200_000), 0)
  assert.equal(clock.input(480, 1_010_000, 1_210_000), 10_000)
  assert.equal(clock.input(960, 1_020_000, 1_220_000), 20_000)
  assert.equal(clock.output(0), 200_000)
  assert.equal(clock.output(20_000), 1_220_000)
  assert.equal(clock.output(0), undefined)
})

test('small capture jitter does not change the packet cadence or accumulate rounding drift', () => {
  const clock = new CastAudioClock()
  const start = 1_234_567
  for (let i = 0; i < 37500; i++) {
    const expected = Math.round((i * 128 * 1000) / 48)
    const jitter = i % 2 ? 600 : 0
    assert.equal(clock.input(128, expected + jitter, start + expected + jitter), expected)
    if (i % 15 === 0) assert.equal(clock.output(expected), start + expected)
  }
  assert.equal(clock.input(128, 100_000_000, start + 100_000_000), 100_000_000)
})

test('discard an old sample if a stalled encoder exceeds the mapping limit', () => {
  const clock = new CastAudioClock()
  for (let i = 0; i < 2048; i++) clock.input(960, i * 40_000, i * 40_000)
  assert.equal(clock.output(0), undefined)
  assert.equal(clock.output(2047 * 20_000), 2047 * 40_000)
})
