import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { produceWithPatches } from 'immer'
import { WorkspaceStore } from '../../src/main/storage'
import { SyncEngine, localFile, type Hooks } from '../../src/main/sync/engine'
import { newSecret } from '../../src/main/sync/seal'
import { inspectFolder } from '../../src/main/sync/folder'
import { project } from '../../src/main/sync/sidebar'
import {
  autoArchive,
  closeItem,
  openTab,
  restore,
  tabById,
  togglePin,
  validateWorkspace,
} from '../../src/shared/workspace'
import type { Workspace } from '../../src/shared/types'

function device(root: string, name: string) {
  const home = join(root, name)
  const store = new WorkspaceStore(home)
  const loaded = new Set<string>()
  const announcements: number[] = []
  const hooks: Hooks = {
    home,
    store,
    loaded: (ids) => ({ ids: ids.filter((id) => loaded.has(id)), peeks: [] }),
    publish: (revision) => announcements.push(revision),
    confirm: async () => false,
  }
  function edit(change: (data: Workspace) => void) {
    const [, patches] = produceWithPatches(store.data, change)
    assert.equal(store.commit(store.revision, patches), null)
    assert.equal(store.flush(), true)
  }
  return { store, hooks, edit, loaded, announcements, home }
}
async function pair(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'arc-sync-engine-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cloud = join(root, 'cloud')
  mkdirSync(cloud)
  const a = device(root, 'a'),
    b = device(root, 'b')
  const key = newSecret()
  const dest = await inspectFolder(cloud)
  a.edit((data) => {
    data.onboarded = true
    openTab(
      data,
      'https://www.example.org/page',
      { spaceId: data.spaces[0].id, zone: 'today' },
      'Computer A',
    )
  })
  b.edit((data) => {
    data.onboarded = true
  })
  const first = await SyncEngine.create(a.hooks, dest.folder, key)
  const second = await SyncEngine.join(b.hooks, dest.folder, key)
  assert.ok((await second.run()).changed)
  await first.run()
  assert.equal(first.stats()?.devices, 2)
  assert.equal(second.stats()?.devices, 2)
  assert.deepEqual(project(b.store.data), project(a.store.data))
  return { root, b, a, key, first, second }
}
test('two sidebar stores exchange changes and settle without changing revision on every poll', async (t) => {
  const { a, b, first, second, key } = await pair(t)
  const shared = a.store.data.spaces[0].id
  assert.equal(b.store.data.spaces[0].id, shared)
  assert.notEqual(b.store.data.profiles[0].id, a.store.data.profiles[0].id)
  a.edit((data) => {
    data.spaces[0].name = 'Illustration'
  })
  b.edit((data) => {
    openTab(data, 'https://www.example.org/second', { spaceId: shared, zone: 'pinned' }, 'Computer B')
  })
  await Promise.all([first.run(), second.run()])
  for (let i = 0; i < 3; i++) {
    await first.run()
    await second.run()
  }
  assert.deepEqual(project(a.store.data), project(b.store.data))
  assert.equal(b.store.data.spaces[0].name, 'Illustration')
  assert.equal(first.stats()?.tabs, 2)
  const revisions = [a.store.revision, b.store.revision]
  const sent = a.announcements.length + b.announcements.length
  assert.equal((await first.run(true)).changed, false)
  assert.equal((await second.run(true)).changed, false)
  assert.deepEqual([a.store.revision, b.store.revision], revisions)
  assert.equal(a.announcements.length + b.announcements.length, sent)
  const file = localFile(b.home, second.identity.writer)
  assert.equal(readFileSync(file).includes('example.org'), false)
  await assert.rejects(SyncEngine.resume(b.hooks, second.identity, newSecret()))
  const resumed = await SyncEngine.resume(b.hooks, second.identity, key)
  assert.equal((await resumed.run(true)).changed, false)
})
test('offline work on a closed device comes back, including the other side’s changes and deletions', async (t) => {
  const { a, b, first, second, key, root } = await pair(t)
  const id = a.store.data.spaces[0].today[0]
  const old = second.identity
  second.close()
  b.edit((data) => {
    data.spaces[1].name = 'Offline change'
    openTab(data, 'https://later.example/', { spaceId: data.spaces[1].id, zone: 'pinned' }, 'For later')
  })
  a.edit((data) => {
    closeItem(data, id, data.spaces[0].id)
  })
  await first.run()
  const restored = device(root, 'b')
  const linked = await SyncEngine.resume(restored.hooks, old, key)
  await linked.run()
  await first.run()
  assert.equal(tabById(restored.store.data, id), undefined)
  assert.equal(a.store.data.spaces[1].name, 'Offline change')
  assert.equal(first.stats()?.tabs, 1)
  assert.deepEqual(project(restored.store.data), project(a.store.data))
})
test('a changed tab waits for the local user, preserves a veto and records a recovery point on acceptance', async (t) => {
  const { a, b, first, second } = await pair(t)
  const id = a.store.data.spaces[0].today[0]
  const local = tabById(b.store.data, id)!.pages[0]
  b.loaded.add(local.id)
  a.edit((data) => {
    tabById(data, id)!.pages[0].url = 'https://new.example/'
  })
  await first.run()
  const revision = b.store.revision
  const { review } = await second.run()
  assert.deepEqual(review?.ids, [local.id])
  assert.equal((await second.run(true, review?.token)).waiting, 1)
  assert.equal(b.store.revision, revision)
  assert.equal(tabById(b.store.data, id)!.pages[0].id, local.id)
  b.hooks.confirm = async (ids) => ids.includes(local.id)
  a.edit((data) => {
    data.spaces[1].name = 'New edit after review'
  })
  await first.run()
  const updated = await second.run(true, review?.token)
  assert.equal(updated.waiting, 1)
  assert.notEqual(updated.review?.token, review?.token)
  assert.equal(b.store.revision, revision)
  assert.equal((await second.run(true, updated.review?.token)).waiting, 0)
  assert.equal(tabById(b.store.data, id)!.pages[0].url, 'https://new.example/')
  assert.notEqual(tabById(b.store.data, id)!.pages[0].id, local.id)
  const copy = b.store.backups!.list().find((e) => e.reason === 'sync')!
  const previous = b.store.backups!.resolve(copy.id, b.store.data)
  assert.equal(tabById(previous, id)?.pages[0].url, local.url)
})
test('interrupted or unauthenticated folder updates never overwrite a good sidebar', async (t) => {
  const { a, b, first, second } = await pair(t)
  const original = JSON.stringify(a.store.data)
  const remoteFile = join(second.identity.folder, 'device-' + second.identity.writer + '.arc')
  const remote = readFileSync(remoteFile)
  writeFileSync(remoteFile, remote.subarray(0, 35))
  await assert.rejects(first.run(true))
  assert.equal(JSON.stringify(a.store.data), original)
  writeFileSync(remoteFile, remote)
  const folder = first.identity.folder
  renameSync(folder, folder + '-offline')
  a.edit((data) => {
    data.spaces[0].name = 'Still available locally'
  })
  await assert.rejects(first.run(true))
  renameSync(folder + '-offline', folder)
  await first.run()
  await second.run()
  assert.equal(b.store.data.spaces[0].name, 'Still available locally')
  validateWorkspace(b.store.data)
})

test('a stale preview cannot authorize an unreviewed join or a write to the folder', async (t) => {
  const { first, root, key } = await pair(t)
  const next = device(root, 'c')
  const attempt = await SyncEngine.join(next.hooks, first.identity.folder, key)
  const before = JSON.stringify(next.store.data)
  await assert.rejects(
    attempt.run(true, undefined, { group: first.identity.group, stamp: 'stale' }),
    /changed after the preview/,
  )
  assert.equal(JSON.stringify(next.store.data), before)
  assert.equal(next.announcements.length, 0)
  assert.equal(attempt.stats(), undefined)
  await first.run(true)
  assert.equal(first.stats()?.devices, 2)
  attempt.close()
})

for (const publishClose of [true, false])
  test(
    'restored Today tabs keep a full archive interval on an idle computer ' +
      (publishClose ? 'after a missed close' : 'between syncs'),
    async (t) => {
      const { a, b, first, second } = await pair(t)
      const spaceId = a.store.data.spaces[0].id
      const active = a.store.data.spaces[0].today[0]
      const stale = Date.now() - 8 * 86_400_000
      a.edit((d) => {
        for (let i = 0; i < 12; i++)
          openTab(d, 'https://example.org/travel/' + i, { spaceId, zone: 'today' }, 'Journey ' + i)
      })
      await first.run()
      await second.run()
      for (const device of [a, b])
        device.edit((d) => {
          d.profiles[0].archiveHours = 168
          d.spaces[0].activeId = active
          for (const id of d.spaces[0].today) if (id !== active) tabById(d, id)!.lastActive = stale
        })
      const before = b.store.data.spaces[0].today.filter((id) => id !== active)
      const documents = before.map((id) => tabById(b.store.data, id)!.activePage)
      a.edit((d) => {
        assert.equal(autoArchive(d, Date.now(), new Set()).length, before.length)
      })
      if (publishClose) await first.run()
      const localArchiveIds = a.store.data.archive.map((t) => t.id)
      a.edit((d) => {
        for (const entry of [...d.archive]) {
          assert.ok(restore(d, entry.id))
        }
        d.spaces[0].activeId = active
      })
      await first.run()
      const transfer = JSON.stringify(project(a.store.data))
      for (const id of localArchiveIds) assert.equal(transfer.includes(id), false)
      assert.deepEqual(project(a.store.data), project(b.store.data))
      // B was idle throughout. The IDs, URLs, names and order are exactly
      // the same, but these rows represent newer editions of those tabs.
      await second.run()
      assert.deepEqual(
        before.map((id) => tabById(b.store.data, id)?.activePage),
        documents,
      )
      const receipt = tabById(b.store.data, before[0])!.receivedAt!
      assert.ok(Number.isFinite(receipt))
      assert.equal(tabById(b.store.data, before[0])!.lastActive, stale)
      assert.equal(tabById(b.store.data, active)!.receivedAt, undefined)
      assert.ok(!JSON.stringify(project(b.store.data)).includes('receivedAt'))
      b.edit((d) => {
        assert.deepEqual(autoArchive(d, receipt + 7 * 86_400_000 - 1, new Set()), [])
      })
      await second.run()
      await first.run()
      assert.deepEqual(a.store.data.spaces[0].today, b.store.data.spaces[0].today)
      assert.equal(a.store.data.spaces[0].today.length, 13)
      assert.equal(a.store.data.archive.length, 0)
      assert.equal(b.store.data.archive.length, 0)
      assert.equal((await first.run(true)).changed, false)
      assert.equal((await second.run(true)).changed, false)
      assert.equal(tabById(b.store.data, before[0])!.receivedAt, receipt)
      b.edit((d) => {
        assert.equal(autoArchive(d, receipt + 7 * 86_400_000, new Set()).length, before.length)
      })
    },
  )

for (const mode of ['auto', 'closed', 'auto-first'] as const)
  test(
    'an offline Today tab competes with a restore, edit and pin on another computer (' + mode + ')',
    async (t) => {
      const { a, b, first, second } = await pair(t)
      const spaceId = a.store.data.spaces[0].id
      const active = a.store.data.spaces[0].today[0]
      a.edit((d) => {
        for (const key of ['restored', 'renamed', 'pinned', 'idle'])
          openTab(d, 'https://example.org/' + key, { spaceId, zone: 'today' }, key)
        d.spaces[0].activeId = active
      })
      await first.run()
      await second.run()
      const originalPins = b.store.data.spaces[0].pinned
      const [idle, pinned, renamed, restored] = a.store.data.spaces[0].today
      // An unrelated edit on B puts its clock ahead. A has not seen it.
      b.edit((d) => {
        d.spaces[0].name = 'New name'
        d.spaces[0].activeId = active
        for (const id of [idle, pinned, renamed, restored]) tabById(d, id)!.lastActive = 1
      })
      await second.run()
      b.edit((d) => {
        if (mode === 'closed') {
          for (const id of [idle, pinned, renamed, restored]) closeItem(d, id, spaceId)
        } else assert.equal(autoArchive(d, Date.now(), new Set()).length, 4)
      })
      const entry = b.store.data.archive.find((e) => e.tab.id === renamed)!
      if (mode === 'auto-first') await second.run()
      a.edit((d) => {
        closeItem(d, restored, spaceId)
        assert.equal(restore(d, d.archive[0].id), restored)
        tabById(d, renamed)!.name = 'Design'
        assert.ok(togglePin(d, pinned, spaceId))
        d.spaces[0].activeId = active
      })
      await first.run()
      await second.run()
      await first.run()
      assert.deepEqual(project(b.store.data), project(a.store.data))
      assert.equal((await second.run(true)).changed, false)
      assert.equal((await first.run(true)).changed, false)
      assert.equal(b.store.data.spaces[0].name, 'New name')
      assert.equal(b.store.data.archive.length, 4)
      assert.equal(tabById(b.store.data, idle), undefined)
      if (mode === 'closed') {
        for (const id of [pinned, renamed, restored]) assert.equal(tabById(b.store.data, id), undefined)
        return
      }
      assert.ok(tabById(b.store.data, restored))
      assert.equal(tabById(b.store.data, renamed)?.name, 'Design')
      assert.deepEqual(b.store.data.spaces[0].pinned, [...originalPins, pinned])
      b.edit((d) => {
        const copy = restore(d, entry.id)
        assert.ok(copy && copy !== renamed)
        const tab = tabById(d, copy)!
        assert.equal(tab.activePage, entry.tab.activePage)
        assert.notEqual(tab.activePage, tabById(d, renamed)?.activePage)
        assert.equal(tab.pages[0].title, 'renamed')
        assert.equal(tabById(d, renamed)?.name, 'Design')
        validateWorkspace(d)
      })
    },
  )

test('a replaced Peek invalidates review even without a loaded parent and never enters the sidebar', async (t) => {
  const { a, b, first, second } = await pair(t)
  const id = a.store.data.spaces[0].today[0]
  a.edit((data) => {
    closeItem(data, id, data.spaces[0].id)
  })
  await first.run()
  let preview = 'local-preview-1'
  b.hooks.loaded = (_ids, parents) => ({ ids: [], peeks: parents.includes(id) ? [preview] : [] })
  const { review } = await second.run()
  assert.deepEqual(review?.ids, [])
  assert.equal(review?.peeks, 1)
  assert.doesNotMatch(JSON.stringify(review), /local-preview/)
  const confirmed: string[][] = []
  b.hooks.confirm = async (ids) => {
    confirmed.push(ids)
    return true
  }
  preview = 'local-preview-2'
  const updated = await second.run(true, review?.token)
  assert.equal(updated.waiting, 1)
  assert.notEqual(updated.review?.token, review?.token)
  assert.equal(confirmed.length, 0)
  assert.ok(tabById(b.store.data, id))
  b.hooks.confirm = async (ids) => {
    confirmed.push(ids)
    preview = 'local-preview-3'
    return true
  }
  await assert.rejects(second.run(true, updated.review?.token), /sidebar changed/i)
  assert.deepEqual(confirmed, [['local-preview-2']])
  assert.ok(tabById(b.store.data, id))
  const final = await second.run(true)
  b.hooks.confirm = async (ids) => {
    confirmed.push(ids)
    return true
  }
  assert.equal((await second.run(true, final.review?.token)).waiting, 0)
  assert.deepEqual(confirmed.at(-1), ['local-preview-3'])
  assert.equal(tabById(b.store.data, id), undefined)
  assert.doesNotMatch(JSON.stringify(b.store.data), /local-preview/)
})
