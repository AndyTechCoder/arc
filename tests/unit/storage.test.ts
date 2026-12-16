import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LibraryDB, WorkspaceStore } from '../../src/main/storage'

test('serializes revisions and recovers the last good sidebar on corruption', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  try {
    const store = new WorkspaceStore(dir)
    const rename = [{ op: 'replace' as const, path: ['spaces', 0, 'name'], value: 'Studio' }]
    assert.equal(store.commit(0, rename), null)
    assert.equal(store.commit(0, rename)?.revision, 1)
    store.flush()
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, 'Studio')
    writeFileSync(join(dir, 'Sidebar.json'), '{')
    const recovered = new WorkspaceStore(dir)
    assert.equal(recovered.recovered, true)
    assert.equal(recovered.data.spaces[0].name, 'Studio')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('history uses isolated profiles, parameterized lookup and stable visit counts', () => {
  const db = new LibraryDB()
  const item = { url: 'https://test.org/page', title: 'Today' }
  db.visit('work', item)
  db.visit('work', item)
  db.visit('work', { ...item, title: 'Changed' }, false)
  db.visit('fun', item)
  assert.equal(db.history('work', 'changed org')[0].visits, 2)
  assert.equal(db.history('work', '%_').length, 0)
  db.removeHistory('work')
  assert.equal(db.history('work').length, 0)
  assert.equal(db.history('fun').length, 1)
  db.close()
})

test('rejects invalid revisions without exposing partial state or advancing the clock', () => {
  const store = new WorkspaceStore()
  const snapshot = store.snapshot()
  const invalid = store.commit(0, [
    { op: 'replace', path: ['spaces', 0, 'name'], value: 'Never applied' },
    { op: 'replace', path: ['spaces', 0, 'activeId'], value: 'missing' },
  ])
  assert.ok(invalid && 'rejected' in invalid)
  assert.deepEqual(store.snapshot(), snapshot)
  const tab = store.data.spaces[0].activeId!
  const split = store.commit(0, [{ op: 'replace', path: ['items', tab, 'weights'], value: [Infinity] }])
  assert.ok(split && 'rejected' in split)
  assert.deepEqual(store.snapshot(), snapshot)
  assert.equal(store.commit(0, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Applied' }]), null)
  assert.equal(store.data.spaces[0].name, 'Applied')
})

test('a failed atomic save preserves the previous file and retries the dirty workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  try {
    const store = new WorkspaceStore(dir)
    assert.equal(store.flush(), true)
    const original = store.data.spaces[0].name
    store.commit(0, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Updates' }])
    const blocker = join(dir, 'Sidebar.json.writing')
    mkdirSync(blocker)
    let warnings = 0
    store.onWriteError = () => {
      warnings++
    }
    assert.equal(store.flush(), false)
    assert.equal(store.flush(), false)
    assert.equal(warnings, 1)
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, original)
    rmSync(blocker, { recursive: true })
    assert.equal(store.flush(), true)
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, 'Updates')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
