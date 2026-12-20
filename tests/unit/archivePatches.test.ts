import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatches, enablePatches, freeze, produce, produceWithPatches } from 'immer'
import { applyWorkspacePatches, archivePatches, readArchive } from '../../src/shared/archivePatches'
import type { Workspace } from '../../src/shared/types'
import {
  MAX_ARCHIVE,
  archiveTab,
  closeItem,
  combine,
  createWorkspace,
  openTab,
  pageFor,
  removeDocument,
  restore,
  tabFor,
  validateWorkspace,
} from '../../src/shared/workspace'
import { WorkspaceStore } from '../../src/main/storage'

enablePatches()

function fixture(count = 5) {
  const data = createWorkspace()
  const from = { spaceId: data.lastSpaceId, zone: 'today' as const }
  const tab = openTab(data, 'https://new.example/', from)
  const icon = 'data:image/png;base64,' + 'f'.repeat(850)
  data.archive = Array.from({ length: count }, (_, i) => ({
    id: 'entry-' + i,
    when: Date.now() - i,
    profileId: data.profiles[0].id,
    from,
    tab: tabFor(pageFor('https://archive.example/' + i, 'Old ' + i, icon)),
    reason: 'closed' as const,
  }))
  return { data: freeze(data, true), from, tab }
}

function roundTrip(data: Workspace, edit: (d: Workspace) => void) {
  const [next, changes, undo] = produceWithPatches(data, edit)
  const edits = archivePatches(data, next, changes)
  const inverse = archivePatches(next, data, undo)
  const main = new WorkspaceStore(undefined, data)
  assert.equal(main.commit(0, structuredClone(edits)), null)
  assert.deepEqual(main.data, validateWorkspace(next))
  const other = applyWorkspacePatches(data, structuredClone(edits))
  assert.deepEqual(other, next)
  // Undo runs inside a BrowserState transaction. It must produce local
  // paths or it would send the entire sidebar to all the other windows.
  const [reverted, out] = produceWithPatches({ data: next }, (state) => {
    state.data = applyWorkspacePatches(state.data, inverse)
  })
  assert.deepEqual(reverted.data, data)
  assert.ok(out.every((change) => change.path.length > 1))
  assert.deepEqual(applyWorkspacePatches(reverted.data, edits), next)
  return { next, edits, inverse, other }
}

test('one close at capacity sends the new row and evicts only the oldest', () => {
  const { data, tab, from } = fixture(MAX_ARCHIVE)
  const { next, edits, other } = roundTrip(data, (d) => {
    closeItem(d, tab.id, from.spaceId)
  })
  assert.equal(next.archive.length, MAX_ARCHIVE)
  assert.equal(next.archive[0].tab.id, tab.id)
  assert.equal(other.archive[1], data.archive[0])
  assert.equal(other.archive.at(-1), data.archive.at(-2))
  assert.deepEqual(
    edits.filter((p) => p.path[0] === 'archive').map((p) => [p.op, p.path[1]]),
    [
      ['remove', MAX_ARCHIVE - 1],
      ['add', 0],
    ],
  )
  assert.ok(JSON.stringify(edits).length < 2048)
  const { edits: restoreEdit } = roundTrip(next, (d) => {
    assert.equal(restore(d, 'entry-873', undefined, 'library'), data.archive[873].tab.id)
  })
  assert.ok(JSON.stringify(restoreEdit).length < 3072)
})

test('a batch of restores, insertions, and deletions stays in file order in every window', () => {
  const { data, from } = fixture(45)
  const { next, edits } = roundTrip(data, (d) => {
    for (const id of [12, 4, 9]) assert.ok(restore(d, 'entry-' + id))
    for (let i = 0; i < 3; i++)
      archiveTab(d, tabFor(pageFor('https://batch.example/' + i)), from, 'auto')
    d.archive = readArchive(d).filter((entry) => entry.id !== 'entry-10')
  })
  assert.equal(next.archive.length, 44)
  assert.equal(edits.filter((p) => p.path[0] === 'archive').length, 7)
  assert.deepEqual(applyPatches(data, structuredClone(edits)), next)
  assert.equal(next.archive[0].tab.pages[0].url, 'https://batch.example/2')
})

test('undoing a close still removes the right entry after automatic archiving', () => {
  for (const count of [0, 3]) {
    const { data, tab, from } = fixture(count)
    const { next, inverse } = roundTrip(data, (d) => {
      closeItem(d, tab.id, from.spaceId)
    })
    const later = produce(next, (d) => {
      archiveTab(d, tabFor(pageFor('https://auto.example/')), from, 'auto')
    })
    const undone = applyWorkspacePatches(later, inverse)
    assert.deepEqual(undone.archive, [later.archive[0], ...data.archive])
    assert.deepEqual(undone.items, data.items)
  }
})

test('deleting a document keeps the remaining archived pane and an intact undo copy', () => {
  const { data, from, tab } = fixture()
  const old = produce(data, (d) => {
    d.docs.example = {
      id: 'example',
      type: 'note',
      title: 'Book',
      body: 'Text',
      updated: 1,
      profileId: d.profiles[0].id,
    }
    const note = openTab(d, 'arc://note/example', from)
    combine(d, tab.id, note.id, 'horizontal', false, from.spaceId)
    closeItem(d, tab.id, from.spaceId)
  })
  const { next } = roundTrip(old, (d) => removeDocument(d, 'example'))
  assert.equal(old.archive[0].tab.pages.length, 2)
  assert.equal(next.archive[0].tab.pages.length, 1)
  assert.deepEqual(next.archive[0].tab.weights, [1])
  assert.equal(next.archive[1], old.archive[1])
})

test('nested edits and reorders retain Immer semantics', () => {
  const { data } = fixture()
  roundTrip(data, (d) => {
    d.archive[1].tab.name = 'Museum'
  })
  roundTrip(data, (d) => {
    d.archive = readArchive(d).toReversed()
  })
  assert.throws(() => applyWorkspacePatches(data, [{ op: 'remove', path: ['archive', -1] }]))
})
