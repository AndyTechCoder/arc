import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describeTransfer,
  downloadFilter,
  extensionDownload,
  filenameSuggestion,
  iconSize,
  transferDelta,
  visibleTransfer,
} from '../../src/main/extensionDownloadItems'
import { LibraryDB } from '../../src/main/storage'
import type { Download } from '../../src/shared/types'

const guide: Download = {
  id: 'guide',
  profileId: 'trip',
  path: '/folder/Guide.pdf',
  name: 'Guide.pdf',
  source: 'https://rome.example/files/Guides',
  state: 'progressing',
  bytes: 42,
  size: 101,
  mime: 'application/pdf',
  started: Date.UTC(2026, 11, 24),
}

test('the extension download boundary covers only real web transfers and publishes no local directory', () => {
  assert.ok(visibleTransfer(guide))
  for (const patch of [
    { imported: true as const },
    { arcDownload: { linked: true as const }, state: 'completed' as const },
    { path: '' },
    { mime: undefined },
    { source: 'file:///local' },
    { source: 'arc://downloads' },
    { source: 'blob:https://example/id' },
    { source: 'https://name@site.test/guide.pdf' },
    { finished: NaN },
  ])
    assert.equal(visibleTransfer({ ...guide, ...patch }), false)
  const item = describeTransfer({ ...guide, name: guide.path }, 17)
  assert.equal(item.filename, guide.name)
  assert.equal(item.id, 17)
  assert.equal(JSON.stringify(item).includes('/folder'), false)
  assert.equal(item.referrer, '')
  assert.equal(item.fileSize, -1)
  assert.equal(transferDelta(item, { ...item, bytesReceived: 45 }), undefined)
  const paused = describeTransfer({ ...guide, state: 'paused', bytes: 45 }, 17)
  assert.deepEqual(transferDelta(item, paused), {
    id: 17,
    paused: { previous: false, current: true },
    canResume: { previous: false, current: true },
  })
})

test('downloads search honors all constraints, date and numeric ordering, and rejects unsupported filters', () => {
  const started = guide.started
  const rows = [
    describeTransfer(guide, 8),
    describeTransfer(
      {
        ...guide,
        name: 'Guide.pdf',
        size: 11,
        started: started + 1000,
        finished: started + 1200,
        state: 'completed',
      },
      12,
    ),
    describeTransfer(
      { ...guide, name: 'Notes.pdf', size: 52, started: started + 100, state: 'paused' },
      10,
    ),
  ]
  const select = (query: unknown) =>
    downloadFilter(query)
      .select(rows)
      .map((row) => row.id)
  assert.deepEqual(select({ id: 12, state: 'interrupted' }), [])
  assert.deepEqual(select({ query: ['ROME', '-notes'], orderBy: ['-startTime'], limit: 1 }), [12])
  assert.deepEqual(
    select({ startedBefore: rows[1].startTime, totalBytesGreater: 40, orderBy: ['totalBytes'] }),
    [10, 8],
  )
  assert.deepEqual(select({ endedAfter: rows[0].startTime }), [12])
  assert.deepEqual(select({ state: 'in_progress', paused: true }), [10])
  assert.deepEqual(select({ orderBy: ['filename', 'totalBytes'] }), [12, 8, 10])
  for (const bad of [
    null,
    [],
    { id: '8' },
    { urlRegex: 'unused' },
    { limit: -1 },
    { query: [42] },
    { orderBy: ['unknown'] },
    { startedAfter: 'later' },
  ])
    assert.throws(() => downloadFilter(bad), /Unsupported/)
})

test('numeric transfer handles stay in one Profile and are never recycled after a removal', () => {
  const db = new LibraryDB()
  try {
    const changes: string[][] = []
    db.watchDownloads('trip', (old, next) => changes.push([old?.state ?? '', next?.state ?? '']))
    db.saveDownload(guide)
    const id = db.downloadNumber(guide.id)
    db.saveDownload({ ...guide, state: 'cancelled' })
    assert.equal(db.downloadNumber(guide.id), id)
    assert.equal(db.numberedDownload('other', id), undefined)
    assert.equal(db.numberedDownload('trip', id)?.state, 'cancelled')
    db.forgetDownload(guide.id)
    assert.equal(db.numberedDownload('trip', id), undefined)
    db.saveDownload({ ...guide, id: 'second', profileId: 'other' })
    assert.ok(db.downloadNumber('second') > id)
    assert.deepEqual(changes, [
      ['', 'progressing'],
      ['progressing', 'cancelled'],
      ['cancelled', ''],
    ])
  } finally {
    db.close()
  }
})

test('a requested extension download can only suggest a visible file and a web GET', () => {
  const url = 'https://files.example/Trip%20notes.txt?save=1#notes'
  assert.deepEqual(extensionDownload({ url }), {
    name: 'Trip notes.txt',
    address: new URL(url.split('#')[0]),
  })
  assert.equal(
    extensionDownload({
      url,
      filename: '泊まる.pdf',
      method: 'GET',
      saveAs: true,
      conflictAction: 'prompt',
    }).name,
    '泊まる.pdf',
  )
  assert.equal(
    extensionDownload({ url, filename: 'Trip.txt', conflictAction: 'overwrite' }).preferExisting,
    true,
  )
  for (const suffix of ['', '.%2E', '.env', 'foo%2Fbar', 'foo%5Cbar', '%', 'a%00', '%E2%80%AEexe.txt'])
    assert.equal(extensionDownload({ url: 'https://files.example/' + suffix }).name, 'Download')
  for (const patch of [
    { url: 'http://untrusted.example' },
    { url: 'data:text/plain,foo' },
    { url: 'file:///tmp/file.txt' },
    { url: 'https://user@files.example' },
    { url: 'chrome-extension://id/file.txt' },
    { url: 'about:blank' },
    { method: 'POST' },
    { headers: [] },
    { body: 'text' },
    { conflictAction: 'replace' },
    { saveAs: 0 },
    ...[
      '',
      '.',
      '..',
      '.hidden',
      'file.',
      ' ',
      'a/../b',
      'a\\b',
      'a:b',
      'a\nb',
      'a\u202eb',
      'a\ud800',
      '▲'.repeat(75),
    ].map((filename) => ({ filename })),
  ])
    assert.throws(() => extensionDownload({ url, ...patch }))
})

test('download type icons accept Chrome’s square sizes only', () => {
  for (const options of [undefined, {}, { size: 32 }, { size: undefined }])
    assert.equal(iconSize(options), 32)
  assert.equal(iconSize({ size: 16 }), 16)
  for (const options of [
    null,
    [],
    16,
    { size: 24 },
    { size: '16' },
    { size: null },
    { path: 'item.txt' },
  ])
    assert.throws(() => iconSize(options), /16 or 32/)
})

test('download managers may suggest a stem, keeping the type and the user’s control over conflicts', () => {
  for (const [filename, conflictAction, prompt] of [
    ['Notes for tomorrow.txt', undefined, false],
    ['Plan de la journée.txt', 'uniquify', false],
    ['東京.txt', 'prompt', true],
    ['Lecture.txt', 'overwrite', true],
  ] as const) {
    assert.deepEqual(filenameSuggestion('Guide.txt', { filename, conflictAction }), { filename, prompt })
  }
  for (const filename of [
    '../Private.txt',
    '/tmp/Private.txt',
    'Folder/../Private.txt',
    'App.app/Private.txt',
    'Folder/Private.command',
    'Folder/.hidden.txt',
    'Folder\\Private.txt',
    '.secrets.txt',
    'Notes.command',
    'Notes.txt.app',
    'Hidden.txt\u202E.exe.txt',
    'Folder:Notes.txt',
    '／private.txt',
    'Notes.TXT',
    'Notes.txt ',
    '\n.txt',
    'x'.repeat(220) + '.txt',
    null,
    {},
    'Note.txt\u0000',
    'x..txt',
  ])
    assert.equal(filenameSuggestion('Guide.txt', { filename }), undefined, String(filename))
  for (const item of [
    undefined,
    null,
    [],
    {},
    { filename: 'Okay.txt', folder: 'Desktop' },
    { filename: 'Okay.txt', conflictAction: 'always' },
  ])
    assert.equal(filenameSuggestion('Guide.txt', item), undefined)
  for (const name of [
    'App.app',
    'Unknown.exe',
    'Disk.dmg',
    'Start.sh',
    'Run.command',
    'Notes',
    'Web.html',
  ])
    assert.equal(filenameSuggestion(name, { filename: 'New' + name }), undefined)
})

test('extension download suggestions may name visible subfolders but never a path outside the download root', () => {
  const url = 'https://art.example/work'
  const to = (filename: string) => extensionDownload({ url, filename, saveAs: true })
  assert.deepEqual(to('Travel albums/Italia 2026/泊まる.pdf'), {
    address: new URL(url),
    name: '泊まる.pdf',
    folders: ['Travel albums', 'Italia 2026'],
  })
  for (const name of [
    '/etc/hosts',
    '~/Desktop/x.txt',
    'C:/Users/me/x.txt',
    'C:\\Users\\me\\x.txt',
    '/x.txt',
    'art//x.txt',
    'art\\old/x.txt',
    '.hidden/a.jpg',
    'x/./a.jpg',
    'art/../x',
    'x/',
    'art/.tmp',
    'art/ x.txt',
    'art/..',
    'art /.file',
    'art\u202e/x.txt',
    'arc／work/x.txt',
    '．．/x.txt',
    'App.app/Contents/Info.plist',
    'A.APP／Contents/x',
    'Tool.APP/Contents/x',
    'Archive.photoslibrary/2026/test.jpg',
    'A.workflow/script.txt',
    'Artists/com1.txt',
    'con/NUL.zip',
    'art/link.LNK',
    'photo.scf',
    'test.local/x.txt',
    'art.{a}',
    'aux/review.pdf',
    'file.url',
    'a/'.repeat(40) + 'x.txt',
    'cafe/＂e.jpg',
    'x'.repeat(221) + '/file.jpg',
  ])
    assert.throws(() => to(name), name)
  assert.deepEqual(to('Travel 50%/Plate%20.jpg'), {
    address: new URL(url),
    folders: ['Travel 50_'],
    name: 'Plate_20.jpg',
  })
  assert.deepEqual(filenameSuggestion('Photo.jpg', { filename: 'Summer/50%/Photo.jpg' }), {
    filename: 'Photo.jpg',
    folders: ['Summer', '50%'],
    prompt: true,
  })
})
