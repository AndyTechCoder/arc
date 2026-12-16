import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, openTab, combine, validateWorkspace } from '../../src/shared/workspace'
import { paneDrop, previewWeights, rowDrop, rowSplitDelay } from '../../src/shared/splitDrop'

const area = { width: 810, height: 610 }
function setup() {
  const data = createWorkspace()
  const spaceId = data.spaces[0].id
  const [a, b, c, d] = ['first', 'two', 'third', 'four'].map((name, i) =>
    openTab(data, 'https://' + name + '.example/', { spaceId, zone: i === 3 ? 'pinned' : 'today' }),
  )
  return { data, spaceId, a, b, c, d }
}
test('a lone pane uses the nearest edge, leaves the sidebar seam alone and holds the open region', () => {
  const { a } = setup()
  assert.ok(Math.abs(rowSplitDelay - 216.667) < 0.001)
  assert.equal(paneDrop(a, 1, area, 25, 280), undefined)
  const left = paneDrop(a, 1, area, 50, 280)!
  assert.equal(left.axis, 'horizontal')
  assert.equal(left.index, 0)
  assert.deepEqual(previewWeights(left, a), [0.5, 0.5])
  assert.equal(paneDrop(a, 1, area, 350, 18, left), left)
  const top = paneDrop(a, 1, area, 460, 18, left)!
  assert.equal(top.axis, 'vertical')
  assert.equal(top.index, 0)
  const bottom = paneDrop(a, 1, area, 460, 502, top)!
  assert.equal(bottom.axis, 'vertical')
  assert.equal(bottom.index, 1)
  assert.equal(paneDrop(a, 1, area, 817, 0), undefined)
})
test('a drop can insert at an interior divider and retains the current axis', () => {
  const { data, spaceId, a, b, c } = setup()
  assert.ok(combine(data, a.id, b.id, 'vertical', false, spaceId))
  assert.equal(rowDrop(a, 1, true)?.axis, 'vertical')
  assert.equal(rowDrop(a, 3, false), undefined)
  a.weights = [0.6, 0.4]
  for (const y of [340, 365, 388]) {
    const p = paneDrop(a, 1, area, 2, y)!
    assert.equal(p.axis, 'vertical')
    assert.equal(p.kind, 'insert')
    assert.equal(p.index, 1)
  }
  const drop = paneDrop(a, 1, area, 400, 360)!
  assert.ok(combine(data, a.id, c.id, drop.axis, false, spaceId, drop))
  assert.deepEqual(
    a.pages.map((p) => new URL(p.url).hostname),
    ['first.example', 'third.example', 'two.example'],
  )
  assert.equal(a.activePage, c.activePage)
  validateWorkspace(data)
})
test('a center exchange preserves both live page IDs and pinned homes, even with four panes', () => {
  const { data, spaceId, a, b, c, d } = setup()
  assert.ok(combine(data, a.id, b.id, 'horizontal', false, spaceId))
  assert.ok(combine(data, a.id, c.id, 'horizontal', false, spaceId))
  const extra = openTab(data, 'https://fifth.example/', { spaceId, zone: 'today' })
  assert.ok(combine(data, a.id, extra.id, 'horizontal', false, spaceId))
  const oldId = a.pages[1].id,
    nextId = d.pages[0].id
  assert.equal(paneDrop(a, 1, area, 6, 202), undefined)
  const pos = paneDrop(a, 1, area, 310, 8)!
  assert.equal(pos.kind, 'replace')
  assert.equal(pos.index, 1)
  assert.ok(combine(data, a.id, d.id, 'horizontal', false, spaceId, pos))
  assert.equal(d.activePage, oldId)
  assert.equal(d.pages[0].home?.url, d.pages[0].url)
  assert.equal(a.pages[1].id, nextId)
  assert.equal(a.pages[1].home, undefined)
  assert.equal(a.activePage, nextId)
  assert.equal(data.archive.length, 0)
  validateWorkspace(data)
})
