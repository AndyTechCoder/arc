import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { link, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  downloadName,
  fileStamp,
  moveDownload,
  nameInput,
  retainDownload,
  type DownloadReference,
} from '../../src/main/downloadRename'

test('download labels use identifying words, keep the suffix and leave simple names alone', () => {
  const name = (file: string, title = '', host = 'example.test') =>
    downloadName(nameInput(file, title, host)!)
  assert.equal(
    name('Hello-World-master.zip', 'octocat/Hello-World', 'github.com'),
    'Hello World Repository.zip',
  )
  assert.equal(name('rome_travel-2027.txt'), 'Rome Travel 2027.txt')
  assert.equal(name('download (1).PDF', 'Train Tickets | Roma Termini'), 'Train Tickets.PDF')
  assert.equal(name('7f6aa258edc55d495a92.jpg', '日光東照宮 — 公式'), '日光東照宮.jpg')
  assert.equal(name('Friday Itinerary.docx', 'A different article'), undefined)
  assert.equal(name('Rome.txt'), undefined)
  assert.equal(name('export.csv', 'Inbox'), undefined)
  assert.equal(name('file.txt', 'Personal <me@example.org>'), undefined)
  assert.equal(name('12121212.pdf', 'https://example.org/'), undefined)
  assert.equal(
    downloadName(nameInput('Trip.PDF', '', '')!, { newName: 'Rail pass 2026' }),
    'Rail pass 2026.PDF',
  )
})
test('file extensions and untrusted model text cannot select new paths or change file type', () => {
  for (const file of [
    '.DS_Store',
    '.txt',
    '.name.jpg',
    'setup.exe',
    'start.command',
    'Launch.app',
    'run.js',
    'install.dmg',
    '../../private.txt',
    'foo\\bar.zip',
    'A\u202E.jpg',
    'bad\0.png',
    'con.pdf',
    'README',
  ])
    assert.equal(nameInput(file, '', ''), undefined, file)
  for (const v of [
    './file',
    '../file',
    'file.app',
    '.secret',
    'x.pdf.exe',
    'a\0b',
    '\u202enews',
    'C:\\bad',
    '-f',
    '',
    '🏼',
    'con',
    '\nName',
    '漢'.repeat(70),
    false,
    42,
  ])
    assert.equal(downloadName(nameInput('Rome.txt', '', '')!, { newName: v }), undefined, String(v))
})

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'arc-rename-'))
  const references: DownloadReference[] = []
  t.after(async () => {
    await Promise.all(references.map((r) => r.handle.close()))
    await rm(dir, { force: true, recursive: true })
  })
  async function retain(path: string, bytes?: number) {
    const ref = await retainDownload(path, bytes)
    assert.ok(ref)
    references.push(ref)
    return ref
  }
  const file = (name: string) => join(dir, name)
  const read = (name: string) => readFile(file(name), 'utf8')
  const path = file('a.pdf')
  await writeFile(path, 'paper')
  const originalRef = await retain(path, 5)
  return { file, read, path, originalRef, retain }
}

test('exclusive rename preserves the file identity and skips names reserved by active transfers', async (t) => {
  const { file, read, path, originalRef } = await fixture(t)
  await writeFile(file('New.pdf'), 'saved')
  const moved = await moveDownload(
    path,
    originalRef,
    'New.pdf',
    () => true,
    (p) => p === file('New (1).pdf'),
  )
  assert.equal(moved?.path, file('New (2).pdf'))
  assert.equal(moved?.reference?.stamp.ino, originalRef.stamp.ino)
  assert.equal(await read('New.pdf'), 'saved')
  assert.equal(await read('New (2).pdf'), 'paper')
  await assert.rejects(read('a.pdf'), { code: 'ENOENT' })
  assert.ok(moved?.reference)
  await writeFile(path, 'other')
  assert.equal(
    await moveDownload(
      moved.path,
      moved.reference,
      'a.pdf',
      () => true,
      () => false,
      true,
    ),
    undefined,
  )
  assert.equal(await read('a.pdf'), 'other')
  assert.equal(await read('New (2).pdf'), 'paper')
})
test('refuse changed files, ambiguous links and canceled renames including after taking a new name', async (t) => {
  const { path, file, read, originalRef, retain } = await fixture(t)
  assert.equal(await fileStamp(path, 6), undefined)
  assert.equal(await retainDownload(path, 6), undefined)
  assert.equal(
    await moveDownload(
      path,
      originalRef,
      'a.txt',
      () => true,
      () => false,
    ),
    undefined,
  )
  let checks = 0
  assert.equal(
    await moveDownload(
      path,
      originalRef,
      'Other.pdf',
      () => ++checks === 1,
      () => false,
    ),
    undefined,
  )
  assert.equal(await read('a.pdf'), 'paper')
  await assert.rejects(read('Other.pdf'), { code: 'ENOENT' })
  const original = await retain(path)
  await writeFile(path, 'longer')
  assert.equal(
    await moveDownload(
      path,
      original,
      'Other.pdf',
      () => true,
      () => false,
    ),
    undefined,
  )
  await link(path, file('link.pdf'))
  assert.equal(await fileStamp(path), undefined)
  assert.equal(await retainDownload(path), undefined)
  await unlink(file('link.pdf'))
  await symlink(path, file('pointer.pdf'))
  assert.equal(await fileStamp(file('pointer.pdf')), undefined)
  assert.equal(await retainDownload(file('pointer.pdf')), undefined)
  const reference = await retain(path)
  await unlink(path)
  await writeFile(path, 'second')
  // Simulate a filesystem where every observed stat field on the new
  // pathname collides. The open reference must still identify the old file.
  const second = await fileStamp(path)
  assert.ok(second)
  assert.equal(
    await moveDownload(
      path,
      { ...reference, stamp: second },
      'Other.pdf',
      () => true,
      () => false,
    ),
    undefined,
  )
  assert.equal(
    await moveDownload(
      path,
      reference,
      'Other.pdf',
      () => true,
      () => false,
    ),
    undefined,
  )
  assert.equal(await read('a.pdf'), 'second')
})
