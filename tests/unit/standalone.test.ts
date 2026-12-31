import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, newProfile, openTab, validateWorkspace } from '../../src/shared/workspace'
import {
  dropGap,
  acceptsDrop,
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
  second.downloadPDFs = true
  second.caretBrowsing = true
  second.focusHighlight = true
  second.skipCaretPrompt = true
  second.defaultEncoding = 'shift_jis'
  second.disableWebGL = true
  second.hyperlinkAuditing = false
  second.referrers = false
  second.rtcPolicy = 'disable_non_proxied_udp'
  second.doNotTrack = true
  root.profiles.push(second)
  const inc = separateWorkspace(root, 'incognito', second.id)
  assert.notEqual(inc.profiles[0].id, second.id)
  assert.equal(inc.profiles[0].engine, 'Kagi')
  assert.equal(inc.profiles[0].askDownload, true)
  assert.equal(inc.profiles[0].downloadPDFs, true)
  assert.equal(inc.profiles[0].caretBrowsing, true)
  assert.equal(inc.profiles[0].defaultEncoding, 'shift_jis')
  assert.equal(inc.profiles[0].disableWebGL, true)
  assert.equal(inc.profiles[0].focusHighlight, true)
  assert.equal(inc.profiles[0].skipCaretPrompt, true)
  inc.profiles[0].caretBrowsing = false
  assert.equal(second.caretBrowsing, true)
  assert.equal(inc.profiles[0].hyperlinkAuditing, false)
  assert.equal(inc.profiles[0].referrers, false)
  assert.equal(inc.profiles[0].rtcPolicy, 'disable_non_proxied_udp')
  assert.equal(inc.profiles[0].doNotTrack, true)
  assert.deepEqual(inc.profiles[0].sites, {})
  assert.equal(inc.profiles[0].suggest, false)
  assert.equal(inc.profiles[0].dismissedFavorites, true)
  assert.equal(second.dismissedFavorites, undefined)
  assert.deepEqual(inc.items, {})
  assert.equal(separateWorkspace(root, 'blank').profiles[0].id, root.profiles[0].id)
  assert.equal(separateWorkspace(root, 'blank', second.id).profiles[0].id, second.id)
  assert.equal(separateWorkspace(root, 'blank', 'deleted').profiles[0].id, root.profiles[0].id)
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

test('a change inside a proposed gap cancels the entire transfer, unrelated visits do not', () => {
  const root = createWorkspace()
  const space = root.spaces[0]
  const blank = separateWorkspace(root, 'blank')
  const pos = { zone: 'today' as const, spaceId: space.id }
  const a = openTab(root, 'https://one.test', pos)
  const b = openTab(root, 'https://two.test', pos)
  const gap = dropGap(root, { ...pos, index: 1 })!
  assert.equal(gap.previous, b.id)
  assert.equal(gap.next, a.id)
  const other = blank.spaces[0]
  openTab(blank, 'https://three.test', { zone: 'today', spaceId: other.id })
  openTab(blank, 'https://four.test', { zone: 'today', spaceId: other.id })
  const plan = transferPlan(blank, other.id, other.today)
  b.lastActive++
  assert.equal(acceptsDrop(root, gap, other.today), true)
  openTab(root, 'https://five.test', { ...pos, index: 1 })
  const before = structuredClone(root)
  assert.equal(receiveTabs(root, space.id, plan, undefined, gap), false)
  assert.deepEqual(root, before)
  const replacement = dropGap(root, { ...pos, index: 1 })!
  assert.equal(receiveTabs(root, space.id, plan, other.today[1], replacement), true)
  assert.deepEqual(space.today, [b.id, ...other.today, ...before.spaces[0].today.slice(1)])
  assert.equal(space.activeId, other.today[1])
  validateWorkspace(root)
})

test('cross-window transfers never overflow Favorites or follow a destination into another Profile', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const blank = separateWorkspace(data, 'blank')
  const source = blank.spaces[0]
  for (let i = 0; i < 2; i++)
    openTab(blank, 'https://guest.test/' + i, { zone: 'today', spaceId: source.id })
  const plan = transferPlan(blank, source.id, source.today)
  for (let i = 0; i < 11; i++)
    openTab(data, 'https://fav.test/' + i, { zone: 'favorites', spaceId: space.id })
  const gap = dropGap(data, { zone: 'favorites', spaceId: space.id })!
  const before = structuredClone(data)
  assert.equal(receiveTabs(data, space.id, plan, undefined, gap), false)
  assert.deepEqual(data, before)
  const work = dropGap(data, { zone: 'pinned', spaceId: space.id })!
  const profile = newProfile('Other')
  data.profiles.push(profile)
  space.profileId = profile.id
  assert.equal(receiveTabs(data, space.id, plan, undefined, work), false)
  assert.equal(dropGap(data, { zone: 'today', spaceId: space.id, index: -1 }), undefined)
})
