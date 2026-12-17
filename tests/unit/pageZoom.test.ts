import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageZoom, zoomLabel } from '../../src/shared/pageZoom'

test('page magnification follows all desktop Chromium levels in both directions, including exact thirds', () => {
  const levels = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
  let level = levels[0]
  for (const target of levels.slice(1)) {
    level = pageZoom(level, 1)
    assert.equal(level, target)
    assert.equal(pageZoom(level, 0), 1)
  }
  assert.equal(pageZoom(level, 1), 5)
  for (const target of levels.slice(0, -1).reverse()) {
    level = pageZoom(level, -1)
    assert.equal(level, target)
  }
  assert.equal(pageZoom(level, -1), 0.25)
  assert.deepEqual(
    levels.map(zoomLabel),
    '25% 33% 50% 67% 75% 80% 90% 100% 110% 125% 150% 175% 200% 250% 300% 400% 500%'.split(' '),
  )
  assert.equal(pageZoom(1.10000023, 1), 1.25)
  assert.equal(pageZoom(0.9999992, 1), 1.1)
})
