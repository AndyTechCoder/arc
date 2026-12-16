import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pageProgress,
  settleTarget,
  settledProgress,
  recedingSidebar,
  libraryWidth,
  bandTravel,
} from '../../src/shared/paging'

test('the Library and Spaces keep a fixed page footprint, and only the edge travel stretches', () => {
  assert.equal(libraryWidth(2, false), 'min(calc(100vw - 56px), 417px)')
  assert.equal(libraryWidth(8, true), 'min(calc(100vw - 56px), 2320px)')
  assert.equal(pageProgress(208.5, 417), 0.5)
  assert.equal(pageProgress(114, 228), 0.5)
  assert.ok(Math.abs(bandTravel(150) - 20.5) < 0.3)
  assert.ok(pageProgress(567, 417) < 1.06)
  assert.equal(recedingSidebar(1).opacity, 0)
  assert.equal(recedingSidebar(0).opacity, 1)
  assert.equal(recedingSidebar(0.13).scale, 0.987)
  assert.equal(settleTarget(0.49, 0), 0)
  assert.equal(settleTarget(0.51, 0), 1)
  assert.equal(settleTarget(0.1, 1.1), 1)
  assert.equal(settleTarget(0.7, -1.2), 0)
  assert.equal(settleTarget(0.01, 2), 0)
})
test('settling is monotonic even when the user swipes rapidly then reverses direction', () => {
  for (const from of [-0.08, 0.18, 0.75, 1.08])
    for (const to of [0, 1])
      for (const speed of [-55, 0, 25]) {
        let prior = from
        for (let i = 0; i < 300; i += 5) {
          const next = settledProgress(from, to, speed, i)
          assert.ok(Math.abs(next - to) <= Math.abs(prior - to) + 1e-9)
          assert.ok((next - to) * (from - to) >= 0)
          prior = next
        }
        assert.equal(prior, to)
      }
  assert.ok(Math.abs(settledProgress(0, 1, 0, 220) - 1) < 0.01)
})
