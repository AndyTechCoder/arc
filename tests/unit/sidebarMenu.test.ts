import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sidebarMenu, archiveRange } from '../../src/shared/sidebarMenu'
import {
  activePage,
  changeFavoriteProfile,
  closeItem,
  combine,
  createWorkspace,
  duplicate,
  makeFolder,
  moveItems,
  newProfile,
  openTab,
  tabById,
  titleOf,
  togglePin,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  collectLinks,
  collectionHTML,
  collectionLink,
  linksIn,
  readCollection,
} from '../../src/shared/sharing'
import { asAddress, SHARE_PREFIX } from '../../src/shared/urls'
import { importInto } from '../../src/shared/transfer'

test('menu sections, alternate rows and disabled actions follow selection and pin state', () => {
  const d = createWorkspace()
  const spaceId = d.spaces[0].id
  const a = openTab(d, 'https://a.example/', { spaceId, zone: 'today' })
  const b = openTab(d, 'https://b.example/', { spaceId, zone: 'today' })
  const menu = (id = a.id, current = a.id, option = false) =>
    sidebarMenu(d, { id, current, spaceId, ids: [id], option, playing: new Set() })
  assert.deepEqual(
    menu().map((e) => e.label ?? '|'),
    [
      'Copy Link',
      'Share',
      '|',
      'Change Icon…',
      'Rename…',
      'Mute',
      'Customize Page…',
      '|',
      'Add Split View',
      'Duplicate',
      'Move to',
      '|',
      'Archive Tab',
      'Archive Tabs Below',
    ],
  )
  assert.equal(menu().at(-1)?.disabled, true)
  assert.equal(menu().find((e) => e.id === 'mute')?.disabled, true)
  assert.equal(
    menu(a.id, b.id).some((e) => e.id === 'boost'),
    false,
  )
  assert.deepEqual(
    menu(a.id, a.id, true)
      .slice(-2)
      .map((e) => e.label),
    ['Archive Other Tabs', 'Archive Tabs Above'],
  )
  const move = menu().find((e) => e.label === 'Move to')?.submenu
  assert.equal(move?.[0].checked, true)
  assert.equal(move?.at(-1)?.label, 'New Space…')
  togglePin(d, a.id, spaceId)
  assert.equal(menu().at(-1)?.label, 'Remove Pin')
  assert.equal(menu().find((e) => e.label === 'Edit Pinned Page')?.submenu?.[0].disabled, true)
  activePage(a).url = 'https://a.example/other'
  assert.equal(menu().find((e) => e.label === 'Edit Pinned Page')?.submenu?.[0].disabled, false)
  moveItems(d, [a.id], { spaceId, zone: 'favorites' })
  assert.deepEqual(
    menu()
      .slice(-2)
      .map((e) => e.label),
    ['Close Tab', 'Remove Favorite'],
  )
  const other = newProfile('Home')
  d.profiles.push(other)
  assert.equal(changeFavoriteProfile(d, a.id, other.id), true)
  assert.deepEqual(d.profiles[0].favorites, [])
  assert.deepEqual(other.favorites, [a.id])
  assert.equal(changeFavoriteProfile(d, a.id, d.profiles[0].id), true)
  closeItem(d, a.id, spaceId, 'removed')
  assert.equal(d.archive.length, 0)
  assert.equal(d.items[a.id], undefined)
  validateWorkspace(d)
})

test('sidebar range actions use the outer edges of a discontinuous selection', () => {
  const rows = ['a', 'b', 'c', 'd', 'e']
  assert.deepEqual(archiveRange(rows, ['d', 'b'], 'others'), ['a', 'c', 'e'])
  assert.deepEqual(archiveRange(rows, ['d', 'b'], 'above'), ['a'])
  assert.deepEqual(archiveRange(rows, ['d', 'b'], 'below'), ['e'])
  assert.deepEqual(archiveRange(rows, ['z'], 'below'), [])
})

test('folders, customized split names, pane menus and exact duplicate placement', () => {
  const d = createWorkspace('blank')
  const spaceId = d.spaces[0].id
  const folder = makeFolder(d, { spaceId, zone: 'pinned' }, 'Rome')!
  const a = openTab(d, 'https://garden.example/', { spaceId, zone: 'today' }, 'Garden')
  const b = openTab(d, 'https://city.example/', { spaceId, zone: 'today' }, 'City')
  combine(d, a.id, b.id, 'vertical', false, spaceId)
  moveItems(d, [a.id], { spaceId, zone: 'pinned', folderId: folder })
  a.icon = '🏡'
  a.weights = [0.72, 0.28]
  const c = duplicate(d, a.id)!
  assert.deepEqual(d.items[folder].kind === 'folder' && d.items[folder].children, [a.id, c])
  assert.equal(d.spaces[0].activeId, a.id)
  const copy = tabById(d, c)!
  assert.equal(copy.activePage, copy.pages[0].id)
  assert.deepEqual(copy.weights, a.weights)
  assert.equal(copy.axis, 'vertical')
  assert.equal(copy.sleeping, true)
  assert.equal(titleOf(copy), '2 Tabs')
  const menu = sidebarMenu(d, { id: c, ids: [c], spaceId, playing: new Set([copy.pages[1].id]) })
  assert.equal(menu[4].label, 'Convert to Horizontal Split View')
  assert.equal(
    menu.find((e) => e.label === 'Garden')?.submenu?.find((e) => e.label === 'Mute')?.disabled,
    true,
  )
  assert.equal(
    menu.find((e) => e.label === 'City')?.submenu?.find((e) => e.label === 'Mute')?.disabled,
    false,
  )
  assert.ok(menu.some((e) => e.label === 'Reset Name and Icon'))
  validateWorkspace(d)
})

test('a shared folder keeps nested split links but drops live page state and never includes internal documents', () => {
  const d = createWorkspace('blank')
  const spaceId = d.spaces[0].id
  const folder = makeFolder(d, { spaceId, zone: 'pinned' }, 'Trip 🗺')!
  const child = makeFolder(d, { spaceId, zone: 'pinned', folderId: folder }, 'Reservations')!
  const a = openTab(
    d,
    'https://garden.example/item?utm_medium=test&keep=1',
    { spaceId, zone: 'today' },
    '<iframe src=x>',
  )
  const b = openTab(d, 'https://city.example/', { spaceId, zone: 'today' }, 'City')
  combine(d, a.id, b.id, 'vertical', false, spaceId)
  moveItems(d, [a.id], { spaceId, zone: 'pinned', folderId: child })
  a.pages[0].url = 'https://private.example/payment'
  a.pages[0].title = 'Password'
  openTab(d, 'arc://shortcuts', { spaceId, zone: 'pinned', folderId: folder })
  const group = collectLinks(d, [folder])
  const url = collectionLink(group)!
  assert.equal(asAddress(url), url)
  const read = readCollection(url)!
  assert.equal(read.name, 'Trip 🗺')
  assert.deepEqual(
    linksIn(read.items).map((p) => p.url),
    ['https://garden.example/item?keep=1', 'https://city.example/'],
  )
  const html = collectionHTML(read)
  assert.doesNotMatch(html, /<iframe|<script|private\.example|Password|arc:\/\/|utm_medium/)
  assert.match(html, /&lt;iframe/)
  const importer = importInto(d, spaceId)
  const copy = importer.add(read.items[0], 'pinned')!
  const groupCopy = d.items[copy]
  assert.ok(groupCopy.kind === 'folder')
  const nested = d.items[groupCopy.children[0]]
  assert.ok(nested.kind === 'folder')
  const split = tabById(d, nested.children[0])!
  assert.equal(split.sleeping, true)
  assert.equal(split.axis, 'vertical')
  assert.equal(split.pages.length, 2)
  assert.notEqual(split.pages[0].id, a.pages[0].id)
  validateWorkspace(d)
})

test('untrusted collections never create executable or privileged pages', () => {
  const encode = (items: unknown) =>
    SHARE_PREFIX +
    Buffer.from(JSON.stringify({ kind: 'Folder', name: 'Sample', items })).toString('base64url')
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,<h1>',
    'file:///tmp/example',
    'arc://settings',
    'https://user:pass@site.test/',
  ])
    assert.equal(readCollection(encode([{ type: 'tab', pages: [{ url }] }])), undefined)
  assert.equal(readCollection(encode([])), undefined)
  assert.equal(
    readCollection(encode([{ type: 'tab', pages: Array(5).fill({ url: 'https://test.test/' }) }])),
    undefined,
  )
  assert.equal(readCollection(SHARE_PREFIX + 'A'.repeat(70000)), undefined)
  const clean = readCollection(
    encode([
      {
        type: 'tab',
        id: 'evil',
        pages: [{ url: 'https://test.test/', favicon: 'file:///x', id: 'old' }],
      },
    ]),
  )!
  assert.deepEqual(linksIn(clean.items), [{ url: 'https://test.test/', title: 'test.test' }])
})

test('Copy PR number appears for one recognized GitHub pull and skips other links and multiple selections', () => {
  const d = createWorkspace()
  const spaceId = d.spaces[0].id
  const root = 'https://github.com/rome-travel/maps/pull/'
  const a = openTab(d, root + '51/files#diff', { spaceId, zone: 'today' })
  const b = openTab(d, root + '52', { spaceId, zone: 'today' })
  const menu = (ids = [a.id]) =>
    sidebarMenu(d, { id: a.id, current: a.id, spaceId, ids, playing: new Set() })
  assert.deepEqual(
    menu()
      .slice(0, 3)
      .map((entry) => entry.label),
    ['Copy Link', 'Copy PR #51', 'Share'],
  )
  assert.equal(
    menu([a.id, b.id]).some((entry) => entry.id === 'copyPullNumber'),
    false,
  )
  for (const url of [
    root,
    root + '51/edit',
    root.replace('github.com', 'example.org') + '1',
    root.replace('pull/', 'issues/') + '29',
  ]) {
    a.pages[0].url = url
    assert.equal(
      menu().some((entry) => entry.id === 'copyPullNumber'),
      false,
    )
  }
})
