import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoPause,
  monitorCPU,
  recordNotice,
  sampleBackground,
  sampleInterval,
  sustainedCPU,
} from '../../src/shared/backgroundCPU'
import { localPreferences } from '../../src/main/arcSwitch/preferences'
import { defaults } from '../../src/shared/workspace'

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

test('Switch reads only explicit local performance switches and skips alerts history and invalid booleans', () => {
  const read = (enabled: unknown) =>
    localPreferences({
      performance_tuning: {
        intervention_notification: { enabled, last_shown: 54000, accept_history: [true, true] },
        tab_freezing: { enabled },
        discard_ring_treatment: { enabled },
      },
    })
  for (const on of [true, false]) {
    assert.deepEqual(read(on), {
      performanceAlerts: on,
      freezeBackgroundTabs: on,
      inactiveTabAppearance: on,
    })
  }
  for (const other of [undefined, 0, 1, 'true', 'false', null, { enabled: true }])
    assert.deepEqual(read(other), {})
})

test('notification monitoring is independent of permission to pause automatically', () => {
  const settings = defaults()
  assert.equal(autoPause(settings), true)
  settings.freezeBackgroundTabs = false
  assert.equal(autoPause(settings), false)
  assert.equal(monitorCPU(settings), false)
  settings.performanceAlerts = true
  assert.equal(monitorCPU(settings), true)
  assert.equal(autoPause(settings), false)
  settings.memorySaver = { enabled: false, level: 2 }
  settings.freezeBackgroundTabs = true
  assert.equal(monitorCPU(settings), true)
  assert.equal(autoPause(settings), false)
  settings.performanceAlerts = false
  assert.equal(monitorCPU(settings), false)
})

test('performance alerts wait an hour between offers, stop at three per day and expire the week', () => {
  const hour = 3600000
  const offered = recordNotice([], 0)!
  assert.deepEqual(offered, [0])
  assert.equal(recordNotice(offered, hour - 1), undefined)
  const three = recordNotice(recordNotice(offered, hour)!, 2 * hour)!
  assert.deepEqual(three, [0, hour, 2 * hour])
  assert.equal(recordNotice(three, 24 * hour - 1), undefined)
  assert.equal(recordNotice(three, 24 * hour)?.length, 4)
  assert.deepEqual(recordNotice(three, 7 * 24 * hour), [hour, 2 * hour, 7 * 24 * hour])
  assert.deepEqual(recordNotice(three, 8 * 24 * hour), [8 * 24 * hour])
})
