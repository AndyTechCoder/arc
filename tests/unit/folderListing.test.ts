import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clickFolder,
  listCommandTab,
  listedChildren,
  openFolderPins,
  pruneListings,
  type FolderLayout,
} from '../../src/shared/folderListing'
import {
  createWorkspace,
  makeFolder,
  openTab,
  selectTab,
  tabsIn,
  closeItem,
  moveItems,
} from '../../src/shared/workspace'
import { restoreWindows } from '../../src/main/windowSession'
import { selectRow } from '../../src/shared/sidebarSelection'

function setup() {
  const data = createWorkspace('blank')
  const space = data.spaces[0]
  const pinned = { spaceId: space.id, zone: 'pinned' } as const
  const a = openTab(data, 'https://a.test/', pinned).id
  const folderId = makeFolder(data, pinned, 'Outer')!
  const inner = makeFolder(data, { ...pinned, folderId }, 'Inner')!
  const outer = data.items[folderId]
  if (outer.kind !== 'folder') throw Error('Expected a folder')
  const b = openTab(data, 'https://b.test/', { ...pinned, folderId: inner }).id
  const c = openTab(data, 'https://c.test/', { ...pinned, folderId: inner }).id
  const layout: FolderLayout = { folders: { [folderId]: false, [inner]: false }, collapsed: {} }
  return { a, b, c, outer, inner, space, pinned, data, layout }
}

test('command navigation lists a nested page one level down and preserves both closed ancestors', () => {
  const { a, b, c, outer, inner, space, data, layout } = setup()
  listCommandTab(data, layout, b, space.id)
  assert.deepEqual(layout.folders, { [outer.id]: false, [inner]: false })
  assert.deepEqual(layout.peeked, { [outer.id]: [b] })
  assert.deepEqual(listedChildren(data, outer, layout, a), [b])
  assert.deepEqual(tabsIn(data, space, true, false, layout), [a, b])
  assert.deepEqual(selectRow(data, space, layout, a, { multi: [] }, b, true).multi, [a, outer.id, b])
  listCommandTab(data, layout, b, space.id)
  listCommandTab(data, layout, c, space.id)
  assert.deepEqual(listedChildren(data, outer, layout, c), [b, c])
  clickFolder(data, outer, layout, c)
  assert.deepEqual(listedChildren(data, outer, layout, a), [c])
  clickFolder(data, outer, layout, c)
  assert.equal(layout.folders[outer.id], false)
  clickFolder(data, outer, layout, a)
  assert.deepEqual(listedChildren(data, outer, layout, a), [])
  clickFolder(data, outer, layout, a)
  assert.equal(layout.folders[outer.id], true)
  assert.deepEqual(listedChildren(data, outer, layout, a), [inner])
})

test('moving or closing a tab prunes the extra row without changing the other window', () => {
  const { a, b, c, outer, inner, space, pinned, data, layout } = setup()
  const peer = structuredClone(layout)
  clickFolder(data, outer, layout, a)
  clickFolder(data, outer, layout, b)
  assert.deepEqual(listedChildren(data, outer, layout, a), [b])
  assert.deepEqual(listedChildren(data, outer, peer, a), [])
  selectTab(data, a, space.id)
  listCommandTab(data, layout, c, space.id)
  moveItems(data, [b], pinned)
  pruneListings(data, layout)
  assert.deepEqual(layout.peeked, { [outer.id]: [c] })
  closeItem(data, c, space.id)
  pruneListings(data, layout)
  assert.equal(layout.peeked, undefined)
  assert.deepEqual(layout.folders, { [outer.id]: false, [inner]: false })
})

test('window restoration accepts only genuine, still loaded descendants of folded folders', () => {
  const { a, b, outer, inner, space, data, layout } = setup()
  const frame = { x: 0, y: 0, width: 1100, height: 740 }
  const peeked = { [outer.id]: [a, b, b, inner, 'missing'], removed: [a], [inner]: true }
  const win = { layout: { ...layout, peeked }, frame, spaceId: space.id, selected: {} }
  const restored = restoreWindows([win], data, [frame])
  assert.deepEqual(restored[0].layout.peeked, { [outer.id]: [b] })
  assert.deepEqual(peeked[outer.id], [a, b, b, inner, 'missing'])
})

test('a folder close includes every awake nested pin and excludes sleeping, moved or unrelated tabs', () => {
  const { a, b, c, outer, inner, space, pinned, data, layout } = setup()
  const pins = (current = a) => openFolderPins(data, layout, space.id, outer.id, current)
  assert.deepEqual(pins(), [])
  assert.deepEqual(pins(b), [b, c])
  listCommandTab(data, layout, b, space.id)
  assert.deepEqual(pins(), [b, c])
  assert.deepEqual(openFolderPins(data, layout, 'another-space', outer.id, b), [])
  assert.deepEqual(openFolderPins(data, layout, space.id, inner, a), [])
  layout.folders[outer.id] = true
  assert.deepEqual(pins(b), [])
  layout.folders[outer.id] = false
  closeItem(data, c, space.id)
  assert.deepEqual(pins(), [b])
  moveItems(data, [b], pinned)
  assert.deepEqual(pins(), [])
  assert.deepEqual(pins(b), [])
})
