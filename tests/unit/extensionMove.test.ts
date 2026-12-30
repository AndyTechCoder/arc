import test from 'node:test'
import { applyPatches, enablePatches, produceWithPatches } from 'immer'
import assert from 'node:assert/strict'
import { applyExtensionMove, departureOrder, extensionMove } from '../../src/shared/extensionMove'
import { createWorkspace, newFolder, openTab, pageFor } from '../../src/shared/workspace'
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
    return applyExtensionMove(data, plan.move)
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
  assert.equal(move([p, b, a, d, c].map(page), [page(p), page(c)], 1), true)
  assert.deepEqual(
    space.today,
    [c, b, a, d].map((tab) => tab.id),
  )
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

test('a tab can leave a named group, join its middle or stay attached at a boundary', () => {
  const { space, add, move } = setup()
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => add(name))
  const travel =
    (b.todayGroup =
    c.todayGroup =
    d.todayGroup =
      { id: 'travel', title: 'Travel', color: 'pink' as const })
  assert.equal(move([a, b, c, d, e].map(page), [page(e)], 2), true)
  assert.deepEqual(
    space.today,
    [a, b, e, c, d].map((t) => t.id),
  )
  assert.deepEqual(e.todayGroup, travel)
  assert.equal(move([a, b, e, c, d].map(page), [page(e)], 1), true)
  assert.deepEqual(
    space.today,
    [a, e, b, c, d].map((t) => t.id),
  )
  assert.deepEqual(e.todayGroup, travel)
  assert.equal(move([a, e, b, c, d].map(page), [page(e)], 0), true)
  assert.deepEqual(
    space.today,
    [e, a, b, c, d].map((t) => t.id),
  )
  assert.equal(e.todayGroup, undefined)
  assert.deepEqual(c.todayGroup, travel)
})

test('a single-member group travels with its tab, unless it joins another group', () => {
  const { space, add, move } = setup()
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => add(name))
  b.todayGroup = { id: 'only', title: 'Only' }
  d.todayGroup = e.todayGroup = { id: 'plans', title: 'Plans' }
  assert.equal(move([a, b, c, d, e].map(page), [page(b)], -1), true)
  assert.deepEqual(
    space.today,
    [a, c, d, e, b].map((t) => t.id),
  )
  assert.equal(b.todayGroup.id, 'only')
  assert.equal(move([a, c, d, e, b].map(page), [page(b)], 3), true)
  assert.deepEqual(
    space.today,
    [a, c, d, b, e].map((t) => t.id),
  )
  assert.deepEqual(b.todayGroup, d.todayGroup)
})

test('a stale row or group edit cancels the entire multi-section move', () => {
  const { data, space, add } = setup()
  const p = add('p', { zone: 'pinned' }),
    q = add('q', { zone: 'pinned', index: 1 })
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => add(name))
  b.todayGroup = c.todayGroup = { id: 'travel', title: 'Travel' }
  const order = [p, q, a, b, c, d].map(page)
  const plan = extensionMove(data, order, [q, d].map(page), 0, space.profileId, space.id)!
  const pins = [...space.pinned]
  const today = [...space.today]
  // A newly inserted pin makes the extension's gap stale.
  space.pinned.unshift('new')
  assert.equal(applyExtensionMove(data, plan.move), false)
  assert.deepEqual(space.today, today)
  assert.deepEqual(space.pinned, ['new', ...pins])
  space.pinned.shift()
  const join = extensionMove(data, order, [page(a)], 3, space.profileId, space.id)!
  b.todayGroup = c.todayGroup = { id: 'other', title: 'Other' }
  assert.equal(applyExtensionMove(data, join.move), false)
  assert.deepEqual(space.today, today)
  assert.equal(a.todayGroup, undefined)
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

test('moving an array exposes intermediate indices, including repeated IDs and pin boundaries', () => {
  const { data, space, add } = setup()
  const a = add('a', { zone: 'pinned' })
  const b = add('b', { zone: 'pinned', index: 1 })
  const [c, d, e, f] = ['c', 'd', 'e', 'f'].map((name) => add(name))
  const plan = extensionMove(
    data,
    [a, b, c, d, e, f].map(page),
    [b, a, d].map(page),
    2,
    space.profileId,
    space.id,
  )!
  assert.deepEqual(
    plan.results.map((x) => x.index),
    [1, 1, 2],
  )
  assert.deepEqual(plan.move.moved.steps, [
    { pageId: page(a), fromIndex: 0, toIndex: 1 },
    { pageId: page(d), fromIndex: 3, toIndex: 2 },
  ])
  assert.equal(applyExtensionMove(data, plan.move), true)
  assert.deepEqual(space.pinned.slice(0, 2), [b.id, a.id])
  assert.deepEqual(
    space.today,
    [d, c, e, f].map((t) => t.id),
  )
  const twice = extensionMove(
    data,
    [b, a, d, c, e, f].map(page),
    [page(d), page(d)],
    3,
    space.profileId,
    space.id,
  )!
  assert.deepEqual(
    twice.results.map((x) => x.index),
    [3, 4],
  )
  assert.equal(applyExtensionMove(data, twice.move), true)
  assert.deepEqual(
    space.today,
    [c, e, d, f].map((t) => t.id),
  )
})

test('invisible members do not pull an outside tab into the first live slot of a group', () => {
  const { space, add, move } = setup()
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => add(name))
  b.sleeping = true
  b.todayGroup = c.todayGroup = d.todayGroup = { id: 'travel', title: 'Travel' }
  assert.equal(move([a, c, d, e].map(page), [page(e)], 1), true)
  assert.deepEqual(
    space.today,
    [a, e, b, c, d].map((t) => t.id),
  )
  assert.equal(e.todayGroup, undefined)
  assert.deepEqual(b.todayGroup, c.todayGroup)
})

test('a split requested by both its live panes moves once and keeps its ratio and selection', () => {
  const { data, space, add } = setup()
  const [a, b, c] = ['a', 'b', 'c'].map((name) => add(name))
  const other = pageFor('https://map.test/another')
  b.pages.push(other)
  b.activePage = other.id
  b.weights = [0.2, 0.8]
  const plan = extensionMove(
    data,
    [page(a), page(b), other.id, page(c)],
    [other.id, page(b)],
    0,
    space.profileId,
    space.id,
  )!
  assert.deepEqual(
    plan.results.map((x) => x.index),
    [1, 0],
  )
  assert.deepEqual(
    plan.move.moved.steps.map((step) => [step.fromIndex, step.toIndex]),
    [
      [1, 0],
      [2, 1],
    ],
  )
  assert.equal(applyExtensionMove(data, plan.move), true)
  assert.deepEqual(space.today, [b.id, a.id, c.id])
  assert.deepEqual(b.weights, [0.2, 0.8])
  assert.equal(b.activePage, other.id)
})

test('a dense move in a long sidebar commits and undoes as one list patch', () => {
  const { data, space, add } = setup()
  const [first, second] = ['first', 'second'].map((name) => add(name))
  for (let i = 0; i < 512; i++) {
    const id = 'sleep' + i
    data.items[id] = {
      ...second,
      id,
      sleeping: true,
      pages: [{ ...second.pages[0], id: 'page' + i }],
      activePage: 'page' + i,
    }
    space.today.push(id)
  }
  const last = add('last')
  const plan = extensionMove(
    data,
    [first, second, last].map(page),
    [page(last)],
    0,
    space.profileId,
    space.id,
  )!
  enablePatches()
  const [next, patches, inverse] = produceWithPatches(data, (draft) => {
    assert.equal(applyExtensionMove(draft, plan.move), true)
  })
  assert.equal(patches.length, 1)
  assert.equal(inverse.length, 1)
  assert.deepEqual(next.spaces[0].today, [last.id, ...space.today.slice(0, -1)])
  assert.deepEqual(applyPatches(next, inverse).spaces[0].today, space.today)
})
test('a repeated ID can cross from one group into another in the same request', () => {
  const { data, space, add } = setup()
  const [a, b, c, d, e, f] = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => add(name))
  const old = (b.todayGroup = c.todayGroup = { id: 'travel', title: 'Travel' })
  const next = (d.todayGroup = e.todayGroup = { id: 'maps', title: 'Maps', color: 'green' as const })
  const plan = extensionMove(
    data,
    [a, b, c, d, e, f].map(page),
    [b, b, e, c].map(page),
    2,
    space.profileId,
    space.id,
  )!
  assert.deepEqual(plan.results, [
    { index: 2, group: old.id },
    { index: 3, group: next.id },
    { index: 4, group: next.id },
    { index: 5, group: old.id },
  ])
  assert.deepEqual(plan.move.moved.steps, [
    { pageId: page(b), fromIndex: 1, toIndex: 2 },
    { pageId: page(b), fromIndex: 2, toIndex: 3, group: next.id },
    { pageId: page(c), fromIndex: 1, toIndex: 5 },
  ])
  const order = [...space.today]
  d.todayGroup = e.todayGroup = { ...next, title: 'Maps renamed' }
  assert.equal(applyExtensionMove(data, plan.move), false)
  assert.deepEqual(space.today, order)
  assert.deepEqual(b.todayGroup, old)
  d.todayGroup = e.todayGroup = next
  assert.equal(applyExtensionMove(data, plan.move), true)
  assert.deepEqual(
    space.today,
    [a, d, b, e, f, c].map((tab) => tab.id),
  )
  assert.deepEqual(b.todayGroup, next)
  assert.deepEqual(c.todayGroup, old)
})
test('arrivals use the destination’s visible order, with local moves and repeated IDs interleaved', () => {
  const { data, space, add } = setup()
  const pin = add('pin', { zone: 'pinned' })
  const [z, g, h, i, a, d] = ['z', 'g', 'h', 'i', 'a', 'd'].map((name) => add(name))
  const plan = extensionMove(
    data,
    [pin, z, g, h, i].map(page),
    [a, a, d, a].map(page),
    2,
    space.profileId,
    space.id,
    new Set([a.id, d.id]),
  )!
  assert.deepEqual(
    plan.results.map((r) => r.index),
    [2, 3, 4, 5],
  )
  assert.deepEqual(plan.move.moved.steps, [
    { pageId: page(a), fromIndex: -1, toIndex: 2 },
    { pageId: page(a), fromIndex: 2, toIndex: 3 },
    { pageId: page(d), fromIndex: -1, toIndex: 4 },
    { pageId: page(a), fromIndex: 3, toIndex: 5 },
  ])
  assert.equal(applyExtensionMove(data, plan.move), true)
  assert.deepEqual(
    space.today,
    [z, g, d, h, a, i].map((t) => t.id),
  )
})

test('cross-window transfers reject the inside of a live group and leave a sleeping edge outside', () => {
  const { data, space, add } = setup()
  const [z, g, h, i, a] = ['z', 'g', 'h', 'i', 'a'].map((name) => add(name))
  g.todayGroup = h.todayGroup = i.todayGroup = { id: 'maps', title: 'Maps' }
  const plan = (order: Tab[]) =>
    extensionMove(data, order.map(page), [page(a)], 2, space.profileId, space.id, new Set([a.id]))
  assert.equal(plan([z, g, h, i]), undefined)
  h.sleeping = i.sleeping = true
  const allowed = plan([z, g])!
  assert.deepEqual(
    allowed.results.map((r) => r.index),
    [2],
  )
  assert.equal(applyExtensionMove(data, allowed.move), true)
  assert.deepEqual(
    space.today,
    [z, g, h, i, a].map((t) => t.id),
  )
  assert.equal(a.todayGroup, undefined)
})

test('an empty Today section accepts a whole split past its pins, once, even when both panes are named', () => {
  const { data, space, add } = setup()
  const p = add('p', { zone: 'pinned' })
  const a = add('a')
  const b = pageFor('https://map.test/b')
  a.pages.push(b)
  a.activePage = b.id
  a.weights = [0.6, 0.4]
  const plan = extensionMove(
    data,
    [page(p)],
    [b.id, page(a)],
    0,
    space.profileId,
    space.id,
    new Set([a.id]),
  )!
  assert.deepEqual(
    plan.results.map((r) => r.index),
    [2, 1],
  )
  assert.deepEqual(plan.move.moved.steps, [
    { pageId: page(a), fromIndex: -1, toIndex: 1 },
    { pageId: b.id, fromIndex: -1, toIndex: 2 },
  ])
  assert.equal(applyExtensionMove(data, plan.move), true)
  assert.deepEqual(space.today, [a.id])
  assert.deepEqual(a.weights, [0.6, 0.4])
})
test('multiple detaches announce the sender’s selection before each attach without leaving the Space', () => {
  const visible = (pageId: ID, groupId = -1, spaceId = 'current') => ({
    pageId,
    groupId,
    position: { spaceId },
    pinned: false,
  })
  const slots = [visible('a', 1), visible('b', 1), visible('c'), visible('d', -1, 'other')]
  const detach = departureOrder(slots, 'current', 'b')
  // An attach can reassign a slot before its departure is reported.
  slots[1].position.spaceId = 'other'
  slots[1].groupId = -1
  assert.deepEqual(detach('b'), { oldPosition: 1, grouped: true, activate: 'a' })
  assert.equal(detach('b'), undefined)
  assert.deepEqual(detach('a'), { oldPosition: 0, grouped: true, activate: 'c' })
  assert.deepEqual(detach('c'), { oldPosition: 0, grouped: false, activate: undefined })
})

test('an arrival cannot borrow a tab from another Space or replace a tab already live in this one', () => {
  const { data, space, add } = setup()
  const a = add('a')
  const b = add('b')
  assert.equal(
    extensionMove(data, [a, b].map(page), [page(b)], 0, space.profileId, space.id, new Set([b.id])),
    undefined,
  )
  assert.equal(
    extensionMove(data, [page(a)], [page(b)], 0, space.profileId, 'another', new Set([b.id])),
    undefined,
  )
  assert.equal(
    extensionMove(data, [page(a)], [page(a)], 0, space.profileId, space.id, new Set([b.id])),
    undefined,
  )
})
