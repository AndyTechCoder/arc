import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { freeze, produce } from 'immer'
import { WorkspaceStore } from '../../src/main/storage'
import { SidebarChunks } from '../../src/main/sidebarChunks'
import { createWorkspace, pageFor, tabFor } from '../../src/shared/workspace'

function many(count = 780) {
  const data = createWorkspace()
  data.archive = Array.from({ length: count }, (_, i) => ({
    id: 'archive-' + i,
    when: i,
    from: { spaceId: data.lastSpaceId, zone: 'today' },
    tab: tabFor(pageFor('https://test.example/' + i, 'Trip 🏖, 待办事项 } ] "\n' + i)),
    reason: 'auto',
    profileId: data.profiles[0].id,
  }))
  return freeze(data, true)
}

test('batched saves keep JSON intact across partial blocks and reuse only immutable rows', () => {
  const chunks = new SidebarChunks()
  for (const n of [0, 1, 127, 128, 129, 512, 777]) {
    const data = many(n)
    const parts = Array.from(chunks.encode(data))
    assert.equal(parts.join(''), JSON.stringify(data))
    if (n >= 512) assert.ok(parts.length >= 4)
    if (n) {
      const modified = produce(data, (d) => {
        d.archive[n - 1].tab.pages[0].title = 'Review 🌆'
        d.archive[0].tab.pages[0].favicon = 'x'.repeat(140_000)
      })
      assert.equal(Array.from(chunks.encode(modified)).join(''), JSON.stringify(modified))
    }
  }
})

function manyTabs(count: number) {
  const data = createWorkspace()
  const space = data.spaces[0]
  for (let i = 0; i < count; i++) {
    const item = tabFor(pageFor('https://test.example/' + i, 'Pocket 🏖, 待办事项 } ] "\n' + i))
    if (i % 10 === 3) item.id = String(i)
    if (i === 100) item.id = 'path " 𝄞 \\'
    data.items[item.id] = item
    space.today.push(item.id)
  }
  return freeze(data, true)
}

test('live sidebar blocks preserve order, nested edits and deletes, and reuse unchanged bytes', () => {
  const chunks = new SidebarChunks()
  const data = manyTabs(2048)
  const encode = (snapshot: typeof data) => {
    const parts = Array.from(chunks.encode(snapshot))
    assert.equal(parts.join(''), JSON.stringify(snapshot))
    return parts.filter((part) => Buffer.isBuffer(part))
  }
  const initial = encode(data)
  assert.ok(initial.length >= 16)
  const after = produce(data, (d) => {
    const ids = d.spaces[0].today
    delete d.items[ids.shift()!]
    const tab = d.items[ids[183]]
    if (tab.kind === 'tab') tab.pages[0].title = 'New title'
    const extra = tabFor(pageFor('https://new.example/'))
    ids.push(extra.id)
    d.items[extra.id] = extra
  })
  const updated = encode(after)
  assert.ok(updated.filter((block) => initial.includes(block)).length >= 11)
  const mutable = structuredClone(after)
  encode(mutable)
  const first = mutable.items[mutable.spaces[0].today[0]]
  if (first.kind === 'tab') first.pages[0].title = 'Unfrozen change'
  encode(mutable)
  chunks.clear()
  assert.equal(
    encode(data).some((block) => initial.includes(block)),
    false,
  )
})

function fixture(t: TestContext, initial = many()) {
  const dir = mkdtempSync(join(tmpdir(), 'arc-store-chunks-'))
  const store = new WorkspaceStore(dir, initial)
  assert.equal(store.flush(), true)
  t.after(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const rename = (value: string) =>
    assert.equal(
      store.commit(store.revision, [{ op: 'replace', path: ['spaces', 0, 'name'], value }]),
      null,
    )
  const pending = () => readdirSync(dir).some((f) => f.endsWith('.writing'))
  const read = () => JSON.parse(readFileSync(join(dir, 'Sidebar.json'), 'utf8'))
  const save = (ms = 425) => t.mock.timers.tick(ms)
  return { store, dir, read, pending, rename, save }
}

async function until(done: () => boolean) {
  const start = performance.now()
  while (!done()) {
    assert.ok(performance.now() - start < 5000, 'Timed out waiting for disk I/O')
    await nextTurn()
  }
}

test('edits during a write queue another complete snapshot without truncating the visible file', async (t) => {
  const { store, read, pending, rename, save } = fixture(t)
  rename('During')
  save()
  assert.ok(pending())
  assert.equal(read().spaces[0].name, 'Personal')
  rename('Latest')
  await until(() => !pending())
  assert.equal(read().spaces[0].name, 'During')
  save()
  assert.ok(pending())
  await until(() => !pending())
  assert.deepEqual(read(), JSON.parse(JSON.stringify(store.data)))
  save(5000)
  assert.equal(pending(), false)
})

test('a quit flush supersedes a partial write, even if the old file handle later completes', async (t) => {
  const { store, read, pending, rename, save } = fixture(t)
  rename('Earlier')
  save()
  assert.ok(pending())
  rename('Newer')
  assert.equal(store.flush(), true)
  assert.equal(pending(), false)
  for (let i = 0; i < 10; i++) await nextTurn()
  save(10000)
  assert.equal(read().spaces[0].name, 'Newer')
  assert.equal(pending(), false)
})

test('a failed background save retries with the latest revision after the volume returns', async (t) => {
  const { store, dir, read, pending, rename, save } = fixture(t)
  const away = dir + '-offline'
  let warnings = 0
  store.onWriteError = () => warnings++
  rename('Offline')
  renameSync(dir, away)
  try {
    writeFileSync(dir, 'unavailable')
    save()
    await until(() => warnings > 0)
  } finally {
    rmSync(dir, { force: true })
    renameSync(away, dir)
  }
  rename('Online')
  save(4999)
  assert.equal(read().spaces[0].name, 'Personal')
  save(1)
  await until(() => !pending())
  assert.equal(warnings, 1)
  assert.equal(read().spaces[0].name, 'Online')
})

test('prepends, evictions and restores reuse unmodified blocks at their new positions', () => {
  const chunks = new SidebarChunks()
  let data = many(800)
  const old = Array.from(chunks.encode(data))
  for (let i = 0; i < 44; i++) {
    const first = { ...data.archive[0], id: 'new-' + i }
    data = produce(data, (draft) => {
      draft.archive = [first, ...data.archive.toSpliced(i === 7 ? 450 : data.archive.length - 1, 1)]
    })
    const written = Array.from(chunks.encode(data))
    assert.equal(written.join(''), JSON.stringify(data))
    assert.ok(written.length <= 12)
    // At least one untouched block should keep its exact byte buffer.
    assert.ok(written.some((part) => Buffer.isBuffer(part) && old.includes(part)))
  }
  chunks.clear()
  const saved = Array.from(chunks.encode(data))
  assert.ok(!saved.some((part) => Buffer.isBuffer(part) && old.includes(part)))
})
test('a large unarchived workspace yields between writes and quit preserves the latest row', async (t) => {
  const { store, read, pending, rename, save } = fixture(t, manyTabs(1200))
  const id = store.data.spaces[0].today[239]
  rename('Old name')
  save()
  assert.ok(pending())
  assert.equal(
    store.commit(store.revision, [
      { op: 'replace', path: ['items', id, 'pages', 0, 'title'], value: 'Vienna' },
    ]),
    null,
  )
  await until(() => !pending())
  assert.notEqual(read().items[id].pages[0].title, 'Vienna')
  save()
  assert.ok(pending())
  rename('New name')
  assert.equal(store.flush(), true)
  await until(() => !pending())
  assert.deepEqual(read(), JSON.parse(JSON.stringify(store.data)))
  assert.equal(read().items[id].pages[0].title, 'Vienna')
})

test('a large list-only archive is written in blocks without changing order, dates or text', () => {
  const data = createWorkspace()
  const writer = new SidebarChunks()
  for (const count of [0, 256, 257, 1024]) {
    data.archiveFolders = Array.from({ length: count }, (_, i) => ({
      id: 'folder-' + i,
      when: count - i,
      profileId: data.profiles[0].id,
      from: { spaceId: data.lastSpaceId, zone: 'pinned' },
      open: false,
      reason: 'closed',
      icon: '🌅',
      name: 'Trip · 旅行 " ' + i,
    }))
    const chunks = [...writer.encode(data)]
    assert.equal(chunks.join(''), JSON.stringify(data))
    assert.ok(chunks.length >= Math.ceil(count / 256))
  }
})
