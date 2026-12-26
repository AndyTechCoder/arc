import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitLayout } from '../../src/shared/arcFormat'
import {
  movePane,
  paneDragIndex,
  previewPaneOrder,
  expandedWeights,
  insertionWeights,
  layoutWeights,
  paneLengths,
  slideDivider,
  balanceDivider,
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

test('combining a Favorite and a pin transfers their live pages to Today and keeps both homes', () => {
  const data = createWorkspace()
  const [space, other] = data.spaces
  const first = openTab(data, 'https://personal.example/', { spaceId: space.id, zone: 'favorites' })
  other.activeId = first.id
  first.name = 'Favorite'
  first.pages[0].url = 'https://personal.example/edit'
  const second = openTab(data, 'https://work.example/', { spaceId: space.id, zone: 'pinned' })
  const live = [first.activePage, second.activePage]
  const pinned = [...space.pinned]
  assert.ok(combine(data, first.id, second.id, 'horizontal', false, space.id))
  assert.deepEqual(space.pinned, pinned)
  assert.deepEqual(data.profiles[0].favorites, [first.id])
  assert.deepEqual(space.today, [space.activeId])
  const tab = data.items[space.activeId!]
  assert.ok(tab.kind === 'tab')
  assert.deepEqual(
    tab.pages.map((p) => p.id),
    live,
  )
  assert.equal(tab.pages[0].url, 'https://personal.example/edit')
  assert.equal(tab.name, undefined)
  assert.ok(tab.pages.every((p) => !p.home))
  assert.ok(first.sleeping && second.sleeping)
  assert.equal(first.name, 'Favorite')
  assert.equal(first.pages[0].url, first.pages[0].home?.url)
  assert.equal(other.activeId, null)
  assert.equal(data.archive.length, 0)
  assert.ok(combine(data, tab.id, second.id, 'horizontal', false, space.id))
  assert.deepEqual(
    tab.pages.map((p) => p.url),
    ['https://personal.example/edit', 'https://work.example/', 'https://work.example/'],
  )
  assert.equal(new Set(tab.pages.map((p) => p.id)).size, 3)
  assert.equal(space.today.length, 1)
  assert.equal(second.pages.length, 1)
  validateWorkspace(data)
})

test('pane drag uses fixed divider positions, hysteresis and each page’s own weight', () => {
  const widths = [240, 300, 390]
  assert.equal(paneDragIndex(widths, 250, 0), 0)
  assert.equal(paneDragIndex(widths, 254, 0), 1)
  assert.equal(paneDragIndex(widths, 242, 1), 1)
  assert.equal(paneDragIndex(widths, 232, 1), 0)
  assert.equal(paneDragIndex(widths, 851, 0), 2)
  assert.deepEqual(previewPaneOrder(widths, 0, 2), [710, 0, 310])
  assert.deepEqual(previewPaneOrder(widths, 2, 0), [400, 650, 0])
  const data = createWorkspace()
  const space = data.spaces[0]
  const where = { spaceId: space.id, zone: 'today' as const }
  const tabs = ['left', 'middle', 'right'].map((id) => openTab(data, 'https://' + id + '.test', where))
  const [one, two, three] = tabs.map((tab) => tab.pages[0])
  const tab = tabs[0]
  for (const next of tabs.slice(1))
    assert.ok(combine(data, tab.id, next.id, 'horizontal', false, space.id))
  tab.weights = [0.6, 0.3, 0.1]
  assert.ok(movePane(tab, one.id, 2))
  assert.deepEqual(tab.pages, [two, three, one])
  assert.deepEqual(tab.weights, [0.3, 0.1, 0.6])
  assert.equal(tab.activePage, three.id)
  assert.equal(movePane(tab, two.id, 3), false)
  assert.equal(movePane(tab, one.id, 2), false)
  validateWorkspace(data)
})

test('balancing a seam shares only the visible pair and preserves the other expanded minima', () => {
  const sizes = (
    weights: number[],
    length: number,
    index: number,
    axis: 'horizontal' | 'vertical' = 'horizontal',
    scale = 1,
  ) => paneLengths(balanceDivider(weights, axis, length, index, scale), axis, length, scale)
  assert.deepEqual(sizes([0, 1, 0], 1708, 1), [734, 734, 220])
  assert.deepEqual(sizes([0, 1, 0], 1708, 2), [220, 734, 734])
  assert.deepEqual(sizes([0, 1, 0], 1064, 2, 'vertical'), [210, 417, 417])
  assert.deepEqual(sizes([0, 1, 0, 0], 1709, 2, 'horizontal', 2), [220, 619.5, 619.5, 220])
  const weights = [0.19, 0.25, 0.31, 0.25]
  for (const axis of ['horizontal', 'vertical'] as const) {
    for (const scale of [1, 2]) {
      for (let index = 1; index < 4; index++) {
        const before = paneLengths(weights, axis, 1541, scale)
        const after = sizes(weights, 1541, index, axis, scale)
        assert.ok(Math.abs(after[index] - after[index - 1]) <= 1 / scale)
        for (let i = 0; i < 4; i++) if (i < index - 1 || i > index) assert.equal(after[i], before[i])
      }
    }
  }
})
