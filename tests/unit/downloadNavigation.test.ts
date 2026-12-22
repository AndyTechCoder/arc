import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatches, enablePatches, produce, produceWithPatches, type Patch } from 'immer'
import { retireNavigation } from '../../src/shared/downloadNavigation'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import type { Workspace } from '../../src/shared/types'

enablePatches()

function scenario() {
  let data = createWorkspace()
  const dest = { spaceId: data.spaces[0].id, zone: 'today' as const }
  const edits: { label: string; undo: Patch[]; redo: Patch[] }[] = []
  function add(path: string, focus = true) {
    let id = ''
    const [next, redo, undo] = produceWithPatches(data, (draft) => {
      id = openTab(draft, 'https://docs.example/' + path, dest, '', focus).id
    })
    edits.push({ label: 'New Tab', undo, redo })
    data = next
    return id
  }
  const first = add('before')
  const download = add('file')
  const other = add('another', false)
  const last = add('after')
  const remove = (w: Workspace) =>
    produce(w, (d) => {
      const space = d.spaces[0]
      space.today = space.today.filter((v) => v !== download)
      if (space.activeId === download) space.activeId = first
      delete d.items[download]
    })
  return { data, edits, first, download, other, last, remove }
}

test('removing a temporary download step rebases later Undo and Redo positions without losing tabs', () => {
  const { data, edits, first, download, other, last, remove } = scenario()
  retireNavigation(edits, data.spaces, download, first, 'undo')
  assert.equal(edits.length, 3)
  let current = remove(data)
  const original = current
  current = applyPatches(current, edits[2].undo)
  assert.deepEqual(current.spaces[0].today, [other, first])
  assert.equal(current.spaces[0].activeId, first)
  current = applyPatches(current, edits[1].undo)
  assert.deepEqual(current.spaces[0].today, [first])
  current = applyPatches(current, edits[1].redo)
  current = applyPatches(current, edits[2].redo)
  assert.deepEqual(current, original)
  assert.equal(current.spaces[0].activeId, last)
  assert.equal(current.items[download], undefined)
})

test('a late attachment after Undo leaves the real edit on the Redo stack', () => {
  const { data, edits, first, download, remove } = scenario()
  const future = [edits.pop()!]
  const rolled = applyPatches(data, future[0].undo)
  retireNavigation(edits, rolled.spaces, download, first, 'undo')
  retireNavigation(future, rolled.spaces, download, first, 'redo')
  assert.deepEqual(applyPatches(remove(rolled), future[0].redo), remove(data))
  assert.equal(edits.length, 2)
  assert.equal(future.length, 1)
})
