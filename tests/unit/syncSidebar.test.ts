import test from 'node:test'
import assert from 'node:assert/strict'
import {
  combine,
  createWorkspace,
  newFolder,
  hiddenSpaceHeader,
  renameSpace,
  newProfile,
  openTab,
  tabById,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  edited,
  footprint,
  live,
  merge,
  readReplica,
  readBaseline,
  totals,
  type Sidebar,
} from '../../src/main/sync/records'
import { changes, joinBase, materialize, project } from '../../src/main/sync/sidebar'
const a = 'a'.repeat(32),
  b = 'b'.repeat(32)
function sample() {
  const data = createWorkspace()
  data.onboarded = true
  const spaceId = data.spaces[0].id
  const folder = newFolder('Reading')
  data.items[folder.id] = folder
  data.spaces[0].pinned.push(folder.id)
  const pin = openTab(
    data,
    'https://book.example/start',
    { spaceId, zone: 'pinned', folderId: folder.id },
    'Home',
    false,
  )
  const first = openTab(data, 'https://today.example/', { spaceId, zone: 'today' }, 'Today', false)
  return { data, folder, pin, first, spaceId }
}
test('the shared sidebar has a strict allowlist, preserves the saved pin and leaves this device’s links intact', () => {
  const { data, folder, pin, first, spaceId } = sample()
  pin.pages[0].url = 'https://book.example/private'
  pin.pages[0].title = 'Unfinished post'
  pin.pages[0].favicon = 'data:image/png;base64,sensitive'
  data.profiles[0].name = 'Work secrets'
  data.profiles[0].sites['private.test'] = { permissions: { audio: 'allow' } }
  openTab(data, 'https://favorite.example/', { spaceId, zone: 'favorites' }, 'My bank', false)
  const local = project(data)
  assert.deepEqual(totals(local), { spaces: 2, folders: 1, tabs: 2 })
  assert.ok(JSON.stringify(local).includes('book.example/start'))
  assert.doesNotMatch(
    JSON.stringify(local),
    /private|sensitive|Unfinished|Work secrets|favorite|My bank|permissions|arc:\/\//,
  )
  assert.equal(materialize(data, local), data)
  const space = local[spaceId].body
  if (space.kind === 'space') space.name = 'Shared changes'
  const joined = materialize(data, local)
  assert.deepEqual(project(joined), local)
  assert.equal(tabById(joined, pin.id)!.pages[0].url, 'https://book.example/private')
  assert.equal(tabById(joined, first.id)!.pages[0].id, first.pages[0].id)
  assert.equal(joined.profiles, data.profiles)
  assert.deepEqual(joined.spaces[0].pinned, data.spaces[0].pinned)
  assert.deepEqual(joined.items[folder.id], data.items[folder.id])
})
test('a folder can move while another device renames it, and both added tabs survive replays in either order', () => {
  const { data, folder, spaceId } = sample()
  const local = project(data)
  const initial = edited({}, {}, local, a)
  const other = structuredClone(data)
  folder.name = 'Reading list'
  const one = openTab(data, 'https://a.example/', { spaceId, zone: 'today', index: 0 })
  const two = openTab(other, 'https://b.example/', { spaceId, zone: 'today', index: 0 })
  other.spaces[0].pinned = other.spaces[0].pinned.filter((id) => id !== folder.id)
  other.spaces[1].pinned.push(folder.id)
  const base = footprint(local)
  const left = edited(initial, base, project(data), a),
    right = edited(initial, base, project(other), b)
  const result = merge(left, right)
  assert.deepEqual(merge(right, left), result)
  assert.deepEqual(merge(result, initial), result)
  assert.deepEqual(merge(result, result), result)
  const next = materialize(data, live(result))
  assert.ok(next.spaces[1].pinned.includes(folder.id))
  const read = next.items[folder.id]
  assert.ok(read.kind === 'folder' && read.name === 'Reading list')
  assert.ok(next.spaces[0].today.includes(one.id) && next.spaces[0].today.includes(two.id))
  assert.deepEqual(readBaseline(JSON.parse(JSON.stringify(base))), base)
  assert.deepEqual(readReplica(JSON.parse(JSON.stringify(result))), result)
})
test('deletions survive an offline device without retaining a deleted URL, and a deliberate restore works', () => {
  const { data, first } = sample()
  const before = project(data)
  const initial = edited({}, {}, before, a)
  const next = structuredClone(before)
  delete next[first.id]
  const removed = edited(initial, footprint(before), next, b)
  assert.equal(removed[first.id].body.value, null)
  assert.doesNotMatch(JSON.stringify(removed), /today\.example/)
  const offline = edited(initial, footprint(before), before, a)
  const together = merge(offline, removed)
  assert.equal(live(together)[first.id], undefined)
  const revised = materialize(data, live(together))
  assert.deepEqual(changes(data, revised).removed, [first.pages[0].id])
  const restore = edited(together, footprint(project(revised)), before, b)
  assert.deepEqual(live(merge(restore, together)), before)
})
test('a double move and the deletion of a parent never orphan its surviving children', () => {
  const { data, folder, pin } = sample()
  const second = newFolder('Also reading')
  data.items[second.id] = second
  data.spaces[0].pinned.push(second.id)
  const rows = project(data)
  for (const [id, parent] of [
    [folder.id, second.id],
    [second.id, folder.id],
  ]) {
    rows[id].order = { parent, zone: 'children', index: 0 }
  }
  const resolved = materialize(data, rows)
  assert.ok(resolved.spaces[0].pinned.includes(folder.id))
  assert.ok(resolved.spaces[0].pinned.includes(second.id))
  delete rows[folder.id]
  const dropped = materialize(data, rows)
  assert.ok(dropped.spaces[0].pinned.includes(pin.id))
  assert.equal(validateWorkspace(dropped), dropped)
})
test('a fresh installation joins matching starter Spaces without duplicating them or copying the sender’s profiles', () => {
  const { data, pin } = sample()
  data.profiles.push(newProfile('Specific to this Mac'))
  data.spaces[0].profileId = data.profiles[1].id
  const other = createWorkspace()
  const rows = project(data)
  const next = materialize(joinBase(other, rows), rows)
  assert.deepEqual(
    next.spaces.map((s) => s.id),
    data.spaces.map((s) => s.id),
  )
  assert.equal(next.spaces[0].profileId, other.profiles[0].id)
  assert.equal(next.profiles.length, 1)
  assert.equal(next.spaces[0].activeId, other.spaces[0].activeId)
  assert.ok(tabById(next, pin.id))
  assert.deepEqual(project(next), rows)
})
test('split proportions and independent local pane focus survive a sync, but changed addresses have fresh page identities', () => {
  const { data, spaceId, first } = sample()
  const two = openTab(data, 'https://news.example/', { spaceId, zone: 'today' })
  assert.ok(combine(data, first.id, two.id, 'vertical', false, spaceId))
  first.weights = [0.4, 0.6]
  first.activePage = first.pages[1].id
  first.pages[1].pane = { name: 'Evening edition', icon: '🗞️' }
  const replica = edited({}, {}, project(data), a)
  const local = live(readReplica(JSON.parse(JSON.stringify(replica))))
  delete first.pages[1].pane
  const item = local[first.id].body
  assert.ok(item.kind === 'tab')
  item.links[0] = { url: 'https://replaced.example/', title: 'Replacement' }
  const next = materialize(data, local)
  const t = tabById(next, first.id)!
  assert.deepEqual(t.weights, [0.4, 0.6])
  assert.equal(t.axis, 'vertical')
  assert.equal(t.activePage, first.activePage)
  assert.deepEqual(t.pages[1].pane, { name: 'Evening edition', icon: '🗞️' })
  assert.notEqual(t.pages[0].id, first.pages[0].id)
  assert.deepEqual(changes(data, next).removed, [first.pages[0].id])
})
test('untrusted records are validated before touching a workspace', () => {
  const { data, first } = sample()
  const initial = edited({}, {}, project(data), a)
  const hostile = (property: string, value: unknown) => {
    const doc = JSON.parse(JSON.stringify(initial))
    doc[first.id].body.value[property] = value
    return doc
  }
  assert.throws(() => readReplica(hostile('links', [{ url: 'javascript:alert(1)', title: 'No' }])))
  assert.throws(() =>
    readReplica(hostile('links', [{ url: 'https://user:pass@example.org/', title: 'No' }])),
  )
  assert.throws(() => readReplica(hostile('weights', [-1])))
  assert.throws(() => readReplica(hostile('axis', 'third')))
  assert.throws(() => readReplica(JSON.parse('{"__proto__":{}}')))
  assert.throws(() => materialize(data, {} as Sidebar))
  const unknown = hostile('scripts', ['window.x=1'])
  assert.doesNotMatch(JSON.stringify(readReplica(unknown)), /window\.x/)
  assert.throws(() => merge(initial, readReplica(hostile('name', 'cloned writer'))))
})

test('local pages in mixed folders stay in their Profile when a shared parent moves', () => {
  const { data, spaceId, folder, pin } = sample()
  const other = newProfile('Office')
  data.profiles.push(other)
  data.spaces[1].profileId = other.id
  const local = openTab(
    data,
    'arc://settings/',
    { spaceId, zone: 'pinned', folderId: folder.id },
    'Local page',
    false,
  )
  const shared = project(data)
  assert(!shared[local.id])
  shared[folder.id].order.parent = data.spaces[1].id
  const next = materialize(data, shared)
  assert.ok(next.spaces[0].pinned.includes(local.id))
  assert.ok(next.spaces[1].pinned.includes(folder.id))
  const moved = next.items[folder.id]
  assert(moved.kind === 'folder')
  assert.deepEqual(moved.children, [pin.id])
  assert.equal(next.items[local.id], data.items[local.id])
  assert.deepEqual(changes(data, next).removed, [pin.pages[0].id])
  validateWorkspace(next)
})

test('unnamed Spaces keep their identity on a second Mac while header visibility stays local', () => {
  const first = createWorkspace()
  first.spaces.pop()
  first.spaces[0].icon = ''
  renameSpace(first, first.lastSpaceId, '')
  first.settings.showSingleSpaceHeader = true
  function remote() {
    return live(readReplica(JSON.parse(JSON.stringify(edited({}, {}, project(first), a)))))
  }
  const second = materialize(createWorkspace(), remote())
  assert.equal(second.spaces[0].name, 'Space 1')
  assert.equal(hiddenSpaceHeader(second, second.spaces[0]), true)
  assert.equal(hiddenSpaceHeader(first, first.spaces[0]), false)
  renameSpace(first, first.lastSpaceId, 'Space 1')
  const named = materialize(second, remote())
  assert.equal(named.spaces[0].name, 'Space 1')
  assert.equal(hiddenSpaceHeader(named, named.spaces[0]), false)
  assert.deepEqual(project(named), project(first))
})
