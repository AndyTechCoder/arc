import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile, unlink, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodePhrase, encodePhrase, newDevice, newSecret, seal, unseal } from '../../src/main/sync/seal'
import {
  createFolder,
  identify,
  inspectFolder,
  readFolder,
  writeReplica,
} from '../../src/main/sync/folder'
import { edited, live, totals } from '../../src/main/sync/records'
import { project } from '../../src/main/sync/sidebar'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('the recovery phrase is reversible, carries a checksum and accepts common transcription mistakes', () => {
  for (let i = 0; i < 100; i++) {
    const key = newSecret(),
      phrase = encodePhrase(key)
    assert.match(phrase, /^(?:[0-9A-Z]{7}-){7}[0-9A-Z]{7}$/)
    assert.deepEqual(
      decodePhrase(phrase.toLowerCase().replaceAll('-', '\n').replaceAll('0', 'O').replaceAll('1', 'l')),
      key,
    )
    const last = phrase.at(-1) === '7' ? '8' : '7'
    assert.throws(() => decodePhrase(phrase.slice(0, -1) + last))
  }
  assert.throws(() => decodePhrase('random password'))
  assert.throws(() => decodePhrase('U'.repeat(56)))
})
test('each write uses fresh encryption bound to its purpose and rejects partial files, edits and wrong keys', () => {
  const key = newSecret(),
    record = { title: 'Personal documents', url: 'https://personal.example/article' }
  const sealed = seal(key, 'alice', record)
  assert.deepEqual(unseal(key, 'alice', sealed), record)
  assert.notDeepEqual(sealed, seal(key, 'alice', record))
  assert.equal(sealed.includes('personal'), false)
  assert.throws(() => unseal(key, 'bob', sealed))
  assert.throws(() => unseal(newSecret(), 'alice', sealed))
  assert.throws(() => unseal(key, 'alice', sealed.subarray(0, -1)))
  for (const i of [0, 23, 35, sealed.length - 1]) {
    const copy = Buffer.from(sealed)
    copy[i] ^= 1
    assert.throws(() => unseal(key, 'alice', copy))
  }
})
test('folder sync writes distinct device files, verifies the header and refuses symlinks and missing replicas', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'arc-sync-folder-'))
  t.after(() => rm(home, { force: true, recursive: true }))
  const key = newSecret(),
    first = newDevice(),
    other = newDevice()
  const data = createWorkspace()
  openTab(data, 'https://personal.example/start', { spaceId: data.spaces[0].id, zone: 'today' })
  const doc = edited({}, {}, project(data), first)
  const target = await inspectFolder(home)
  assert.equal(target.existing, false)
  const dest = await createFolder(target.folder, key, first, doc)
  assert.deepEqual(await inspectFolder(home), { folder: target.folder, existing: true })
  assert.deepEqual(await inspectFolder(target.folder), { folder: target.folder, existing: true })
  assert.deepEqual(await identify(target.folder, key), dest)
  await assert.rejects(identify(target.folder, newSecret()))
  await assert.rejects(createFolder(target.folder, newSecret(), other, {}))
  await assert.rejects(writeReplica({ ...dest, group: newDevice() }, key, other, doc))
  const initial = await readFolder(dest, key, other)
  assert.deepEqual(initial.others, doc)
  assert.equal(initial.own, undefined)
  await writeReplica(dest, key, other, initial.others)
  const next = await readFolder(dest, key, first)
  assert.equal(next.devices, 2)
  assert.equal(totals(live(next.others)).tabs, 1)
  for (const filename of await readdir(target.folder)) {
    const bytes = await readFile(join(target.folder, filename))
    assert.equal(bytes.includes('personal'), false)
    assert.equal(bytes.includes(encodePhrase(key)), false)
  }
  const right = join(target.folder, 'device-' + other + '.arc')
  const left = join(target.folder, 'device-' + first + '.arc')
  await writeFile(right, await readFile(left))
  await assert.rejects(readFolder(dest, key, other))
  await unlink(right)
  await symlink(left, right)
  await assert.rejects(readFolder(dest, key, first))
  await unlink(right)
  await unlink(left)
  await assert.rejects(readFolder(dest, key, first))
  const folder = join(home, 'other')
  await mkdir(folder)
  await symlink(target.folder, join(folder, 'Arc Rebuilt Sync'), 'dir')
  await assert.rejects(inspectFolder(folder))
})
