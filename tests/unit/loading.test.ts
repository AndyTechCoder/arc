import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrame, finishFrame, finishTime, sweepAfter, sweepPeriod } from '../../src/shared/loading'

function close(actual: number, expected: number, tolerance = 0.001) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    actual + ' should be within ' + tolerance + ' of ' + expected,
  )
}

test('two smooth pulses change size and brightness together above the same center', () => {
  for (const start of [0, 1600]) {
    const low = loadFrame(start)
    close(low.track, 0)
    close(low.width, 42.4)
    close(low.inset, 0.4)
    const high = loadFrame(start + 800)
    close(high.track, 0.71)
    close(high.width, 48)
    close(high.inset, 0)
    close(loadFrame(start + 400).track, 0.355)
    close(loadFrame(start + 1200).track, 0.355)
    assert.ok(loadFrame(start + 1400).track > 0)
    assert.equal(loadFrame(start + 1599).sweep, undefined)
  }
  assert.equal(sweepAfter, 3200)
  close(loadFrame(sweepAfter).width, 42.4)
  close(loadFrame(sweepAfter).track, 0)
})

test('the sweep crosses a 128 pt track in thirds of a 1125 ms cycle, including during expansion', () => {
  const growing = loadFrame(sweepAfter + 220)
  close(growing.width, 92, 1.8)
  close(growing.track, 0.18, 0.01)
  close(growing.head * growing.width, (128 * 220) / 375)
  close(loadFrame(sweepAfter + 400).width, 116.5, 1.2)
  assert.equal(sweepPeriod, 1125)
  for (const cycles of [1, 2, 10, 120]) {
    const t = sweepAfter + cycles * 1125
    close(loadFrame(t).width, 128)
    close(loadFrame(t).track, 0.2)
    close(loadFrame(t).head, 0)
    close(loadFrame(t + 187.5).head, 0.5)
    close(loadFrame(t + 375).head, 1)
    close(loadFrame(t + 375).tail, 0)
    close(loadFrame(t + 562.5).tail, 0.5)
    close(loadFrame(t + 750).tail, 1)
    close(loadFrame(t + 1124).tail, 1)
  }
})

test('a short load fades from its actual pulse and a sweep continues while the track contracts', () => {
  const short = loadFrame(80)
  assert.deepEqual(finishFrame(short, 0), short)
  assert.ok(finishFrame(short, 100).track < short.track)
  close(finishFrame(loadFrame(800), 100).track, 0.34, 0.01)
  const last = loadFrame(sweepAfter + 11 * sweepPeriod - 40)
  const start = finishFrame(last, 0)
  close(start.width, 128)
  close(start.track, 0.71)
  const next = finishFrame(last, 140)
  close(next.width, 94, 1)
  close(next.head * next.width, (128 * 100) / 375)
  close(next.track, 0.21, 0.01)
  assert.ok(next.segment > 0 && next.segment < last.segment)
  close(finishFrame(last, finishTime).track, 0)
  close(finishFrame(last, finishTime).segment, 0)
})
