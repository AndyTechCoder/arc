import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recentTabs, rememberRecent } from '../../src/shared/switcher'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('Control-Tab uses this window’s candidates even when stored recency is newer', () => {
  const data = createWorkspace()
  const position = { spaceId: data.spaces[0].id, zone: 'today' as const }
  const cold = openTab(data, 'https://cold.example/', position)
  const prior = openTab(data, 'https://prior.example/', { ...position, zone: 'pinned' })
  const current = openTab(data, 'https://current.example/', position)
  const child = openTab(data, 'https://child.example/', position, '', false)
  const copy = openTab(
    data,
    'https://copy.example/',
    { spaceId: data.spaces[1].id, zone: 'pinned' },
    '',
    false,
  )
  copy.sleeping = true
  const saved = [cold, copy, child, prior, current]
  saved.forEach((tab, i) => {
    tab.lastActive = 100 - i
  })
  const fresh = { recentOrder: [], pendingTabs: [] }
  assert.deepEqual(recentTabs(data, undefined, fresh), [])
  assert.deepEqual(recentTabs(data, current.id, fresh), [current.id])
  const session = {
    recentOrder: rememberRecent([current.id, 'closed', prior.id], [copy.id, child.id]),
    pendingTabs: [copy.id, child.id],
  }
  assert.deepEqual(recentTabs(data, current.id, session), [current.id, copy.id, child.id, prior.id])
  // A sleeping Pin that isn't a fresh duplicate stays out even if seen before.
  prior.sleeping = true
  assert.deepEqual(recentTabs(data, current.id, session), [current.id, copy.id, child.id])
  assert.deepEqual(recentTabs(data, current.id, fresh), [current.id])
})

test('a visit in a second window cannot move the first window’s next tab', () => {
  const data = createWorkspace()
  const position = { spaceId: data.spaces[0].id, zone: 'today' as const }
  const [a, b, c, child, copy] = ['a', 'b', 'c', 'child', 'copy'].map(
    (name) => openTab(data, 'https://' + name + '.example/', position).id,
  )
  const first = { recentOrder: [c, b, a], pendingTabs: [] as string[] }
  const second = { recentOrder: [b, c, a], pendingTabs: [] }
  const snapshot = first.recentOrder
  second.recentOrder = rememberRecent(second.recentOrder, [a])
  data.tabTimes = { [a]: 999, [b]: 1, [c]: 10 }
  assert.deepEqual(recentTabs(data, c, first), [c, b, a])
  assert.deepEqual(recentTabs(data, a, second), [a, b, c])
  first.pendingTabs = [copy, child]
  first.recentOrder = rememberRecent(first.recentOrder, [child])
  first.recentOrder = rememberRecent(first.recentOrder, [a])
  first.recentOrder = rememberRecent(first.recentOrder, [copy])
  assert.deepEqual(recentTabs(data, a, first), [a, copy, child, c, b])
  assert.deepEqual(recentTabs(data, a, second), [a, b, c])
  assert.deepEqual(snapshot, [c, b, a])
  assert.equal(
    rememberRecent(
      Array.from({ length: 200 }, (_, i) => 'id-' + i),
      [a, a],
    ).length,
    160,
  )
})
