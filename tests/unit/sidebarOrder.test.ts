import test from 'node:test'
import assert from 'node:assert/strict'
import { enablePatches, freeze, produceWithPatches } from 'immer'
import { livePages } from '../../src/shared/pageRetention'
import { sidebarOrder, shareSidebarOrder } from '../../src/shared/sidebarOrder'
import { prepareTabSearch, searchFields, shareTabSearch, tabIndex } from '../../src/shared/tabSearch'
import type { Workspace } from '../../src/shared/types'
import {
  createWorkspace,
  makeFolder,
  newProfile,
  openTab,
  pageFor,
  selectTab,
  tabById,
  tabFor,
} from '../../src/shared/workspace'

enablePatches()

function fixture() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pin = { spaceId: space.id, zone: 'pinned' } as const
  const folder = makeFolder(data, pin, 'Walks')!
  const tab = openTab(data, 'https://reading.test/field', { ...pin, folderId: folder }, 'Field notes')
  const page = pageFor('https://reading.test/trail', 'Map')
  tab.pages.push(page)
  tab.weights = [0.5, 0.5]
  const favorite = openTab(data, 'https://home.test/', { ...pin, zone: 'favorites' }, 'Station')
  const other = newProfile('Other')
  data.profiles.push(other)
  for (let i = 0; i < 256; i++) {
    const saved = tabFor(pageFor('https://library.test/' + i, 'Trail ' + i))
    saved.sleeping = true
    data.items[saved.id] = saved
    space.today.push(saved.id)
  }
  freeze(data, true)
  return { data, space, folder, tab, page, favorite, other }
}

test('a selection keeps prepared rows, replaces the selected pane and preserves the old snapshot', () => {
  const { data, space, tab, page, favorite } = fixture()
  const before = tabIndex(data, space)
  const idle = prepareTabSearch(data, space.profileId)
  assert.equal(idle.next().done, false)
  const progress = before.preparedRows
  assert.ok(progress > 0 && progress < before.rows.length)
  const [next, changes] = produceWithPatches(data, (draft) => {
    selectTab(draft, tab.id, space.id, page.id, 123)
    tabById(draft, favorite.id)!.name = 'Arrival'
    tabById(draft, tab.id)!.pages[1].title = 'Summit'
  })
  const tabs = shareSidebarOrder(data, next, changes)
  assert.ok(tabs)
  shareTabSearch(data, next, tabs)
  assert.equal(sidebarOrder(next), sidebarOrder(data))
  const after = tabIndex(next, next.spaces[0])
  assert.equal(after.preparedRows, progress)
  assert.equal(after.rows.at(-1), before.rows.at(-1))
  assert.equal(after.folders, before.folders)
  assert.equal(after.offsets, before.offsets)
  const i = before.offsets.get(tab.id)!
  assert.equal(after.rows[i].fields, before.rows[i].fields)
  assert.equal(after.rows[i].primary, false)
  assert.equal(after.rows[i + 1].primary, true)
  assert.equal(searchFields(after.rows[i + 1]).label, 'summit')
  assert.equal(before.rows[i].primary, true)
  assert.equal(searchFields(before.rows[i + 1]).label, 'map')
  for (const s of next.spaces) {
    assert.equal(tabIndex(next, s).rows[0].name, 'arrival')
    assert.notEqual(
      tabIndex(
        data,
        data.spaces.find((x) => x.id === s.id)!,
      ).rows[0].name,
      'arrival',
    )
  }
  for (const _ of prepareTabSearch(next, space.profileId)) {
    /* finish the rest */
  }
  assert.equal(after.preparedRows, after.rows.length)
})

test('incomplete traversals never resume against a different snapshot', () => {
  const { data, space } = fixture()
  const idle = prepareTabSearch(data, space.profileId)
  assert.equal(idle.next().done, false)
  const id = space.today.at(-1)!
  const [next, changes] = produceWithPatches(data, (d) => {
    tabById(d, id)!.name = 'End of the trail'
  })
  const tabs = shareSidebarOrder(data, next, changes)
  assert.ok(tabs)
  shareTabSearch(data, next, tabs)
  const after = tabIndex(next, next.spaces[0])
  assert.equal(after.rows.at(-1)!.name, 'end of the trail')
  assert.equal(tabIndex(data, space).rows.at(-1)!.name, undefined)
})

test('sleeping and changing documents take effect immediately without reusing Profile ownership after a move', () => {
  const { data, space, tab, page, other } = fixture()
  const guest = { lastUsed: 0, profileId: space.profileId }
  const awake = { [page.id]: guest }
  assert.deepEqual(livePages(data, awake), new Set([page.id]))
  for (const edit of [
    (d: Workspace) => {
      tabById(d, tab.id)!.sleeping = true
    },
    (d: Workspace) => {
      tabById(d, tab.id)!.pages[1].url = 'arc://settings'
    },
  ]) {
    const [next, changes] = produceWithPatches(data, edit)
    assert.ok(shareSidebarOrder(data, next, changes))
    assert.deepEqual(livePages(next, awake), new Set())
    assert.deepEqual(livePages(data, awake), new Set([page.id]))
  }
  const [moved, changes] = produceWithPatches(data, (d) => {
    d.spaces[0].profileId = other.id
  })
  assert.equal(shareSidebarOrder(data, moved, changes), undefined)
  assert.notEqual(sidebarOrder(data), sidebarOrder(moved))
  assert.deepEqual(livePages(moved, awake), new Set())
  assert.deepEqual(
    livePages(moved, { [page.id]: { ...guest, profileId: other.id } }),
    new Set([page.id]),
  )
})

test('structural edits never transfer folder paths, row numbers or pane ownership', () => {
  const { data, space, tab, folder } = fixture()
  const edits: ((data: Workspace) => void)[] = [
    (d) => {
      d.spaces[0].today.reverse()
    },
    (d) => {
      d.spaces[0].name = 'Morning'
    },
    (d) => {
      d.profiles[0].favorites.pop()
    },
    (d) => {
      d.items[folder].name = 'Recipes'
    },
    (d) => {
      tabById(d, space.today[0])!.todayGroup = { id: 'a', title: 'Hikes' }
    },
    (d) => {
      tabById(d, tab.id)!.pages.reverse()
    },
    (d) => {
      tabById(d, tab.id)!.pages.pop()
    },
    (d) => {
      delete d.items[tab.id]
    },
    (d) => {
      d.items[tab.id] = { ...tab, name: 'Replacement' }
    },
  ]
  for (const edit of edits) {
    const [next, patches] = produceWithPatches(data, edit)
    assert.equal(shareSidebarOrder(data, next, patches), undefined)
    assert.notEqual(sidebarOrder(data), sidebarOrder(next))
  }
  const mutable = createWorkspace()
  assert.notEqual(sidebarOrder(mutable), sidebarOrder(mutable))
})
