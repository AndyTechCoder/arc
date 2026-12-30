import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyGroup,
  changesToGroup,
  groupTitleMatches,
  planGroup,
  type GroupRequest,
} from '../../src/shared/extensionGroups'
import {
  createWorkspace,
  openTab,
  pageFor,
  tabById,
  validateWorkspace,
} from '../../src/shared/workspace'
import { nextGroupColor } from '../../src/shared/groupColors'
import { parseImport, importPlan } from '../../src/shared/transfer'
import type { WindowLayout } from '../../src/shared/bridge'
import { sidebarIndex } from '../../src/shared/sidebarRows'

const group = { id: 'a', title: 'A' }
function setup() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const tabs = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) =>
    openTab(
      data,
      'https://map.test/' + name,
      { zone: 'today', spaceId: space.id, index: space.today.length },
      name,
      false,
    ),
  )
  const ids = tabs.map((t) => t.id)
  const layout: WindowLayout = {
    sidebarWidth: 260,
    toolbar: false,
    sidebarHidden: false,
    folders: {},
    collapsed: {},
  }
  const edit = (input: GroupRequest) => {
    const plan = planGroup(data, space, input)
    assert.ok(plan)
    assert.equal(applyGroup(data, layout, plan), true)
    validateWorkspace(data)
  }
  return { data, space, layout, tabs, ids, edit }
}

test('group moves use live pane positions, keep other groups together and carry sleeping rows', () => {
  const { data, space, ids, tabs, edit } = setup()
  const [a, b, c, d, e, f] = ids
  const split = tabs[1]
  split.pages.push(pageFor('https://split.test', 'Second pane'))
  split.weights = [0.5, 0.5]
  const second = { id: 'b', title: 'B' }
  edit({ action: 'Group Tabs', group: second, rows: [c, b], create: true })
  edit({ action: 'Group Tabs', group, rows: [e, f], create: true })
  const ordered = tabs.flatMap((t) => t.pages.map((p) => p.id)).filter((id) => id !== tabs[5].activePage)
  edit({ action: 'Move Tab Group', group, ordered, index: 2 })
  assert.deepEqual(space.today, [a, e, f, b, c, d])
  edit({ action: 'Move Tab Group', group, ordered, index: 3 })
  assert.deepEqual(space.today, [a, e, f, b, c, d])
  edit({ action: 'Move Tab Group', group, ordered, index: 4 })
  assert.deepEqual(space.today, [a, b, c, e, f, d])
  assert.equal(
    planGroup(data, space, { action: 'Move Tab Group', group, ordered, index: -2 }),
    undefined,
  )
  edit({ action: 'Group Tabs', group, rows: [a, e], create: false })
  assert.deepEqual(space.today, [b, c, a, e, f, d])
  edit({ action: 'Ungroup Tabs', rows: [f] })
  assert.deepEqual(space.today, [b, c, a, e, f, d])
  edit({ action: 'Ungroup Tabs', rows: [b, a] })
  assert.deepEqual(space.today, [b, c, a, e, f, d])
  assert.equal(tabs[0].todayGroup, undefined)
  assert.deepEqual(tabs[2].todayGroup, second)
  assert.deepEqual(tabs[4].todayGroup, group)
})

test('removing tabs from a group takes them out at the nearer edge, counting a split only once', () => {
  for (const count of [5, 6])
    for (let mask = 1; mask < 1 << count; mask++) {
      const { ids, edit, tabs, space } = setup()
      const first = tabs[0]
      first.pages.push(pageFor('https://split.test', 'Another pane'))
      first.weights = [0.5, 0.5]
      const all = ids.slice(0, count)
      edit({ action: 'Group Tabs', group, rows: all, create: true })
      const removed = (id: string) => !!(mask & (1 << all.indexOf(id)))
      const rows = all.filter(removed)
      edit({ action: 'Ungroup Tabs', rows: rows.slice().reverse() })
      const half = Math.floor(count / 2)
      assert.deepEqual(space.today, [
        ...all.slice(0, half).filter(removed),
        ...all.filter((id) => !removed(id)),
        ...all.slice(half).filter(removed),
        ...ids.slice(count),
      ])
    }
})

test('joining an existing group keeps each side in strip order, even with repeated members', () => {
  const { ids, edit, space } = setup()
  const [a, b, c, d, e, f] = ids
  edit({ action: 'Group Tabs', group, rows: [d, c], create: true })
  edit({ action: 'Group Tabs', group, rows: [f, d, a, a], create: false })
  assert.deepEqual(space.today, [b, a, c, d, f, e])
})

test('inserting a header at every subset of an existing group preserves one run per ID', () => {
  for (let subset = 1; subset < 64; subset++) {
    const { tabs, ids, data, space, edit } = setup()
    edit({ action: 'Group Tabs', group, rows: ids, create: true })
    const rows = ids.filter((_, idx) => subset & (1 << idx))
    edit({ action: 'Group Tabs', group: { id: 'b', title: 'New' }, rows, create: true })
    assert.deepEqual(space.today, [...ids.filter((id) => !rows.includes(id)), ...rows])
    const keys = space.today.map((id) => tabById(data, id)!.todayGroup?.id)
    assert.ok(keys.every((key) => key === 'a' || key === 'b'))
    assert.ok(keys.filter((k, i) => keys[i - 1] !== k).length <= 2)
    assert.deepEqual(
      tabs.filter((t) => t.todayGroup?.id === 'b').map((t) => t.id),
      rows,
    )
  }
})

test('stale or foreign group edits cannot reattach a moved tab or overwrite a renamed group', () => {
  const { space, data, ids, tabs, layout, edit } = setup()
  const first = ids.slice(0, 3)
  edit({ action: 'Group Tabs', group, rows: first, create: true })
  const plan = planGroup(data, space, {
    action: 'Edit Tab Group',
    group: { ...group, title: 'Updated' },
  })!
  tabs[0].todayGroup = { ...group, title: 'New' }
  assert.equal(applyGroup(data, layout, plan), false)
  assert.equal(tabs[0].todayGroup.title, 'New')
  assert.equal(
    planGroup(data, space, { action: 'Move Tab Group', group, ordered: [], index: -1 }),
    undefined,
  )
  tabs[0].todayGroup = group
  const second = planGroup(data, space, { action: 'Group Tabs', group, rows: [ids[5]], create: false })!
  space.today.reverse()
  assert.equal(applyGroup(data, layout, second), false)
  space.today.reverse()
  assert.equal(applyGroup(data, layout, { ...plan, profileId: 'other' }), false)
  delete tabs[0].todayGroup
  assert.equal(applyGroup(data, layout, plan), false)
  assert.equal(
    planGroup(data, space, { action: 'Group Tabs', group, rows: ['missing'], create: false }),
    undefined,
  )
})

test('group details survive reimport with new local IDs and disclosure remains a window choice', () => {
  const { data, space, ids, layout, edit } = setup()
  edit({ action: 'Group Tabs', group, rows: ids, create: true })
  edit({
    action: 'Edit Tab Group',
    ...changesToGroup({ title: '', color: 'pink', collapsed: true }, group),
  })
  const index = sidebarIndex(data, [], space.today, layout)
  assert.equal(index.lines.length, 1)
  assert.equal(index.lines[0].heading?.unnamed, true)
  assert.equal(index.byID.size, 0)
  const copy = createWorkspace()
  importPlan(copy, parseImport(JSON.stringify(data)), copy.profiles[0].id, [0])
  const restored = copy.spaces.at(-1)!
  const saved = tabById(copy, restored.today[0])!.todayGroup!
  assert.notEqual(saved.id, group.id)
  assert.deepEqual(saved, { title: 'Tab Group', id: saved.id, unnamed: true, color: 'pink' })
  const again = changesToGroup({ title: 'Research' }, saved)
  assert.equal(again.group.unnamed, undefined)
  assert.equal(again.group.color, 'pink')
  assert.equal(sidebarIndex(copy, [], restored.today, layout).lines.length, 7)
})

test('group labels use bounded Chromium patterns and reject invalid display properties', () => {
  for (const bad of [
    { title: 'a'.repeat(161) },
    { title: 'Sample\u202a' },
    { color: 'constructor' },
    { collapsed: 1 },
    'x',
    null,
  ])
    assert.throws(() => changesToGroup(bad, group), /Invalid/)
  assert.equal(groupTitleMatches('AA', 'A?'), true)
  assert.equal(groupTitleMatches('A', 'A?'), true)
  assert.equal(groupTitleMatches('A🌙', 'A?'), true)
  assert.equal(groupTitleMatches('ABC', 'A?'), false)
  assert.equal(groupTitleMatches('A*B', 'A\\*B'), true)
  assert.equal(groupTitleMatches('ABC', 'A\\*B'), false)
  assert.equal(groupTitleMatches('abc', 'A*'), false)
  assert.equal(groupTitleMatches('a'.repeat(160), '*?'.repeat(150) + 'b'), false)
})

test('organizers reuse the least frequent color in Chromium order', () => {
  const colors: chrome.tabGroups.ColorEnum[] = []
  for (let i = 0; i < 11; i++) colors.push(nextGroupColor(colors))
  assert.deepEqual(colors, [
    'blue',
    'purple',
    'pink',
    'red',
    'orange',
    'yellow',
    'green',
    'cyan',
    'grey',
    'blue',
    'purple',
  ])
  colors.splice(5, 1)
  assert.equal(nextGroupColor(colors), 'yellow')
  assert.equal(nextGroupColor(['purple', 'pink', 'red']), 'blue')
})
