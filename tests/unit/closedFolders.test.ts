import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import { canReopenFolder, rememberFolder, reopenFolder } from '../../src/shared/closedFolders'
import {
  createWorkspace,
  closeItem,
  combine,
  locate,
  makeFolder,
  moveItems,
  newProfile,
  openTab,
  restore,
  tabById,
  validateWorkspace,
} from '../../src/shared/workspace'

function folderFixture() {
  const data = createWorkspace()
  const space = data.spaces[0],
    spaceId = space.id
  const pinned = { spaceId, zone: 'pinned' as const }
  const parent = makeFolder(data, pinned, 'Projects')!
  const root = makeFolder(data, { ...pinned, folderId: parent }, 'Launch')!
  data.items[root].icon = '🍊'
  const page = (folderId: string, name: string) =>
    openTab(data, 'https://example.org/' + name, { ...pinned, folderId }, name, false).id
  const design = page(root, 'wireframe')
  const research = makeFolder(data, { ...pinned, folderId: root }, 'Research')!
  const split = page(research, 'panels')
  const pane = page(research, 'test')
  assert.ok(
    combine(data, split, pane, 'vertical', false, spaceId, { surface: 'row', kind: 'insert', index: 1 }),
  )
  const empty = makeFolder(data, { ...pinned, folderId: research }, 'Later')!
  const notes = page(root, 'notes')
  const stay = page(parent, 'active')
  const layout = { folders: { [root]: true, [research]: false } }
  const saved = rememberFolder(data, root, spaceId, layout)!
  return { data, spaceId, parent, root, research, design, split, empty, notes, stay, saved, layout }
}

test('a deleted tree returns at its old index before any tab leaves the Archive', () => {
  const { data, spaceId, parent, root, design, research, empty, split, notes, stay, saved, layout } =
    folderFixture()
  validateWorkspace(data)
  assert.deepEqual(saved.expanded, layout.folders)
  assert.doesNotMatch(JSON.stringify(saved), /https:|wireframe|notes|panels/)
  let state = produce(data, (draft) => {
    closeItem(draft, root, spaceId, 'removed')
  })
  validateWorkspace(state)
  assert.deepEqual(
    state.archive.map((entry) => entry.tab.id),
    [design, split, notes],
  )
  const archive = state.archive
  state = produce(state, (draft) => {
    assert.equal(reopenFolder(draft, saved), root)
  })
  validateWorkspace(state)
  assert.equal(state.archive, archive)
  assert.deepEqual(state.items[parent], { ...data.items[parent], children: [root, stay] })
  assert.deepEqual(state.items[root], { ...data.items[root], icon: '🍊', children: [research] })
  assert.deepEqual(state.items[research], { ...data.items[research], children: [empty] })
  assert.deepEqual(state.items[empty], data.items[empty])
  assert.equal(canReopenFolder(state, saved), false)
  for (const id of [design, split, notes]) {
    state = produce(state, (draft) => {
      assert.equal(restore(draft, draft.archive[0].id), id)
    })
    assert.equal(state.spaces[0].activeId, id)
    validateWorkspace(state)
  }
  assert.equal(state.archive.length, 0)
  for (const id of [parent, root, research, empty]) assert.deepEqual(state.items[id], data.items[id])
  assert.equal(tabById(state, split)!.pages.length, 2)
  assert.deepEqual(tabById(state, split)!.pages, tabById(data, split)!.pages)
})

test('recovery respects Profile ownership, moved parent folders and ID collisions', () => {
  const { data, spaceId, root, parent, research, saved } = folderFixture()
  closeItem(data, root, spaceId, 'removed')
  const profile = newProfile('Team')
  data.profiles.push(profile)
  const previous = data.spaces[0].profileId
  data.spaces[0].profileId = profile.id
  assert.equal(reopenFolder(data, saved), undefined)
  assert.equal(data.items[root], undefined)
  data.spaces[0].profileId = previous
  assert.ok(moveItems(data, [parent], { spaceId: data.spaces[1].id, zone: 'pinned' }))
  const record = structuredClone(saved)
  record.folders[1].id = parent
  assert.equal(reopenFolder(data, record), undefined)
  assert.equal(data.items[root], undefined)
  assert.equal(reopenFolder(data, saved), root)
  assert.equal(locate(data, root)?.folderId, undefined)
  assert.equal(locate(data, research)?.spaceId, spaceId)
  assert.equal(locate(data, parent)?.spaceId, data.spaces[1].id)
  validateWorkspace(data)
})

test('empty folders return without an Archive row and Live Folders stay on their own recovery path', () => {
  const { data, spaceId, empty, research } = folderFixture()
  const record = rememberFolder(data, empty, spaceId, { folders: {} })!
  closeItem(data, empty, spaceId, 'removed')
  assert.equal(data.archive.length, 0)
  assert.equal(reopenFolder(data, record), empty)
  assert.equal(locate(data, empty)?.folderId, research)
  const folder = data.items[empty]
  assert.ok(folder.kind === 'folder')
  folder.github = { login: 'review', authors: false, reviews: true }
  assert.equal(rememberFolder(data, empty, spaceId, { folders: {} }), undefined)
  validateWorkspace(data)
})
