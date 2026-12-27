import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { link, mkdir, mkdtemp, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { hiddenPathKey } from '../../src/main/hiddenMedia'
import { canOpenRecent, RecentFolder } from '../../src/main/recentFolder'

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'tray-'))
  const folder = new RecentFolder(dir, () => {})
  const now = Math.floor(Date.now() / 1000)
  async function write(name: string, age = 0) {
    const path = join(dir, name)
    await writeFile(path, name)
    await utimes(path, now - age, now - age)
    return path
  }
  t.after(async () => {
    folder.close()
    await rm(dir, { recursive: true, force: true })
  })
  return { dir, folder, write }
}
test('hidden Arc paths also filter outside Downloads and revoke references without touching the source', async (t) => {
  const { dir, write } = await fixture(t)
  const original = await write('Confidential.txt')
  const sub = join(dir, 'Private')
  await mkdir(sub)
  let paths = new Set<string>()
  const recent = new RecentFolder(
    dir,
    () => {},
    () => paths,
  )
  try {
    const before = await recent.list(new Set(), new Set())
    assert.equal(before.length, 2)
    paths = new Set([hiddenPathKey(original), hiddenPathKey(sub, true)])
    for (const entry of before) await assert.rejects(recent.item(entry.id))
    assert.deepEqual(await recent.list(new Set(), new Set()), [])
    paths = new Set([hiddenPathKey(tmpdir(), true)])
    assert.deepEqual(await recent.list(new Set(), new Set()), [])
    paths = new Set()
    assert.equal((await recent.list(new Set(), new Set())).length, 2)
  } finally {
    recent.close()
  }
})
test('hiding one item revokes its reference while keeping the other thumbnails through a rescan', async (t) => {
  const { write, folder } = await fixture(t)
  await write('keep.txt', 10)
  await write('dismiss.txt')
  const [dismiss, keep] = await folder.list(new Set(), new Set())
  const hidden = new Set([(await folder.item(dismiss.id)).identity])
  const prior = folder.list(new Set(), new Set())
  folder.hide(hidden)
  await assert.rejects(folder.item(dismiss.id))
  assert.equal((await folder.item(keep.id)).file.name, keep.name)
  assert.deepEqual(await prior, [])
  assert.deepEqual(await folder.list(new Set(), hidden), [keep])
  const [restored] = await folder.list(new Set(), new Set())
  assert.equal(restored.name, dismiss.name)
  assert.notEqual(restored.id, dismiss.id)
})
test('the tray uses modification dates, skips incomplete Chromium files and links, and never descends into a folder', async (t) => {
  const { dir, write, folder } = await fixture(t)
  const hidden = await write('.secret')
  await write('partial.crdownload')
  await write('older.txt', 90000)
  await write('document.pdf', 43200)
  await write('from-safari.download', 13)
  await write('from-firefox.part', 21)
  await mkdir(join(dir, 'Folder'))
  await write('Folder/item.txt')
  await symlink(hidden, join(dir, 'shortcut.txt'))
  await link(hidden, join(dir, 'copy.txt'))
  const known = new Set([await write('from-browser.txt')])
  const items = await folder.list(known, new Set())
  assert.deepEqual(
    items.map((item) => item.name),
    ['Folder', 'from-safari.download', 'from-firefox.part', 'document.pdf'],
  )
  assert.equal(items[0].directory, true)
  assert.ok(items.every((item) => !('path' in item)))
  const record = await folder.item(items[3].id)
  assert.equal(canOpenRecent(record), true)
  assert.equal(canOpenRecent({ ...record, executable: true }), false)
  assert.equal(canOpenRecent({ ...record, file: { ...items[0], name: 'Finder.app' } }), false)
  assert.equal(canOpenRecent({ ...record, file: { ...items[3], name: 'Deploy.command' } }), false)
  await rename(record.path, join(dir, 'moved.txt'))
  assert.equal((await folder.list(known, new Set([record.identity]))).length, 3)
})
test('a changed file, a different folder or leaving the tray invalidates the old reference', async (t) => {
  const { dir, write, folder } = await fixture(t)
  const path = await write('file.txt')
  const read = () => folder.list(new Set(), new Set())
  const [original] = await read()
  assert.equal((await read())[0].id, original.id)
  await writeFile(path, 'Changed length and contents')
  await assert.rejects(folder.item(original.id))
  const [updated] = await read()
  assert.notEqual(updated.id, original.id)
  await rename(path, join(dir, 'moved.txt'))
  await symlink(join(dir, 'moved.txt'), path)
  await assert.rejects(folder.item(updated.id))
  const [moved] = await read()
  folder.close()
  await assert.rejects(folder.item(moved.id))
  const other = new RecentFolder(join(dir, 'link'), () => {})
  await symlink(dir, other.root)
  await assert.rejects(other.list(new Set(), new Set()))
  other.close()
  const pending = read()
  folder.close()
  assert.deepEqual(await pending, [])
})
