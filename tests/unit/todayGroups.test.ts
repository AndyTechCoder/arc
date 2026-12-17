import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignments,
  arrangeToday,
  groupMembers,
  localTopics,
  looseToday,
  pinGroup,
  removeHeader,
} from '../../src/shared/todayGroups'
import {
  createWorkspace,
  tabById,
  openTab,
  togglePin,
  moveItems,
  duplicate,
  locate,
  validateWorkspace,
  closeItem,
  restore,
  combine,
  splitApart,
  nextLinkIndex,
} from '../../src/shared/workspace'
import { parseImport, importPlan, exportBookmarks } from '../../src/shared/transfer'

const subjects = [
  'Mars',
  'Book a flight',
  'Venus',
  'Showtimes for next week',
  'Jupiter',
  'Hotels in Rome',
]
function fixture() {
  const data = createWorkspace(),
    space = data.spaces[0]
  const ids = subjects.map(
    (title, index) =>
      openTab(
        data,
        'https://' + index + '.example.com/',
        { spaceId: space.id, zone: 'today', index },
        title,
      ).id,
  )
  const rows = looseToday(data, space)
  return { data, space, ids, rows }
}

test('topic assignment is positional, rejects malformed results and groups repeated phrases across sites', () => {
  const { rows } = fixture()
  const local = ['Planets', 'Travel', 'Planets', 'Movies', 'Planets', 'Travel']
  assert.deepEqual(localTopics(rows), local)
  for (const generated of [
    null,
    [],
    ['wrong'],
    ['ok', 'x', null, 'foo', 3, 'a'],
    Array(6).fill('x'.repeat(80)),
  ]) {
    const plan = assignments(rows, generated)
    assert.deepEqual(
      plan.map((p) => p.title),
      local,
    )
    assert.deepEqual(
      plan.map((p) => p.id),
      rows.map((r) => r.id),
    )
  }
  const custom = ['Astronomy', 'Rome', 'Astronomy', 'Movies', 'Astronomy', 'Rome']
  assert.deepEqual(
    assignments(rows, custom).map((p) => p.title),
    custom,
  )
  const titles = [
    'Project Atlas roadmap',
    'Project Atlas meeting notes',
    'Sourdough recipe',
    'Baking bread',
    'Inbox',
    'Weekly View',
  ]
  const other = rows.map((row, i) => ({ ...row, title: titles[i] }))
  assert.deepEqual(localTopics(other), [
    'Project Atlas',
    'Project Atlas',
    'Cooking',
    'Cooking',
    'Mail',
    'Calendar',
  ])
  assert.deepEqual(assignments([{ id: 'one', title: 'Sailing', host: '' }]), [])
})

test('grouping retains exact tab objects, split focus, stable order and a valid tree through header operations', () => {
  const { data, space, ids, rows } = fixture()
  const pages = ids.map((id) => tabById(data, id)!.pages[0])
  assert.ok(arrangeToday(data, space, assignments(rows)))
  const [mars, flight, venus, film, jupiter, hotel] = ids
  assert.deepEqual(space.today, [mars, venus, jupiter, flight, hotel, film])
  assert.equal(space.activeId, hotel)
  assert.deepEqual(groupMembers(data, space, mars), [mars, venus, jupiter])
  assert.deepEqual(groupMembers(data, space, venus), [])
  for (const [i, id] of ids.entries()) assert.equal(tabById(data, id)!.pages[0], pages[i])
  assert.equal(looseToday(data, space).length, 0)
  removeHeader(data, space, flight)
  assert.deepEqual(
    looseToday(data, space).map((x) => x.id),
    [flight, hotel],
  )
  assert.deepEqual(space.today, [mars, venus, jupiter, flight, hotel, film])
  const folderId = pinGroup(data, space, mars)!
  assert.equal(space.pinned[0], folderId)
  const folder = data.items[folderId]
  assert.ok(folder.kind === 'folder' && folder.open)
  assert.equal(folder.name, 'Planets')
  assert.deepEqual(folder.children, [mars, venus, jupiter])
  assert.deepEqual(space.today, [flight, hotel, film])
  for (const id of folder.children) {
    assert.equal(tabById(data, id)?.todayGroup, undefined)
    assert.equal(tabById(data, id)?.pages[0].home?.url, tabById(data, id)?.pages[0].url)
  }
  validateWorkspace(data)
})

test('links, drags, duplication, pinning, archiving and splitting follow the surrounding Today group', () => {
  const { data, space, ids, rows } = fixture()
  arrangeToday(data, space, assignments(rows))
  const [mars, flight, venus, film, jupiter] = ids
  const groupId = tabById(data, mars)!.todayGroup!.id
  const child = openTab(data, 'https://example.org/satellite', {
    zone: 'today',
    spaceId: space.id,
    index: nextLinkIndex(data, space, jupiter),
    groupId,
  })
  child.referrerId = jupiter
  assert.equal(child.todayGroup?.id, groupId)
  assert.equal(space.today[nextLinkIndex(data, space, jupiter)], flight)
  const copy = duplicate(data, child.id)!
  assert.equal(tabById(data, copy)!.todayGroup?.id, groupId)
  moveItems(data, [film], locate(data, mars)!)
  assert.equal(tabById(data, film)!.todayGroup?.id, groupId)
  moveItems(data, [film], { zone: 'today', spaceId: space.id, index: 0 })
  assert.equal(tabById(data, film)!.todayGroup, undefined)
  togglePin(data, copy, space.id)
  assert.equal(tabById(data, copy)!.todayGroup, undefined)
  closeItem(data, child.id, space.id)
  restore(data, data.archive[0].id)
  assert.equal(tabById(data, child.id)!.todayGroup?.id, groupId)
  assert.ok(combine(data, mars, venus, 'vertical', false, space.id))
  splitApart(data, mars, space.id)
  assert.equal(groupMembers(data, space, mars).length, 4)
  validateWorkspace(data)
})

test('stale and incomplete model answers do nothing, existing groups accept matching names', () => {
  const { data, space, ids, rows } = fixture()
  const plan = assignments(rows)
  assert.equal(arrangeToday(data, space, plan.slice(0, 4)), false)
  assert.equal(arrangeToday(data, space, plan.slice().reverse()), false)
  assert.equal(
    arrangeToday(
      data,
      space,
      plan.map((p) => ({ ...p, id: plan[0].id })),
    ),
    false,
  )
  assert.equal(
    arrangeToday(
      data,
      space,
      plan.map((p) => ({ ...p, title: ' ' })),
    ),
    false,
  )
  assert.deepEqual(ids, space.today)
  assert.equal(looseToday(data, space).length, 6)
  arrangeToday(data, space, plan)
  const saturn = openTab(data, 'https://saturn.example', { zone: 'today', spaceId: space.id }, 'Saturn')
  const previous = tabById(data, ids[0])!.todayGroup!.id
  assert.ok(arrangeToday(data, space, assignments(looseToday(data, space), ['PLANETS'])))
  assert.equal(saturn.todayGroup?.id, previous)
  assert.equal(saturn.todayGroup?.title, 'Planets')
  assert.equal(groupMembers(data, space, saturn.id).length, 4)
})

test('Arc tabGroup metadata survives imports, local round trips and bookmark export without dropping malformed groups', () => {
  const source = {
    spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
    items: [
      { id: 'today', childrenIds: ['planets', 'bad'] },
      { id: 'planets', data: { tabGroup: { title: 'Planets & moons' } }, childrenIds: ['a', 'b'] },
      { id: 'bad', data: { tabGroup: {} }, childrenIds: ['c'] },
      ...['a', 'b', 'c'].map((id) => ({
        id,
        data: { tab: { savedTitle: id, savedURL: 'https://' + id + '.test' } },
      })),
    ],
  }
  const plan = parseImport(JSON.stringify(source))
  const data = createWorkspace()
  importPlan(data, plan, data.profiles[0].id, [0])
  const group = data.spaces[2]
  assert.equal(group.today.length, 3)
  assert.equal(groupMembers(data, group, group.today[0]).length, 2)
  assert.equal(tabById(data, group.today[0])?.todayGroup?.title, 'Planets & moons')
  assert.notEqual(tabById(data, group.today[0])?.todayGroup?.id, 'planets')
  assert.equal(tabById(data, group.today[2])?.todayGroup, undefined)
  const copy = createWorkspace()
  importPlan(copy, parseImport(JSON.stringify(data)), copy.profiles[0].id, [2])
  const second = copy.spaces.at(-1)!
  assert.equal(groupMembers(copy, second, second.today[0]).length, 2)
  assert.match(exportBookmarks(copy), /<H3>Planets &amp; moons<\/H3>/)
  validateWorkspace(data)
  validateWorkspace(copy)
})
