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
  assert.deepEqual(space.today, [b, c, e, f, a, d])
  edit({ action: 'Ungroup Tabs', rows: [f] })
  assert.deepEqual(space.today, [b, c, e, a, f, d])
  edit({ action: 'Ungroup Tabs', rows: [b, a] })
  assert.deepEqual(space.today, [b, c, e, a, f, d])
  assert.equal(tabs[0].todayGroup, undefined)
  assert.deepEqual(tabs[2].todayGroup, second)
  assert.deepEqual(tabs[4].todayGroup, group)
})

test('inserting a header at every subset of an existing group preserves one run per ID', () => {
  for (let subset = 1; subset < 64; subset++) {
    const { tabs, ids, data, space, edit } = setup()
    edit({ action: 'Group Tabs', group, rows: ids, create: true })
    const rows = ids.filter((_, idx) => subset & (1 << idx))
    edit({ action: 'Group Tabs', group: { id: 'b', title: 'New' }, rows, create: true })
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
