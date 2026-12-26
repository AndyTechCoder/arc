import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import type { WebContents } from 'electron'
import { chosenDownload, holdDownload } from '../../src/main/downloadHolding'
import {
  downloadInteraction,
  multipleDownloadDecision,
  type AskDownload,
} from '../../src/main/automaticDownloads'
import type { WindowContext } from '../../src/main/windows'
import { newProfile } from '../../src/shared/workspace'

test('one tab uses a single bounded prompt per initiating origin, with fresh allowance on real input', async () => {
  const profile = newProfile()
  const origin = 'https://postcards.example'
  const guest = { getURL: () => origin + '/summer' } as WebContents
  const owner = { shared: { data: { profiles: [profile] } } } as WindowContext
  const prompts: ((allowed: boolean) => void)[] = []
  const ask: AskDownload = (_ctx, _guest, site, reply) => {
    assert.equal(site, origin)
    prompts.push(reply)
  }
  const download = (site = origin) => multipleDownloadDecision(owner, guest, profile.id, site, ask)
  assert.equal(download(''), true)
  assert.equal(download(), true)
  assert.equal(download('https://unrelated.example'), false)
  assert.equal(download('null'), false)
  const pending = download()
  assert.ok(pending instanceof Promise)
  downloadInteraction(guest)
  for (let i = 1; i < 50; i++) assert.equal(download(), pending)
  assert.equal(download(), false)
  assert.equal(prompts.length, 1)
  prompts[0](true)
  assert.equal(await pending, true)
  profile.blockedPermissions = ['automatic-downloads']
  assert.equal(download(), false)
  downloadInteraction(guest)
  assert.equal(download(), true)
  assert.equal(download(), false)
  profile.sites[origin] = { permissions: { 'automatic-downloads': 'allow' } }
  assert.equal(download(), true)
  assert.equal(download('https://unrelated.example'), false)
})

test('temporary downloads require exact bytes and never clobber a destination that changed', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'held-download-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pending = holdDownload(root, 'Autumn.txt')
  const target = join(root, 'trip.txt')
  const current = () => true
  await writeFile(pending.path, 'View')
  await assert.rejects(pending.publish({ path: target }, 5, current))
  await assert.rejects(pending.publish({ path: target }, 4, () => false))
  await writeFile(target, 'Previous')
  const choice = await chosenDownload(target)
  await assert.rejects(pending.publish({ path: target }, 4, current))
  await writeFile(target, 'New notes')
  await assert.rejects(pending.publish(choice, 4, current))
  assert.equal(await readFile(target, 'utf8'), 'New notes')
  const alias = join(root, 'shortcut')
  await symlink(target, alias)
  await assert.rejects(chosenDownload(alias))
  await assert.rejects(pending.publish({ path: alias }, 4, current))
  await pending.publish(await chosenDownload(target), 4, current)
  pending.discard()
  pending.discard()
  assert.equal(await readFile(target, 'utf8'), 'View')
  assert.deepEqual((await readdir(root)).sort(), ['shortcut', 'trip.txt'])
})

test('cancellation keeps the private target until the last writer drains and cannot publish it', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'cancelled-download-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = holdDownload(root, 'Rome.txt')
  pending.discard(true)
  pending.discard()
  // The download was cancelled while Chromium was assigning its target.
  // Its file task finishes after the synchronous cancellation callback.
  t.mock.timers.tick(80)
  await writeFile(pending.path, 'View')
  await assert.rejects(pending.publish({ path: join(root, 'trip.txt') }, 4, () => true))
  t.mock.timers.tick(500)
  assert.deepEqual(await readdir(root), [])
})
