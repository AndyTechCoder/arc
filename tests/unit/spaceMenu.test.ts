import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import {
  createWorkspace,
  departingSpaceItems,
  newProfile,
  makeFolder,
  renameSpace,
  removeSpace,
  spaceAfterRemoval,
  sameSpaceContents,
  newSpace,
  tabsIn,
  openTab,
  tabById,
  combine,
  spaceIntoFolder,
  validateWorkspace,
  activePage,
} from '../../src/shared/workspace'
import { spaceMenu, spaceMenuTitle } from '../../src/shared/spaceMenu'

test('Spaces menu truncation counts composed characters at the observed 24-character boundary', () => {
  assert.equal(spaceMenuTitle('Home'.repeat(7)), 'Home'.repeat(6) + '…')
  const name = '👩‍💻'.repeat(23) + 'e\u0301'
  assert.equal(spaceMenuTitle(name), name)
  assert.equal(spaceMenuTitle(name + '!'), name + '…')
  assert.equal(spaceMenuTitle('Art\r\n&\tDesign'), 'Art & Design')
})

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
test('Space deletion uses the closest surviving left neighbor or the first survivor on the right', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const c = newSpace('Trips', a.profileId)
  const d = newSpace('Reading', a.profileId)
  const e = newSpace('New', b.profileId)
  data.spaces.push(c, d)
  const before = data.spaces.slice()
  assert.equal(spaceAfterRemoval(before, c.id, [d, a, b]), b.id)
  assert.equal(spaceAfterRemoval(before, c.id, [d, a]), a.id)
  assert.equal(spaceAfterRemoval(before, a.id, [d, c]), c.id)
  assert.equal(spaceAfterRemoval(before, c.id, [e]), e.id)
  data.lastSpaceId = c.id
  assert.ok(removeSpace(data, c.id))
  assert.equal(data.lastSpaceId, b.id)
  assert.ok(removeSpace(data, a.id))
  assert.equal(data.lastSpaceId, b.id)
  assert.ok(removeSpace(data, b.id))
  assert.equal(data.lastSpaceId, d.id)
  assert.ok(!removeSpace(data, d.id))
})

test('a Space confirmation includes only Favorites about to lose their last Space', () => {
  const data = createWorkspace()
  const [first] = data.spaces
  const fav = openTab(data, 'https://mail.example/', { spaceId: first.id, zone: 'favorites' })
  const closing = (snapshot: typeof data) => departingSpaceItems(snapshot, snapshot.spaces[0])
  assert.ok(!closing(data).includes(fav.id))
  const edit = (snapshot: typeof data) =>
    produce(snapshot, (d) => {
      const tab = tabById(d, fav.id)!
      tab.pages[0].url += 'compose'
    })
  assert.ok(sameSpaceContents(data, edit(data), first.id))
  const isolated = produce(data, (d) => {
    const work = newProfile('Work')
    d.profiles.push(work)
    d.spaces[1].profileId = work.id
  })
  assert.equal(first, isolated.spaces[0])
  assert.equal(data.items, isolated.items)
  assert.ok(closing(isolated).includes(fav.id))
  assert.ok(!sameSpaceContents(data, isolated, first.id))
  assert.ok(!sameSpaceContents(isolated, edit(isolated), first.id))
  const extra = produce(isolated, (d) => {
    openTab(d, 'https://other.example/', { spaceId: first.id, zone: 'favorites' }, '', false)
  })
  assert.ok(!sameSpaceContents(isolated, extra, first.id))
})

test('a Space confirmation covers the original Profile, tree, panes and navigations', () => {
  const data = createWorkspace()
  const spaceId = data.spaces[0].id
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Travel')!
  const pos = { spaceId, zone: 'pinned' as const, folderId }
  const tab = openTab(data, 'https://docs.example/', pos)
  const matches = (other: typeof data) => sameSpaceContents(data, other, spaceId)
  assert.ok(matches(data))
  const next = structuredClone(data)
  const moved = tabById(next, tab.id)!
  moved.pages[0].favicon = 'https://docs.example/icon.png'
  moved.pages[0].title = 'Daily notes'
  next.spaces[0].activeId = null
  assert.ok(matches(next))
  moved.pages[0].url += 'work'
  assert.ok(!matches(next))
  moved.pages[0].url = tab.pages[0].url
  moved.pages.push({ ...moved.pages[0], id: 'second-pane' })
  assert.ok(!matches(next))
  moved.pages.pop()
  next.spaces[0].profileId = 'other'
  assert.ok(!matches(next))
  next.spaces[0].profileId = data.spaces[0].profileId
  assert.ok(matches(next))
  openTab(next, 'https://mail.example/', pos)
  assert.ok(!matches(next))
  assert.ok(
    !matches(
      produce(data, (draft) => {
        draft.spaces.shift()
      }),
    ),
  )
})
