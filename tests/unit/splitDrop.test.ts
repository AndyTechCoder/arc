import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createWorkspace,
  openTab,
  combine,
  makeFolder,
  moveItems,
  findPage,
  splitApart,
  separatePage,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  paneDrop,
  previewWeights,
  rowDrop,
  rowSplitDelay,
  splitDragSize,
} from '../../src/shared/splitDrop'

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

test('a Today tab on the left half of a pinned row moves into its slot inside a folder', () => {
  const { data, spaceId, a, b, c, d } = setup()
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Project', [b.id, d.id, c.id])!
  const folder = data.items[folderId]
  if (folder.kind !== 'folder') throw Error('Missing folder')
  const oldHome = d.pages[0].home!.url
  d.pages[0].url = 'https://other.example/'
  a.todayGroup = { id: 'writing', title: 'Writing' }
  const incoming = a.activePage
  const drop = rowDrop(d, 1, true)!
  assert.ok(combine(data, d.id, a.id, drop.axis, true, spaceId, drop))
  assert.deepEqual(folder.children, [b.id, d.id, c.id])
  assert.deepEqual(data.spaces[0].today, [])
  assert.equal(data.items[a.id], undefined)
  assert.equal(data.spaces[0].activeId, d.id)
  assert.equal(d.activePage, incoming)
  assert.deepEqual(
    d.pages.map((p) => p.home?.url),
    [a.pages[0].url, oldHome],
  )
  assert.equal(d.todayGroup, undefined)
  assert.deepEqual(data.archive, [])
  validateWorkspace(data)
})

test('a pin dropped on Today is unpinned and takes the target group, while a pane drop leaves the pin in place', () => {
  for (const row of [true, false]) {
    const { data, spaceId, b, d } = setup()
    const before = [...data.spaces[0].today]
    const pins = [...data.spaces[0].pinned]
    const incoming = d.activePage
    b.todayGroup = { id: 'theme', title: 'Theme' }
    const drop = row ? rowDrop(b, 1, false)! : paneDrop(b, 1, area, 803, 300)!
    assert.ok(combine(data, b.id, d.id, drop.axis, false, spaceId, drop))
    assert.deepEqual(data.spaces[0].today, before)
    assert.equal(b.todayGroup?.title, 'Theme')
    assert.equal(b.pages[1].id, incoming)
    assert.equal(b.activePage, incoming)
    assert.equal(b.pages[1].home, undefined)
    assert.deepEqual(data.spaces[0].pinned, row ? pins.filter((id) => id !== d.id) : pins)
    if (!row) {
      assert.equal(d.sleeping, true)
      assert.notEqual(d.activePage, incoming)
    }
    validateWorkspace(data)
  }
})

test('a row drop within Pinned moves the live panes together, and Option keeps the originals', () => {
  for (const copy of [false, true]) {
    const { data, spaceId, a, b, c, d } = setup()
    const drop = rowDrop(b, 1, false)!
    assert.ok(combine(data, b.id, a.id, drop.axis, false, spaceId, drop))
    assert.ok(moveItems(data, [b.id, c.id], { spaceId, zone: 'pinned', index: 0 }))
    const pins = [...data.spaces[0].pinned]
    const source = b.pages.map((p) => p.id)
    const placement = { ...rowDrop(d, 2, false)!, copy }
    assert.ok(combine(data, d.id, b.id, placement.axis, false, spaceId, placement))
    assert.deepEqual(data.spaces[0].pinned, copy ? pins : pins.filter((id) => id !== b.id))
    assert.deepEqual(data.spaces[0].today, [])
    assert.ok(d.pages.every((p) => !!p.home))
    assert.deepEqual(
      d.pages.slice(1).map((p) => p.url),
      b.pages.map((p) => p.url),
    )
    assert.equal(
      d.pages.slice(1).some((p) => source.includes(p.id)),
      !copy,
    )
    assert.equal(d.activePage, d.pages[2].id)
    assert.deepEqual(data.archive, [])
    validateWorkspace(data)
  }
})

test('a sidebar split preserves the destination name, icon and original document titles', () => {
  const { data, spaceId, a, b } = setup()
  a.name = 'Reading list'
  a.icon = '📚'
  a.pages[0].title = 'Opening chapter'
  b.pages[0].title = 'Index'
  const placement = rowDrop(a, 1, false)!
  assert.ok(combine(data, a.id, b.id, placement.axis, false, spaceId, placement))
  assert.equal(a.name, 'Reading list')
  assert.equal(a.icon, '📚')
  assert.deepEqual(
    a.pages.map((p) => p.title),
    ['Opening chapter', 'Index'],
  )
  assert.equal(data.spaces[0].activeId, a.id)
  assert.equal(data.items[b.id], undefined)
  validateWorkspace(data)
})

test('individual labels follow pages through a split exchange, separation and pane close', () => {
  const { data, spaceId, a, b, c } = setup()
  a.name = 'First'
  a.icon = '⭐'
  b.name = 'Second'
  b.icon = '🌿'
  c.name = 'Third'
  const first = a.activePage,
    second = b.activePage,
    third = c.activePage
  assert.ok(combine(data, a.id, b.id, 'horizontal', true, spaceId))
  assert.equal(a.pages[0].id, second)
  assert.equal(a.pages[0].pane?.name, 'Second')
  assert.ok(
    combine(data, a.id, c.id, 'horizontal', false, spaceId, {
      kind: 'replace',
      index: 0,
      surface: 'pane',
    }),
  )
  assert.equal(c.pages[0].id, second)
  assert.equal(c.name, 'Second')
  assert.equal(c.icon, '🌿')
  assert.equal(c.pages[0].pane, undefined)
  splitApart(data, a.id, spaceId)
  assert.equal(findPage(data, first)?.tab.name, 'First')
  assert.equal(findPage(data, first)?.tab.icon, '⭐')
  assert.equal(findPage(data, third)?.tab.name, 'Third')
  assert.equal(findPage(data, third)?.tab.icon, undefined)
  assert.ok(combine(data, a.id, c.id, 'horizontal', false, spaceId))
  separatePage(data, a.id, second, spaceId, true)
  assert.equal(data.archive[0].tab.name, 'Second')
  assert.equal(data.archive[0].tab.icon, '🌿')
  validateWorkspace(data)
})
test('the split drag card fits the proposed slot even while crossing a replacement target', () => {
  const size = splitDragSize
  assert.deepEqual(size({ width: 786, height: 620 }, 'horizontal', 2), { width: 155, height: 250 })
  assert.deepEqual(size({ width: 1400, height: 1078 }, 'horizontal', 3), { width: 107, height: 250 })
  assert.deepEqual(size({ width: 786, height: 620 }, 'vertical', 2), { width: 250, height: 97 })
  assert.deepEqual(
    size({ width: 1400, height: 1078 }, 'horizontal', 5),
    size({ width: 1400, height: 1078 }, 'horizontal', 4),
  )
  assert.deepEqual(size({ width: 800, height: 380 }, 'vertical', 4), { width: 250, height: 64 })
})
