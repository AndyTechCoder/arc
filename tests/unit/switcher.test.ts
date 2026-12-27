import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recentTabs } from '../../src/shared/switcher'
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
  const mru = saved.map((t) => t.id)
  const fresh = { mru, previousTabs: [], pendingTabs: [] }
  assert.deepEqual(recentTabs(data, undefined, fresh), [])
  assert.deepEqual(recentTabs(data, current.id, fresh), [current.id])
  const session = {
    mru,
    pendingTabs: [copy.id, child.id],
    previousTabs: [{ id: current.id }, {}, { id: 'closed' }, { id: prior.id }],
  }
  assert.deepEqual(recentTabs(data, current.id, session), [current.id, copy.id, child.id, prior.id])
  // A sleeping Pin that isn't a fresh duplicate stays out even if seen before.
  prior.sleeping = true
  assert.deepEqual(recentTabs(data, current.id, session), [current.id, copy.id, child.id])
  assert.deepEqual(recentTabs(data, current.id, fresh), [current.id])
})
