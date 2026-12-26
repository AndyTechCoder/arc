import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import {
  createWorkspace,
  makeFolder,
  renameSpace,
  removeSpace,
  tabsIn,
  openTab,
  tabById,
  combine,
  spaceIntoFolder,
  validateWorkspace,
  activePage,
} from '../../src/shared/workspace'
import { spaceMenu } from '../../src/shared/spaceMenu'

test('the native Space menus share order, checked state and disabled destinations', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const items = spaceMenu(data, space, 'header')
  assert.deepEqual(
    items.map((i) => i.label ?? '-'),
    [
      'Change Space Icon…',
      'Rename Space…',
      'Edit Theme Color…',
      'Set Profile',
      '-',
      'New Folder',
      'Live Folders',
      '-',
      'Share Space…',
      'Export “Personal” into Folder',
      '-',
      'Manage Spaces…',
      '-',
      'Delete Space',
    ],
  )
  assert.equal(items[3].submenu![0].checked, true)
  assert.deepEqual(
    items[9].submenu!.map((i) => i.disabled),
    [true, false],
  )
  assert.deepEqual(items, spaceMenu(data, space, 'sidebar'))
  assert.deepEqual(items, spaceMenu(data, space, 'dock'))
  const library = spaceMenu(data, space, 'library')
  assert.deepEqual(library, [...items.slice(0, 11), items[13]])
  data.spaces.pop()
  assert.equal(spaceMenu(data, space, 'header').at(-1)?.disabled, true)
})

test('turn a Space into a folder without losing nested pins, split weights or routing', () => {
  const data = createWorkspace()
  const [source, dest] = data.spaces
  const pos = { spaceId: source.id, zone: 'today' } as const
  const first = openTab(data, 'https://example.org/a', pos)
  const second = openTab(data, 'https://example.org/b', pos)
  combine(data, first.id, second.id, 'vertical', false, source.id)
  first.weights = [0.37, 0.63]
  const id = makeFolder(data, { ...pos, zone: 'pinned' }, 'Older')!
  makeFolder(data, { ...pos, zone: 'pinned', folderId: id }, 'Inner')
  data.settings.defaultSpace = source.id
  const before = structuredClone(data)
  assert.equal(spaceIntoFolder(data, source.id, 'absent'), undefined)
  assert.equal(spaceIntoFolder(data, source.id, source.id), undefined)
  assert.deepEqual(data, before)
  let folder = ''
  const next = produce(data, (s) => {
    folder = spaceIntoFolder(s, source.id, dest.id)!
  })
  assert.equal(next.lastSpaceId, dest.id)
  assert.equal(next.settings.defaultSpace, dest.id)
  assert.deepEqual(next.profiles, data.profiles)
  assert.equal(next.archive.length, 0)
  const group = next.items[folder]
  assert.ok(group?.kind === 'folder')
  assert.deepEqual(group.children, [...source.pinned, ...source.today])
  assert.equal(next.spaces[0].activeId, first.id)
  const split = tabById(next, first.id)!
  assert.deepEqual(split.weights, [0.37, 0.63])
  assert.deepEqual(
    split.pages.map((p) => p.id),
    first.pages.map((p) => p.id),
  )
  assert.equal(activePage(split).home?.url, activePage(first).url)
  validateWorkspace(next)
})

test('only generated Space numbers follow the list and a hidden disclosure cannot trap pins', () => {
  const data = createWorkspace()
  const [first, other] = data.spaces
  other.icon = ''
  renameSpace(data, other.id, ' ')
  assert.equal(other.name, 'Space 2')
  const pin = openTab(data, 'https://example.com/', { spaceId: other.id, zone: 'pinned' })
  other.collapsed = true
  const menu = () =>
    spaceMenu(data, data.spaces.at(-1)!, 'sidebar').find((i) => i.id === 'toggleHeader')?.label
  assert.equal(menu(), undefined)
  assert.deepEqual(tabsIn(data, other, true), [])
  assert.equal(removeSpace(data, first.id), true)
  const only = data.spaces[0]
  assert.equal(only.name, 'Space 1')
  assert.equal(menu(), 'Show Space Header')
  assert.deepEqual(tabsIn(data, only, true), [pin.id])
  data.settings.showSingleSpaceHeader = true
  assert.equal(menu(), 'Hide Space Header')
  assert.deepEqual(tabsIn(data, only, true), [])
  renameSpace(data, only.id, 'Space 1')
  assert.equal(only.automaticName, undefined)
  assert.equal(menu(), undefined)
})
