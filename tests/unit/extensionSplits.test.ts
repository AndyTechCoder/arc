import test from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import { planSplit, applySplit } from '../../src/shared/extensionSplits'
import {
  activateTab,
  createWorkspace,
  makeFolder,
  moveItems,
  newSpace,
  openTab,
  pageFor,
  tabById,
  validateWorkspace,
} from '../../src/shared/workspace'
import { recordVisit, lastActive } from '../../src/shared/tabTimes'

function fixture() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const profile = space.profileId
  const destination = { spaceId: space.id, zone: 'today' as const }
  const [a, b, c] = ['left', 'right', 'outside'].map((name, index) =>
    openTab(data, 'https://test.example/' + name, { ...destination, index }, name),
  )
  const pages = [a, b, c].map((t, index) => ({ pageId: t.activePage, guestId: 3 + index }))
  const pair = pages.slice(0, 2)
  const plan = () => planSplit(data, profile, 'join', pair)
  return { data, space, profile, destination, a, b, c, pages, pair, plan }
}

test('split and separate background grouped tabs preserve the window selection, arrival time and group order', () => {
  const { data, space, profile, a, b, c, pair, plan } = fixture()
  a.todayGroup = b.todayGroup = { id: 'reading', title: 'Reading' }
  a.name = 'My reading list'
  b.name = 'New leaves'
  b.icon = '🌿'
  b.receivedAt = 9999
  recordVisit(data, a.id, 300)
  recordVisit(data, b.id, 600)
  const edit = plan()!
  const split = produce(data, (draft) => {
    assert.equal(applySplit(draft, edit, c.id)?.selection, c.id)
  })
  validateWorkspace(split)
  const left = tabById(split, a.id)!
  assert.deepEqual(
    left.pages.map((p) => p.id),
    pair.map((p) => p.pageId),
  )
  assert.equal(lastActive(split, left), 600)
  assert.equal(left.receivedAt, 9999)
  assert.equal(left.name, 'My reading list')
  assert.deepEqual(left.pages[1].pane, { name: 'New leaves', icon: '🌿' })
  assert.equal(split.spaces[0].activeId, c.id)
  assert.deepEqual(split.spaces[0].today, [a.id, c.id])
  assert.equal(split.tabTimes?.[b.id], undefined)
  const back = planSplit(split, profile, 'separate', pair)!
  const separated = produce(split, (draft) => {
    assert.equal(applySplit(draft, back, c.id)?.selection, c.id)
  })
  validateWorkspace(separated)
  const { today, activeId, id } = separated.spaces[0]
  assert.equal(id, space.id)
  assert.equal(activeId, c.id)
  assert.equal(today.length, 3)
  assert.equal(tabById(separated, today[1])!.activePage, b.activePage)
  assert.equal(tabById(separated, today[1])!.receivedAt, 9999)
  assert.equal(tabById(separated, today[1])!.name, 'New leaves')
  assert.equal(tabById(separated, today[1])!.icon, '🌿')
  assert.equal(tabById(separated, today[0])!.name, 'My reading list')
  assert.deepEqual(tabById(separated, today[1])!.todayGroup, a.todayGroup)
})

test('two pinned pages keep distinct homes and the selected document in their folder', () => {
  const { data, space, destination, profile, a, b, pair, plan } = fixture()
  const folderId = makeFolder(data, { ...destination, zone: 'pinned' }, 'Pins', [a.id, b.id])!
  const home = b.pages[0].url
  b.pages[0].url += '?article=2'
  b.pages[0].muted = true
  activateTab(data, b.id, space.id)
  assert.equal(applySplit(data, plan()!, b.id)?.selection, a.id)
  assert.equal(a.activePage, b.activePage)
  assert.equal(a.pages[1].home?.url, home)
  validateWorkspace(data)
  const back = planSplit(data, profile, 'separate', pair)!
  const selected = applySplit(data, back, a.id)!.selection!
  const folder = data.items[folderId]
  assert.deepEqual(folder.kind === 'folder' && folder.children, [a.id, selected])
  assert.equal(space.activeId, selected)
  assert.deepEqual(tabById(data, selected)!.pages[0], b.pages[0])
  validateWorkspace(data)
})

test('split requests stop at a sleeping row, group, folder, Profile, changed label or Space', () => {
  const { data, space, destination, profile, a, b, c, pages, pair, plan } = fixture()
  const edit = plan()!
  assert.equal(planSplit(data, 'other', 'join', pair), undefined)
  assert.equal(planSplit(data, profile, 'join', [pages[0], pages[2]]), undefined)
  b.sleeping = true
  assert.equal(plan(), undefined)
  assert.equal(planSplit(data, profile, 'join', [pages[0], pages[2]]), undefined)
  delete b.sleeping
  b.todayGroup = { id: 'a', title: 'A' }
  assert.equal(plan(), undefined)
  delete b.todayGroup
  b.icon = '🌿'
  assert.equal(applySplit(data, edit, a.id), undefined)
  assert.ok(plan())
  delete b.icon
  b.name = 'Personal'
  const snapshot = structuredClone(data)
  assert.equal(applySplit(data, edit, a.id), undefined)
  assert.deepEqual(data, snapshot)
  delete b.name
  moveItems(data, [a.id, b.id], { ...destination, zone: 'pinned' })
  assert.equal(applySplit(data, edit, c.id), undefined)
  makeFolder(data, { ...destination, zone: 'pinned' }, 'Separate', [b.id])
  assert.equal(plan(), undefined)
  moveItems(data, [a.id, b.id], { ...destination, zone: 'favorites' })
  assert.equal(plan(), undefined)
  const other = newSpace('Work', profile)
  data.spaces.push(other)
  moveItems(data, [a.id], { ...destination, spaceId: space.id })
  moveItems(data, [b.id], { ...destination, spaceId: other.id })
  assert.equal(plan(), undefined)
  validateWorkspace(data)
})

test('new split panes can precede a pinned document without changing its home or taking focus', () => {
  const { data, profile, destination, a, b, c, pages } = fixture()
  moveItems(data, [a.id], { ...destination, zone: 'pinned' })
  a.name = 'Pinned'
  a.icon = '🔖'
  const edit = planSplit(data, profile, 'before', [pages[0]])!
  const incoming = pageFor('https://new.example/')
  assert.equal(applySplit(data, edit, c.id, incoming)!.selection, c.id)
  assert.deepEqual(
    a.pages.map((p) => p.id),
    [incoming.id, pages[0].pageId],
  )
  assert.equal(a.activePage, pages[0].pageId)
  assert.equal(a.pages[0].home?.url, incoming.url)
  assert.equal(a.name, undefined)
  assert.equal(a.icon, undefined)
  assert.deepEqual(a.pages[1].pane, { name: 'Pinned', icon: '🔖' })
  assert.equal(planSplit(data, profile, 'separate', [pages[0], pages[1]]), undefined)
  assert.equal(planSplit(data, profile, 'separate', [pages[0]]), undefined)
  assert.equal(b.pages.length, 1)
  validateWorkspace(data)
})
