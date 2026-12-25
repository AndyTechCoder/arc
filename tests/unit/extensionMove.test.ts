import test from 'node:test'
import assert from 'node:assert/strict'
import { extensionMove } from '../../src/shared/extensionMove'
import { createWorkspace, moveItems, newFolder, openTab, pageFor } from '../../src/shared/workspace'
import type { ID, Position, Tab } from '../../src/shared/types'

function setup() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const add = (name: string, extra?: Partial<Position>) =>
    openTab(
      data,
      'https://map.test/' + name,
      { spaceId: space.id, zone: 'today', index: space.today.length, ...extra },
      name,
      false,
    )
  const move = (ordered: ID[], pages: ID[], index: number) => {
    const plan = extensionMove(data, ordered, pages, index, space.profileId, space.id)
    if (!plan) return
    return moveItems(data, plan.ids, plan.destination, false)
  }
  return { data, space, add, move }
}
const page = (t: Tab) => t.pages[0].id

test('extension moves use live positions, retain array order and never promote a Today tab', () => {
  const { space, add, move } = setup()
  const p = add('pin', { zone: 'pinned' })
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => add(name))
  const order = [p, a, b, c, d].map(page)
  assert.equal(move(order, [page(c), page(b)], 0), true)
  assert.deepEqual(
    space.today,
    [c, b, a, d].map((t) => t.id),
  )
  assert.equal(move([p, c, b, a, d].map(page), [page(c)], -1), true)
  assert.deepEqual(
    space.today,
    [b, a, d, c].map((t) => t.id),
  )
  assert.ok(space.pinned.includes(p.id))
  assert.equal(move(order, [page(p), page(c)], 1), undefined)
  assert.equal(move(order, ['missing'], 1), undefined)
  assert.equal(move(order, [page(c)], -2), undefined)
})

test('folders and split rows stay together, even when only one pane is addressed', () => {
  const { data, space, add, move } = setup()
  const folder = newFolder('Maps')
  data.items[folder.id] = folder
  space.pinned.push(folder.id)
  const pin = (name: string) =>
    add(name, { zone: 'pinned', folderId: folder.id, index: folder.children.length })
  const [a, b, c] = ['a', 'b', 'c'].map(pin)
  const right = pageFor('https://map.test/right')
  b.pages.push(right)
  b.weights = [0.35, 0.65]
  const after = add('after')
  assert.equal(move([page(a), page(b), right.id, page(c), page(after)], [right.id], 4), true)
  assert.deepEqual(folder.children, [a.id, c.id, b.id])
  assert.deepEqual(b.weights, [0.35, 0.65])
  assert.equal(move([page(a), page(c), page(b), right.id, page(after)], [page(a)], 2), true)
  assert.deepEqual(folder.children, [c.id, a.id, b.id])
  assert.equal(space.today[0], after.id)
})

test('a tab move cannot fragment a named group or move a row out of its group', () => {
  const { space, add, move } = setup()
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => add(name))
  b.todayGroup = c.todayGroup = { id: 'travel', title: 'Travel' }
  assert.equal(move([a, b, c, d].map(page), [page(c)], 0), true)
  assert.deepEqual(
    space.today,
    [a, c, b, d].map((t) => t.id),
  )
  assert.equal(c.todayGroup?.title, 'Travel')
  assert.equal(move([a, c, b, d].map(page), [page(d)], 2), true)
  assert.deepEqual(
    space.today,
    [a, d, c, b].map((t) => t.id),
  )
  assert.equal(d.todayGroup, undefined)
})

test('requesting the current live index does not silently reorder sleeping sidebar rows', () => {
  const { space, add, move } = setup()
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => add(name))
  b.sleeping = d.sleeping = true
  assert.equal(move([page(a), page(c)], [page(a)], 0), true)
  assert.equal(move([page(a), page(c)], [page(c)], -1), true)
  assert.deepEqual(
    space.today,
    [a, b, c, d].map((tab) => tab.id),
  )
})
