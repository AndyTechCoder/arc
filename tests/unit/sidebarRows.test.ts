import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, newFolder, pageFor, tabFor } from '../../src/shared/workspace'
import { sidebarIndex, sidebarSlice, type SidebarSlice } from '../../src/shared/sidebarRows'

test('windowed rows keep exact offsets, parents, headings and keyboard stops across every slice', () => {
  const data = createWorkspace()
  const pins: string[] = []
  const today: string[] = []
  const expected: string[] = []
  const add = (to: string[], group?: string) => {
    const tab = tabFor(pageFor('https://example.test/'))
    if (group) tab.todayGroup = { id: group, title: group }
    to.push(tab.id)
    data.items[tab.id] = tab
    expected.push(tab.id)
    return tab.id
  }
  for (let i = 0; i < 4; i++) {
    const parent = newFolder('Set ' + i)
    data.items[parent.id] = parent
    pins.push(parent.id)
    expected.push(parent.id)
    for (let j = 0; j < 20; j++) add(parent.children)
    const folder = newFolder('Travel')
    parent.children.push(folder.id)
    data.items[folder.id] = folder
    expected.push(folder.id)
    for (let j = 0; j < 32; j++) add(folder.children)
    add(parent.children)
    add(pins)
  }
  const divider = expected.length
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) expected.push('heading')
    add(today, 'Topic ' + Math.floor(i / 5))
  }
  const indexed = sidebarIndex(data, pins, today, { folders: {}, collapsed: {} })
  assert.equal(indexed.divider, divider)
  assert.deepEqual(
    indexed.lines.map((r) => (r.heading ? 'heading' : r.id)),
    expected,
  )
  const retained = [expected[27], expected[111], expected.at(-1)!]
  for (let position = -8; position <= expected.length; position++) {
    const { pinned, today } = sidebarSlice(indexed, position, position + 9, retained)
    let offset = 0
    const mounted = new Set<string>()
    function check(slices: SidebarSlice[], parent = -1) {
      for (const row of slices) {
        if ('from' in row) {
          assert.equal(row.from, offset)
          assert.ok(row.count > 0)
          const ids = expected.slice(offset, offset + row.count).filter((id) => id !== 'heading')
          assert.equal(row.first, ids[0])
          assert.equal(row.last, ids.at(-1))
          assert.equal(indexed.lines[offset].parent, parent)
          offset += row.count
          continue
        }
        const { line } = row
        assert.equal(line.parent, parent)
        assert.equal(expected[offset], line.heading ? 'heading' : line.id)
        assert.equal(indexed.lines[offset], line)
        mounted.add(line.id)
        check(row.nested, offset++)
        assert.equal(offset, line.end)
      }
    }
    check(pinned)
    assert.equal(offset, divider)
    check(today)
    assert.equal(offset, expected.length)
    for (const id of retained) assert.ok(mounted.has(id))
    for (const line of indexed.lines.slice(Math.max(0, position), position + 9))
      assert.ok(mounted.has(line.id))
    assert.ok(mounted.size < 26)
  }
})

test('folded ancestors keep just the current and peeked pins as selectable rows', () => {
  const data = createWorkspace()
  const root = newFolder('Itinerary')
  const child = newFolder('Regions')
  const tabs = Array.from({ length: 300 }, () => tabFor(pageFor('https://example.test/')))
  for (const item of [root, child, ...tabs]) data.items[item.id] = item
  root.children = [child.id]
  child.children = tabs.map((t) => t.id)
  const layout = { folders: { [root.id]: false }, peeked: { [root.id]: [tabs[17].id] }, collapsed: {} }
  const index = sidebarIndex(data, [root.id], [], layout, tabs[10].id)
  assert.deepEqual(
    index.lines.map((r) => r.id),
    [root.id, tabs[17].id, tabs[10].id],
  )
  assert.deepEqual(
    index.lines.map((r) => r.depth),
    [0, 1, 1],
  )
  const open = sidebarIndex(data, [root.id], [], { ...layout, folders: {} }, tabs[10].id)
  assert.equal(open.lines.length, 302)
  assert.equal(open.lines[301].depth, 2)
})
