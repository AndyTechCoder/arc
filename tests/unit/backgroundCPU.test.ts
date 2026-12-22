import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleBackground, sampleInterval, sustainedCPU } from '../../src/shared/backgroundCPU'

const metric = (n: number) => ({ pid: 42, created: 10, at: n * sampleInterval, seconds: n * 10.5 })
test('three full background intervals at 70 percent of a core are required to pause a tab', () => {
  let sample = sampleBackground(undefined, metric(0))
  for (let i = 1; i <= 3; i++) {
    assert.equal(sustainedCPU(sample), false)
    sample = sampleBackground(sample, metric(i))
  }
  assert.ok(sustainedCPU(sample))
  assert.equal(sustainedCPU(sampleBackground(sample, { ...metric(4), seconds: 41.99 })), false)
})
test('short bursts, sleep, renderer replacement and counter resets break the run', () => {
  const hot = { ...metric(2), busy: 2 }
  const now = metric(3)
  for (const diff of [
    { at: hot.at + 100 },
    { at: hot.at + 120_000 },
    { at: hot.at },
    { at: hot.at - 1 },
    { pid: 23 },
    { created: 15 },
    { seconds: 0 },
    { seconds: hot.seconds + 0.5 },
  ])
    assert.equal(sampleBackground(hot, { ...now, ...diff })?.busy, 0)
  assert.equal(sampleBackground(hot, { ...now, seconds: now.seconds + 27 })?.busy, 3)
  for (const diff of [
    { pid: 0 },
    { pid: -1 },
    { created: 0 },
    { seconds: -1 },
    { at: NaN },
    { seconds: Infinity },
    { seconds: NaN },
  ])
    assert.equal(sampleBackground(hot, { ...now, ...diff }), undefined)
})
