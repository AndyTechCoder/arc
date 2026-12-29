import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Download } from '../../src/shared/types'
import { downloadItems } from '../../src/shared/downloadMenu'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { readDownloads } from '../../src/main/arcSwitch/chromium'
import { downloadHint, readDownloadHints } from '../../src/main/arcSwitch/downloadHints'
import {
  disconnect,
  folderDownloads,
  matchesFile,
  reconnect,
  selectedDownload,
} from '../../src/main/arcSwitch/downloadFiles'
import { visibleTransfer } from '../../src/main/extensionDownloadItems'
import { LibraryDB } from '../../src/main/storage'
import { base, chromiumTime } from '../chromiumHistory'
import { writeArcFolder } from '../arcSwitch'

const ok = () => true
const bytes = Buffer.alloc(1300, 42)
const digest = createHash('sha256').update(bytes).digest()
function files(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'arc-downloads-')))
  const folder = join(root, 'Files')
  mkdirSync(folder)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (name: string, contents = bytes) => {
    const path = join(folder, name)
    writeFileSync(path, contents)
    utimesSync(path, base / 1000, base / 1000)
    return path
  }
  const row: Download = {
    id: 'a',
    profileId: 'one',
    source: 'https://example.test/guide',
    name: 'Guide.pdf',
    path: '',
    state: 'completed',
    started: base,
    bytes: bytes.length,
    size: bytes.length,
    imported: true,
  }
  return { row, root, folder, put }
}

test('Switch gives a custom download folder a display name without granting a location', () => {
  const hint = (value: unknown) =>
    profilePreferences({ download: { default_directory: value } }, {}).downloadFolder
  assert.equal(hint('/Users/old/Documents/Prints 📄/'), 'Prints 📄')
  assert.equal(hint('/Volumes/shared/Team/Downloads'), 'Downloads')
  assert.equal(hint('~/Desktop'), 'Desktop')
  for (const raw of [
    null,
    {},
    false,
    '/Users/person',
    '/Users/me/Downloads/',
    '~/Downloads',
    'reports',
    '//server/folder',
    '/Volumes/backup',
    '/Users/user/../Thanks',
    '~/File.app/Contents',
    '~/bad\u202e.txt',
    '~/.ssh',
    'file:///Users/me/Folder',
    '~/bad\nname',
    '~/' + 'x'.repeat(256),
  ])
    assert.equal(hint(raw), undefined, String(raw))
})

test('a replaced folder cannot become the destination at the end of a review', async (t) => {
  const { folder, root } = files(t)
  const plan = await folderDownloads(folder, [], ok)
  assert.equal(plan?.root, folder)
  assert.equal(await plan?.current(), true)
  renameSync(folder, join(root, 'other'))
  mkdirSync(folder)
  assert.equal(await plan?.current(), false)
})

test('Switch reads only the stored digest and completion metadata, never a path that authorizes a file', async (t) => {
  const { root, folder, put } = files(t)
  const source = join(root, 'Arc')
  writeArcFolder(source)
  const dbPath = join(source, 'User Data', 'Default', 'History')
  const history = new DatabaseSync(dbPath)
  history.exec(
    'ALTER TABLE downloads ADD COLUMN hash BLOB; ALTER TABLE downloads ADD COLUMN end_time INTEGER; ALTER TABLE downloads ADD COLUMN received_bytes INTEGER;',
  )
  history
    .prepare('UPDATE downloads SET hash=?, end_time=?,total_bytes=-1,received_bytes=? WHERE id=1')
    .run(digest, chromiumTime(base + 5734), bytes.length)
  history.close()
  const records = readDownloads(dbPath, 'one')
  assert.equal(records.length, 1)
  assert.deepEqual(records[0].arcDownload, { sha256: digest.toString('hex'), completed: base + 5734 })
  assert.equal(records[0].path, '')
  assert.equal(records[0].bytes, bytes.length)
  assert.ok(!JSON.stringify(records).includes('private'))
  const path = put('Guide.pdf')
  const plan = await folderDownloads(folder, records, ok)
  assert.equal(plan?.matches.length, 1)
  assert.equal(plan?.matches[0].proof, 'content')
  const file = plan!.matches[0]
  assert.equal(file.path, path)
  assert.equal(await matchesFile(file), true)
  const linked = reconnect(file)
  assert.equal(visibleTransfer(linked), false)
  assert.equal(visibleTransfer({ ...linked, mime: 'application/pdf' }), false)
  assert.equal(downloadItems(linked, true).at(-1)?.id, 'disconnect')
  assert.deepEqual(disconnect(linked), records[0])
  renameSync(path, path + '.original')
  put('Guide.pdf')
  assert.equal(await matchesFile(file), false)
})

test('the folder check rejects duplicates, links, packages, nested files, scripts and substitutions', async (t) => {
  const { row, folder, put } = files(t)
  const path = put('Guide.pdf')
  const exact = { ...row, arcDownload: { sha256: digest.toString('hex'), completed: base } }
  const wrong = { ...row, arcDownload: { sha256: 'c'.repeat(64), completed: base } }
  const check = async (items: Download[]) =>
    assert.deepEqual((await folderDownloads(folder, items, ok))?.matches, [])
  await check([exact, { ...exact, id: 'b' }])
  await check([wrong])
  await check([row])
  await check([{ ...exact, bytes: row.bytes + 1 }])
  await check([{ ...exact, imported: undefined }])
  await check([{ ...exact, path }])
  assert.equal(await selectedDownload(path, wrong, ok), undefined)
  assert.equal(await selectedDownload(path, { ...row, name: '../Guide.pdf' }, ok), undefined)
  assert.equal((await selectedDownload(path, row, ok))?.proof, 'choice')
  assert.equal(await folderDownloads(folder, [exact], () => false), undefined)
  chmodSync(path, 0o755)
  await check([exact])
  chmodSync(path, 0o644)
  linkSync(path, join(folder, 'other'))
  await check([exact])
  rmSync(join(folder, 'other'))
  mkdirSync(join(folder, 'sub'))
  const nested = join(folder, 'sub', 'Guide.pdf')
  renameSync(path, nested)
  await check([exact])
  symlinkSync(nested, path)
  await check([exact])
  assert.equal(await selectedDownload(path, exact, ok), undefined)
  rmSync(path)
  mkdirSync(path)
  await check([exact])
  put('.hidden')
  await check([{ ...exact, name: '.hidden' }])
})

test('a details match needs a close date and one unambiguous record, and disconnect never removes the file', async (t) => {
  const { row, root, folder, put } = files(t)
  const renamed = 'Café.pdf'
  const path = put(renamed.normalize('NFD'))
  const detail = { ...row, name: renamed, arcDownload: { completed: base + 2000 } }
  const older = { ...detail, id: 'old', arcDownload: { completed: base + 2001 } }
  const plan = await folderDownloads(folder, [older, detail], ok)
  const file = plan!.matches[0]
  assert.equal(file.record.id, detail.id)
  assert.equal(file.proof, 'details')
  assert.equal((await folderDownloads(folder, [older], ok))?.matches.length, 0)
  assert.equal((await folderDownloads(folder, [detail, { ...detail, id: 'b' }], ok))?.matches.length, 0)
  const lib = new LibraryDB(root)
  try {
    lib.stageDownloads([detail, older])
    const changes = { before: detail, after: reconnect(file) }
    assert.deepEqual(lib.updateArcFiles([changes]), [changes.after])
    assert.equal(lib.download(detail.id)?.path, path)
    assert.deepEqual(lib.updateArcFiles([changes]), [])
    assert.throws(() =>
      lib.updateArcFiles([
        { before: changes.after, after: detail },
        { before: older, after: changes.after },
      ]),
    )
    assert.equal(lib.download(detail.id)?.path, path)
    lib.updateArcFiles([{ before: changes.after, after: disconnect(changes.after) }])
    assert.deepEqual(lib.download(detail.id), detail)
    assert.equal(await matchesFile(file), true)
    lib.forgetDownload(detail.id)
    assert.deepEqual(lib.updateArcFiles([changes]), [])
    assert.equal(lib.download(detail.id), undefined)
  } finally {
    lib.close()
  }
})

test('Locate verifies the contents of a renamed file before changing its title and keeps the original searchable', async (t) => {
  const { row, folder, root, put } = files(t)
  const next = 'The Café.PDF'
  const path = put(next.normalize('NFD'))
  const exact = { ...row, arcDownload: { sha256: digest.toString('hex'), completed: base } }
  assert.equal((await folderDownloads(folder, [exact], ok))?.matches.length, 0)
  assert.equal(await selectedDownload(path, row, ok), undefined)
  assert.equal(await selectedDownload(path, { ...row, arcDownload: { completed: base } }, ok), undefined)
  assert.equal(
    await selectedDownload(put('Same length.pdf', Buffer.alloc(bytes.length)), exact, ok),
    undefined,
  )
  for (const name of [
    'Contract.pdf.exe',
    '.hidden.pdf',
    'Contract',
    'Hi\u202e.pdf',
    'Hi.pdf ',
    'Hi.html',
    'Hi\\there.pdf',
  ])
    assert.equal(await selectedDownload(put(name), exact, ok), undefined, name)
  const match = await selectedDownload(path, exact, ok)
  assert.ok(match)
  assert.equal(match.proof, 'content')
  assert.throws(() => reconnect({ ...match, proof: 'choice' }))
  assert.throws(() => reconnect({ ...match, path: join(folder, 'other.txt') }))
  const linked = reconnect(match)
  assert.equal(linked.name, next)
  assert.equal(linked.path, path)
  assert.equal(visibleTransfer(linked), false)
  const lib = new LibraryDB(root)
  try {
    lib.stageDownloads([exact])
    assert.deepEqual(lib.updateArcFiles([{ before: exact, after: linked }]), [linked])
    const search = (query: string) =>
      lib.downloadPage({ profiles: [row.profileId], query }).items.map((i) => i.name)
    assert.deepEqual(search('Café'), [next])
    assert.deepEqual(search('Guide.pdf'), [next])
    const removed = disconnect(linked)
    assert.deepEqual(removed, exact)
    lib.updateArcFiles([{ before: linked, after: removed }])
    assert.deepEqual(search('Café'), [])
    assert.deepEqual(search('Guide.pdf'), ['Guide.pdf'])
  } finally {
    lib.close()
  }
})

const downloadGuid = '290119DF-58C6-436D-81B5-AB33FABB47EC'
const downloadDate = (base + 1000) / 1000 - 978307200
const savedUrl = 'file:///Users/Previous%20Mac/Files/Caf%C3%A9%20Guide.pdf'

test('rename hints need a unique GUID, a plausible date, a local filename and an unchanged suffix', () => {
  const read = (id: string, url: unknown, date: unknown = downloadDate) =>
    readDownloadHints({
      version: 1,
      downloadIDToFilenameMap: { [id]: { url, date } },
    })
  const hints = read(downloadGuid, savedUrl)
  assert.equal(hints.size, 1)
  assert.equal(downloadHint(hints, downloadGuid.toLowerCase(), 'Guide.pdf', base), 'Café Guide.pdf')
  assert.equal(downloadHint(hints, downloadGuid, 'Guide.doc', base), undefined)
  assert.equal(downloadHint(hints, downloadGuid, 'Guide.pdf', base + 2000), undefined)
  assert.equal(downloadHint(hints, downloadGuid, 'Café Guide.pdf', base), undefined)
  assert.equal(downloadHint(hints, '1', 'Guide.pdf', base), undefined)
  assert.equal(downloadHint(hints, downloadGuid.replace('DF', 'DE'), 'Guide.pdf', base), undefined)
  const repeated = { date: downloadDate, url: savedUrl }
  assert.equal(
    readDownloadHints({
      downloadIDToFilenameMap: {
        [downloadGuid]: repeated,
        [downloadGuid.toLowerCase()]: repeated,
      },
    }).size,
    0,
  )
  for (const id of ['', '1', '00000000-0000-0000-0000-000000000000', 'key', downloadGuid + '1'])
    assert.equal(read(id, savedUrl).size, 0)
  for (const url of [
    false,
    null,
    {},
    'https://example.test/Download.pdf',
    'file://other/f.pdf',
    'file:////other/f.pdf',
    'file:///Users/../stale.pdf',
    'file:///Users/%2e%2e/stale.pdf',
    'file:///Users/Hi%2fother.pdf',
    'file:///Users/.hidden.pdf',
    'file:///Users/%E2%80%AEHi.pdf',
    'file:///Users/Test.pdf#name.pdf',
    'file:///Users/Bad%zz.pdf',
    'file:///Users/My%00File.pdf',
    'file:///Users/g.pdf?item=1',
    'file:///Users/c.pdf/',
    '/some/path/Guide.pdf',
  ])
    assert.equal(read(downloadGuid, url).size, 0, String(url))
  for (const date of [null, {}, '09', 'yesterday', Infinity])
    assert.equal(read(downloadGuid, savedUrl, date).size, 0)
})

test('only saved checksums can match Tidy Downloads, with duplicate copies left for the picker', async (t) => {
  const { root, folder, put } = files(t)
  const source = join(root, 'Arc')
  writeArcFolder(source)
  const dbPath = join(source, 'User Data', 'Default', 'History')
  const hints = readDownloadHints({
    downloadIDToFilenameMap: {
      [downloadGuid]: { url: savedUrl, date: downloadDate },
    },
  })
  const read = () => readDownloads(dbPath, 'home', Date.now(), hints)[0]
  assert.equal(read().arcDownload, undefined)
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(
      'ALTER TABLE downloads ADD COLUMN guid TEXT; ALTER TABLE downloads ADD COLUMN hash BLOB; ALTER TABLE downloads ADD COLUMN end_time INTEGER',
    )
    db.prepare('UPDATE downloads SET guid=?, end_time=?').run(downloadGuid, chromiumTime(base + 100))
    assert.equal(read().arcDownload?.renameHint, undefined)
    db.prepare('UPDATE downloads SET hash=?').run(digest)
  } finally {
    db.close()
  }
  const row = read()
  assert.equal(row.name, 'Guide.pdf')
  assert.equal(row.arcDownload?.renameHint, 'Café Guide.pdf')
  assert.ok(!JSON.stringify(row).includes('Previous'))
  assert.ok(!JSON.stringify(row).includes(downloadGuid))
  const scan = async (rows = [row]) => (await folderDownloads(folder, rows, ok))!.matches
  put('Café Guide.pdf', Buffer.alloc(bytes.length))
  assert.equal((await scan()).length, 0)
  const found = put('Café Guide.pdf')
  const matches = await scan()
  assert.equal(matches.length, 1)
  assert.equal(matches[0].proof, 'content')
  assert.equal(matches[0].path, found)
  assert.deepEqual(disconnect(reconnect(matches[0])), row)
  assert.equal((await scan([row, { ...row, id: 'duplicate' }])).length, 0)
  const unverified = { ...row, arcDownload: { ...row.arcDownload, sha256: undefined } }
  assert.equal((await scan([unverified])).length, 0)
  put('Guide.pdf')
  assert.equal((await scan()).length, 0)
  assert.equal((await selectedDownload(found, row, ok))?.proof, 'content')
})

test('optional subfolder review verifies each name and content and withholds duplicate copies', async (t) => {
  const { folder, put, row } = files(t)
  const exact = { ...row, arcDownload: { sha256: digest.toString('hex') } }
  const stories = join('Year 1', 'Travel')
  mkdirSync(join(folder, stories), { recursive: true })
  const paper = put(join(stories, row.name))
  const copy = Buffer.alloc(row.bytes, 22)
  const other = {
    ...row,
    id: 'b',
    arcDownload: { sha256: createHash('sha256').update(copy).digest('hex') },
  }
  const rows = [exact, other]
  assert.deepEqual((await folderDownloads(folder, rows, ok))?.matches, [])
  const nested = () => folderDownloads(folder, rows, ok, { subfolders: true })
  const first = await nested()
  assert.equal(first?.subfolders, 2)
  assert.equal(first?.matches.length, 1)
  assert.equal(first?.matches[0].path, paper)
  assert.equal(first?.matches[0].record.id, exact.id)
  assert.equal(first?.matches[0].proof, 'content')
  const second = put(row.name, copy)
  const both = (await nested())!.matches
  assert.deepEqual(
    new Map(both.map((m) => [m.record.id, m.path])),
    new Map([
      ['a', paper],
      ['b', second],
    ]),
  )
  put(join('Year 1', row.name))
  const unique = (await nested())!.matches
  assert.deepEqual(
    unique.map((m) => m.path),
    [second],
  )
  assert.equal(await matchesFile(unique[0]), true)
})

test('subfolder scans skip links, hidden folders and packages, and reject a replaced parent during review', async (t) => {
  const { folder, row, root, put } = files(t)
  const dated = { ...row, arcDownload: { completed: base } }
  for (const dir of ['.Hidden', 'Tasks.APP', 'Images.photoslibrary', 'Links.bundle', 'Report.pages']) {
    mkdirSync(join(folder, dir))
    put(join(dir, row.name))
  }
  const elsewhere = join(root, 'Elsewhere')
  mkdirSync(elsewhere)
  writeFileSync(join(elsewhere, row.name), bytes)
  utimesSync(join(elsewhere, row.name), base / 1000, base / 1000)
  symlinkSync(elsewhere, join(folder, 'Outside'))
  symlinkSync(folder, join(folder, 'Again'))
  const check = () => folderDownloads(folder, [dated], ok, { subfolders: true })
  assert.deepEqual((await check())?.matches, [])
  const sub = join(folder, 'Tickets')
  mkdirSync(sub)
  const paper = put(join('Tickets', row.name))
  const plan = (await check())!
  assert.equal(plan.subfolders, 1)
  assert.equal(plan.matches.length, 1)
  const [match] = plan.matches
  assert.equal(match.proof, 'details')
  assert.equal(match.path, paper)
  assert.equal(await matchesFile(match), true)
  // Reach the very same file via a link with the same spelling. Its
  // inode and timestamps still match but the folder grant must not.
  renameSync(sub, join(root, 'Moved'))
  symlinkSync(join(root, 'Moved'), sub)
  assert.equal(await matchesFile(match), false)
  assert.deepEqual((await check())?.matches, [])
})

test('stopping a folder walk returns no partial download review and nested checks have a depth limit', async (t) => {
  const { folder, put, row } = files(t)
  const exact = { ...row, arcDownload: { sha256: digest.toString('hex') } }
  put(row.name)
  const nested = join(folder, ...Array(10).fill('Trips'))
  mkdirSync(nested, { recursive: true })
  let folders = 0
  const stopped = await folderDownloads(folder, [exact], () => folders < 2, {
    subfolders: true,
    onFolder: (n) => {
      folders = n
    },
  })
  assert.equal(stopped, undefined)
  assert.equal(folders, 2)
  await assert.rejects(folderDownloads(folder, [exact], ok, { subfolders: true }), /smaller folder/i)
  assert.equal((await folderDownloads(folder, [exact], ok))?.matches.length, 1)
})

test('the chosen root is pinned before paging through imported download history', async (t) => {
  const { root, folder, put, row } = files(t)
  async function* history() {
    renameSync(folder, join(root, 'Former Files'))
    mkdirSync(folder)
    put(row.name)
    yield { ...row, arcDownload: { sha256: digest.toString('hex') } }
  }
  await assert.rejects(folderDownloads(folder, history(), ok, { subfolders: true }), /folder changed/i)
})

test('batch progress never moves backwards and cancellation discards every earlier verified file', async (t) => {
  const { put, folder, row } = files(t)
  const rows = Array.from({ length: 11 }, (_, i) => {
    const name = 'Report ' + i + '.pdf'
    const content = Buffer.alloc(i % 2 ? 1200 : 550000, i)
    put(name, content)
    return {
      ...row,
      name,
      id: name,
      bytes: content.length,
      size: content.length,
      arcDownload: { sha256: createHash('sha256').update(content).digest('hex') },
    }
  })
  let active = true
  const indices: number[] = []
  const interrupted = await folderDownloads(folder, rows, () => active, {
    onFile(index, total) {
      assert.equal(total, rows.length)
      indices.push(index)
      if (index >= 5) active = false
    },
  })
  assert.equal(interrupted, undefined)
  assert.equal(indices[0], 1)
  assert.ok(indices.at(-1)! >= 5)
  assert.deepEqual(
    indices,
    [...indices].sort((a, b) => a - b),
  )
  const complete = await folderDownloads(folder, rows, ok, { subfolders: true })
  assert.equal(complete?.matches.length, rows.length)
})
