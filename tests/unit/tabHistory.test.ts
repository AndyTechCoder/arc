import test from 'node:test'
import assert from 'node:assert/strict'
import { TabHistory } from '../../src/shared/tabHistory'
import { createWorkspace, moveItems, openTab } from '../../src/shared/workspace'

test('tab history follows real visits across Spaces, including a repeat visit, and truncates after a new visit', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const pin = openTab(data, 'https://one.example', { spaceId: a.id, zone: 'favorites' })
  const work = openTab(data, 'https://two.example', { spaceId: b.id, zone: 'today' })
  const next = openTab(data, 'https://three.example', { spaceId: b.id, zone: 'today' })
  const history = new TabHistory()
  const first = { id: pin.id, spaceId: a.id }
  const second = { id: work.id, spaceId: b.id }
  const third = { id: pin.id, spaceId: b.id }
  for (const visit of [first, second, second, first, third]) history.record(visit.id, visit.spaceId)
  assert.equal(history.step(data, 1), undefined)
  assert.deepEqual(history.step(data, -1), first)
  history.record(first.id, first.spaceId)
  assert.deepEqual(history.step(data, -1), second)
  assert.deepEqual(history.step(data, -1), first)
  assert.equal(history.step(data, -1), undefined)
  assert.deepEqual(history.step(data, 1), second)
  history.record(next.id, b.id)
  assert.equal(history.step(data, 1), undefined)
  assert.deepEqual(history.step(data, -1), second)
})

test('tab history skips closed pins and empty Spaces and follows a tab moved after a visit', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const tab = openTab(data, 'https://one.example', { spaceId: a.id, zone: 'today' })
  const pin = openTab(data, 'https://two.example', { spaceId: a.id, zone: 'pinned' })
  const history = new TabHistory()
  history.record(tab.id, a.id)
  history.record(pin.id, a.id)
  history.record(undefined, b.id)
  pin.sleeping = true
  moveItems(data, [tab.id], { spaceId: b.id, zone: 'today' })
  assert.deepEqual(history.step(data, -1), { id: tab.id, spaceId: b.id })
  assert.equal(history.step(data, 1), undefined)
})
