import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyPatches, freeze, produce, produceWithPatches } from 'immer'
import { WorkspaceStore } from '../../src/main/storage'
import { SidebarChunks } from '../../src/main/sidebarChunks'
import { changes, materialize, project } from '../../src/main/sync/sidebar'
import { pagesToSleep } from '../../src/shared/pageRetention'
import { recentTabs } from '../../src/shared/switcher'
import { sidebarCopy, restoredWorkspace } from '../../src/shared/recovery'
import { lastActive, withTabTimes } from '../../src/shared/tabTimes'
import type { Workspace } from '../../src/shared/types'
import {
  activateTab,
  autoArchive,
  closeItem,
  createWorkspace,
  HOUR,
  pageFor,
  selectTab,
  tabById,
  tabFor,
  validateWorkspace,
} from '../../src/shared/workspace'

const now = Date.now() + HOUR
function largeSpace() {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.settings.sleepMinutes = 30
  for (let i = 0; i < 524; i++) {
    const row = tabFor(pageFor('https://reading.test/' + i, 'Entry ' + i), now - HOUR)
    data.items[row.id] = row
    space.today.push(row.id)
  }
  const [a, b, c] = space.today.slice(-3)
  tabById(data, a)!.lastActive = now - 20 * HOUR
  space.activeId = b
  return { data: freeze(validateWorkspace(data), true), a, b, c, spaceId: space.id }
}
function select(data: Workspace, id: string, spaceId: string, time: number) {
  return produceWithPatches(data, (d) => {
    activateTab(d, id, spaceId, undefined, time)
  })
}
const time = (data: Workspace, id: string) => lastActive(data, tabById(data, id)!)

test('open tab clicks commit selection and time together without replacing the item table', () => {
  const { data, a, b, c, spaceId } = largeSpace()
  const [first, patches] = select(data, a, spaceId, now)
  assert.equal(first.items, data.items)
  assert.equal(first.spaces[0].activeId, a)
  assert.equal(time(data, a), now - 20 * HOUR)
  assert.equal(time(first, a), now)
  assert.ok(patches.every((p) => p.path[0] !== 'items'))
  const [second, changes] = select(first, b, spaceId, now + 1)
  assert.equal(second.items, data.items)
  assert.equal(time(second, a), now)
  assert.equal(time(second, b), now + 1)
  assert.deepEqual(applyPatches(applyPatches(data, patches), changes), second)
  assert.deepEqual(
    recentTabs(second, undefined, {
      // A different window saw A most recently. B's shared timestamp
      // affects the next sidebar selection, never this window's cards.
      recentOrder: [a, c, b],
      pendingTabs: [],
    }),
    [a, c, b],
  )
  const after = produce(second, (d) => {
    closeItem(d, b, spaceId)
  })
  assert.equal(after.spaces[0].activeId, a)
  assert.equal(after.archive[0].tab.lastActive, now + 1)
  assert.equal(after.tabTimes?.[b], undefined)
  const [repeat] = select(after, a, spaceId, now + 2)
  assert.equal(time(repeat, a), now + 2)
  assert.equal(time(after, a), now)
})

test('warm tabs keep their new lifetime and cold tabs still wake and select panes', () => {
  const { data, a, b, c, spaceId } = largeSpace()
  const [first] = select(data, a, spaceId, now)
  const [second] = select(first, b, spaceId, now + 1)
  const tab = tabById(second, a)!
  const awake = { [tab.activePage]: { profileId: data.spaces[0].profileId, lastUsed: now - 20 * HOUR } }
  assert.deepEqual(pagesToSleep(data, awake, new Set(), now), [tab.activePage])
  assert.deepEqual(pagesToSleep(second, awake, new Set(), now), [])
  const after = produce(second, (d) => {
    assert.deepEqual(autoArchive(d, now + HOUR, new Set()), [])
    const tab = tabById(d, c)!
    tab.sleeping = true
    tab.unread = true
    tab.pages.push(pageFor('https://second.test/'))
    tab.weights = [0.5, 0.5]
  })
  const pane = tabById(after, c)!.pages[1].id
  const live = produce(after, (d) => {
    activateTab(d, c, spaceId, pane, now + 2)
  })
  assert.equal(tabById(live, c)?.sleeping, undefined)
  assert.equal(tabById(live, c)?.unread, undefined)
  assert.equal(tabById(live, c)?.activePage, pane)
  assert.equal(tabById(live, c)?.lastActive, now + 2)
  const normal = produce(live, (d) => {
    selectTab(d, a, spaceId, undefined, now + 3)
  })
  assert.equal(normal.tabTimes?.[a], undefined)
  assert.equal(tabById(normal, a)!.lastActive, now + 3)
})

test('bounded recent times roll into the tabs and every file format carries ordinary lastActive values', () => {
  const { data, spaceId } = largeSpace()
  const ids = data.spaces[0].today.slice(-149)
  let current = data
  for (const [i, id] of ids.entries()) [current] = select(current, id, spaceId, now + i)
  assert.ok(Object.keys(current.tabTimes!).length <= 128)
  const writer = new SidebarChunks()
  const disk = withTabTimes(current)
  assert.ok(!('tabTimes' in disk))
  const backup = sidebarCopy(current)
  for (const [i, id] of ids.entries()) {
    assert.equal(time(current, id), now + i)
    assert.equal(tabById(disk, id)!.lastActive, now + i)
    const item = backup.items[id]
    assert.equal(item.kind === 'tab' && item.lastActive, now + i)
  }
  const pending = writer.encode(current)
  const first = pending.next().value
  const [updated] = select(current, ids[0], spaceId, now + 200)
  assert.equal([first, ...pending].join(''), JSON.stringify(disk))
  assert.equal([...writer.encode(updated)].join(''), JSON.stringify(withTabTimes(updated)))
  assert.equal([...writer.encode(current)].join(''), JSON.stringify(disk))
  const restored = restoredWorkspace(updated, structuredClone(backup), now + 500)
  assert.equal(restored.tabTimes, undefined)
  assert.equal(time(restored, ids[0]), now + 500)
})

test('commits check the revision, reject corrupt times, and flush to the original Sidebar.json schema', (t) => {
  const { data, spaceId, a, b } = largeSpace()
  const dir = mkdtempSync(join(tmpdir(), 'arc-times-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new WorkspaceStore(dir, data)
  const revision = store.snapshot().revision
  const [first, patches] = select(data, a, spaceId, now)
  assert.equal(store.commit(revision, patches), null)
  assert.equal(time(store.data, a), now)
  const conflict = store.commit(revision, select(data, b, spaceId, now + 1)[1])
  assert.ok(conflict)
  assert.equal(time(conflict.data, a), now)
  assert.equal(store.commit(conflict.revision, select(first, b, spaceId, now + 1)[1]), null)
  for (const times of [
    { [a]: NaN },
    { [a]: -1 },
    { unknown: now },
    [],
    null,
    Object.fromEntries(data.spaces[0].today.map((id) => [id, now])),
  ]) {
    const rejected = store.commit(store.snapshot().revision, [
      { op: 'replace', path: ['tabTimes'], value: times },
    ])
    assert.ok(rejected && 'rejected' in rejected)
    assert.match(rejected.rejected, /Invalid tab visit times/)
  }
  assert.equal(store.flush(), true)
  const text = readFileSync(join(dir, 'Sidebar.json'), 'utf8')
  assert.equal(text, JSON.stringify(withTabTimes(store.data)))
  assert.ok(!text.includes('"tabTimes"'))
  const reopened = new WorkspaceStore(dir)
  assert.equal(tabById(reopened.data, a)!.lastActive, now)
  assert.equal(tabById(reopened.data, b)!.lastActive, now + 1)
  assert.equal(reopened.data.spaces[0].activeId, b)
})

test('local visit times stay local and leave with a remotely removed tab', () => {
  const { data, spaceId, a, b } = largeSpace()
  const [first] = select(data, a, spaceId, now)
  const [second] = select(first, b, spaceId, now + 1)
  const rows = project(second)
  assert.ok(!JSON.stringify(rows).includes('tabTimes'))
  assert.ok(rows[a])
  delete rows[a]
  const next = materialize(second, rows)
  assert.equal(next.tabTimes?.[a], undefined)
  assert.equal(time(next, b), now + 1)
  const replay = applyPatches(second, changes(second, next).patches)
  assert.equal(replay.tabTimes?.[a], undefined)
  assert.equal(time(replay, b), now + 1)
})
