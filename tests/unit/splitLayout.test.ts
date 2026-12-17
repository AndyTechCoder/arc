import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitLayout } from '../../src/shared/arcFormat'
import {
  expandedWeights,
  insertionWeights,
  layoutWeights,
  paneLengths,
  slideDivider,
} from '../../src/shared/splitLayout'
import {
  combine,
  createWorkspace,
  openTab,
  extractPage,
  validateWorkspace,
} from '../../src/shared/workspace'
import { paneDrop } from '../../src/shared/splitDrop'

test('expanded panes keep the same physical minimum across window sizes and axes', () => {
  assert.deepEqual(paneLengths([0.5, 0.5], 'horizontal', 1708), [849, 849])
  assert.deepEqual(paneLengths(expandedWeights(2, 1), 'horizontal', 1708), [220, 1478])
  assert.deepEqual(paneLengths(expandedWeights(2, 0), 'horizontal', 1180), [950, 220])
  assert.deepEqual(paneLengths(expandedWeights(3, 1), 'horizontal', 1708), [220, 1248, 220])
  assert.deepEqual(paneLengths(expandedWeights(3, 1), 'vertical', 1064), [210, 614, 220])
  assert.deepEqual(paneLengths(insertionWeights([1, 0], 2, 1), 'horizontal', 1708), [979, 220, 489])
  assert.deepEqual(paneLengths([1, 0, 0, 0], 'horizontal', 786), [189, 189, 189, 189])
})

test('a divider starts where it is drawn, leaves the other seam fixed and snaps to a half', () => {
  const result = slideDivider([0, 1, 0], 'horizontal', 1708, 1, 14, true)
  assert.deepEqual(paneLengths(result.weights, 'horizontal', 1708), [234, 1234, 220])
  assert.equal(result.weights[2], 0)
  const snapped = slideDivider([0, 1, 0], 'horizontal', 1708, 1, 517, true)
  assert.equal(snapped.snapped, true)
  assert.deepEqual(paneLengths(snapped.weights, 'horizontal', 1708), [734, 734, 220])
  assert.deepEqual(slideDivider([0, 1], 'horizontal', 1708, 1, -500, false).weights, [0, 1])
  assert.deepEqual(
    paneLengths([0.25, 0.25, 0.25, 0.25], 'horizontal', 1043, 2),
    [253.5, 253, 253.5, 253],
  )
  for (let i = 0; i < 1900; i += 7) {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const extents = paneLengths([0.31, 0.64, 0.05, 0], axis, i, 2)
      assert.ok(extents.every((w) => w >= 0 && w * 2 === Math.trunc(w * 2)))
      assert.equal(
        extents.reduce((a, b) => a + b, 0),
        Math.max(0, i - 30),
      )
      assert.ok(layoutWeights([0.31, 0.64, 0.05, 0], axis, i).every(Number.isFinite))
    }
  }
})

test('Arc zero factors are durable and still have a target for drop and separation', () => {
  const { weights, focused } = splitLayout(
    { itemWidthFactors: ['a', 0, 'b', 1, 'c', 0], focusItemID: 'b' },
    ['a', 'b', 'c'],
  )
  assert.deepEqual(weights, [0, 1, 0])
  assert.equal(focused, 1)
  assert.deepEqual(splitLayout({ itemWidthFactors: ['a', 0, 'b', 0] }, ['a', 'b']).weights, [0.5, 0.5])
  assert.deepEqual(
    splitLayout({ itemWidthFactors: ['a', 0, 'b', 0.5] }, ['a', 'b', 'c']).weights,
    [0, 0.5, 0.5],
  )
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const [a, b, c] = [1, 2, 3].map((i) =>
    openTab(data, 'https://example.org/' + i, { spaceId, zone: 'today' }),
  )
  for (const tab of [b, c]) assert.ok(combine(data, a.id, tab.id, 'horizontal', false, spaceId))
  a.weights = weights
  validateWorkspace(data)
  assert.deepEqual(paneDrop(a, 1, { width: 1708, height: 1000 }, 110, 50), {
    index: 0,
    axis: 'horizontal',
    kind: 'replace',
    surface: 'pane',
    count: 1,
    tabId: a.id,
  })
  assert.equal(paneDrop(a, 1, { width: 1708, height: 1000 }, 225, 100)?.index, 1)
  a.weights = [-1, 2, 0]
  assert.throws(() => validateWorkspace(data))
  a.weights = weights
  extractPage(a, b.activePage)
  assert.deepEqual(a.weights, [0.5, 0.5])
  validateWorkspace(data)
})
