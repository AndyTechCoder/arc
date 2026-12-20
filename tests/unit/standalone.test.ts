import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, newProfile, openTab, validateWorkspace } from '../../src/shared/workspace'
import {
  tearOffBounds,
  transferPlan,
  separateWorkspace,
  receiveTabs,
  finishTransfer,
} from '../../src/shared/standalone'

test('tearing off a tab centres the window, 20 pt clear of the display edges', () => {
  const work = { x: 0, y: 33, width: 1800, height: 1120 }
  const source = { x: 34, y: 48, width: 926, height: 500 }
  assert.deepEqual(tearOffBounds(source, { x: 1100, y: 700 }, work), {
    x: 637,
    y: 450,
    width: 926,
    height: 500,
  })
  assert.deepEqual(tearOffBounds({ ...source, width: 1000, height: 760 }, { x: 350, y: 300 }, work), {
    x: 20,
    y: 53,
    width: 1000,
    height: 760,
  })
})

test('a private window copies the opening profile’s choices but no grants or stored identity', () => {
  const root = createWorkspace()
  const second = newProfile('Studio')
  second.engine = 'Kagi'
  second.sites['https://local.test'] = { permissions: { notifications: 'allow' } }
  second.askDownload = true
  root.profiles.push(second)
  const inc = separateWorkspace(root, 'incognito', second.id)
  assert.notEqual(inc.profiles[0].id, second.id)
  assert.equal(inc.profiles[0].engine, 'Kagi')
  assert.equal(inc.profiles[0].askDownload, true)
  assert.deepEqual(inc.profiles[0].sites, {})
  assert.equal(inc.profiles[0].suggest, false)
  assert.equal(inc.profiles[0].dismissedFavorites, true)
  assert.equal(second.dismissedFavorites, undefined)
  assert.deepEqual(inc.items, {})
  assert.equal(separateWorkspace(root, 'blank').profiles[0].id, root.profiles[0].id)
  assert.equal(separateWorkspace(root, 'blank', second.id).profiles[0].id, second.id)
})

test('transfers use fresh IDs for copies of pins and preserve Today without an archive round trip', () => {
  const root = createWorkspace()
  const src = root.spaces[0]
  const tab = openTab(root, 'https://local.test/', { spaceId: src.id, zone: 'today' })
  const pin = src.pinned[0]
  const blank = separateWorkspace(root, 'blank')
  const plan = transferPlan(root, src.id, [tab.id, pin])
  assert.equal(plan.copies.length, 1)
  assert.ok(receiveTabs(blank, blank.spaces[0].id, plan, pin))
  assert.equal(blank.spaces[0].activeId, plan.tabs[1].id)
  finishTransfer(root, src.id, plan.remove)
  validateWorkspace(root)
  validateWorkspace(blank)
  assert.equal(root.items[tab.id], undefined)
  assert.equal(root.archive.length, 0)
  assert.ok(root.items[pin])
  assert.equal(blank.items[pin], undefined)
  assert.equal(blank.spaces[0].today[0], tab.id)
  assert.equal(blank.spaces[0].today.length, 2)
})
