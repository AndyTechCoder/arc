import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, symlink, rename, mkdir, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectFile, readDocument } from '../../src/main/fileReader'
import { selectedPath } from '../../src/main/finderReference'
import { readWebLocation } from '../../src/main/webLocation'
import { LibraryDB } from '../../src/main/storage'
import { project } from '../../src/main/sync/sidebar'
import {
  localFile,
  localMedia,
  fileAddress,
  filePartition,
  fileHint,
  importedFilename,
} from '../../src/shared/localFile'
import { displayURL, documentURL, webURL, navigateTo, asAddress } from '../../src/shared/urls'
import { matches } from '../../src/shared/ranking'
import { exportBookmarks, exportMarkdown } from '../../src/shared/transfer'
import { createWorkspace, validateWorkspace, openTab, closeItem } from '../../src/shared/workspace'

async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'arc-file-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const path = join(home, 'Notes #20 (visits) 你好.txt')
  await writeFile(path, '0123456789')
  const selected = await selectFile(path)
  assert.ok(selected)
  const { address, file } = selected
  return {
    home,
    path,
    address,
    file,
    read: (init?: RequestInit) => readDocument(new Request(address.url, init), file),
  }
}

test('only canonical playback addresses can identify a local presentation source', () => {
  const id = '1c0767d3-0249-4aea-b4d3-9424a2d4b8ce'
  const video = fileAddress(id, 'Clip #1.WeBM')
  assert.deepEqual(localMedia(video + '#t=5'), { id, title: 'Clip #1.WeBM', url: video, kind: 'video' })
  assert.equal(localMedia(fileAddress(id, 'Part.2.Opus'))?.kind, 'audio')
  for (const value of [
    'file:///Home/video.mp4',
    'https://example.test/a.mp3',
    fileAddress(id, 'clip.mp4.txt'),
    fileAddress(id, 'clip.svg') + '#sound.mp3',
    fileAddress(id, 'clip.html'),
    fileAddress(id, 'clip.pdf'),
    fileAddress(id, 'MP4'),
    fileAddress(id, '../clip.mp4'),
    video + '?q=slug.mp4',
  ])
    assert.equal(localMedia(value), undefined)
})

test('local address matching is exact and cannot become a remote suggestion, search or navigable web URL', async (t) => {
  const {
    address: { id, url, title },
  } = await fixture(t)
  assert.equal(displayURL(url), title)
  assert.equal(documentURL(url)?.href, url)
  assert.equal(localFile(url + '#part')?.id, id)
  assert.notEqual(filePartition(url, 'main', false), filePartition(url, 'main', true))
  assert.notEqual(filePartition(url, 'main', false), filePartition(url, 'other', false))
  for (const candidate of [
    fileAddress(id, '../a.html'),
    fileAddress(id, '.hidden.txt'),
    fileAddress(id, 'a\\b.png'),
    url + '?file=2',
    url + '%xy',
    url + '/child',
    url.replace(id, id + ':1'),
    url.replace(id, 'other@' + id),
    url.replace(id, 'a'),
  ])
    assert.equal(localFile(candidate), undefined)
  const data = createWorkspace()
  for (const input of [
    url,
    'file:///Users/me/a.html',
    'FILE://SERVER/remote',
    '~/a.png',
    '/Users/me/a.txt',
    '///Users/me/a.txt',
    '//server/folder/a.txt',
    'C:\\Users\\file.pdf',
    '\\\\share\\file.png',
  ]) {
    assert.equal(fileHint(input), true)
    assert.equal(webURL(input), null)
    assert.equal(asAddress(input), null)
    assert.equal(navigateTo(input, data.profiles[0]), null)
    const results = matches({
      input,
      mode: 'new',
      data,
      space: data.spaces[0],
      recent: [],
      actionsOnly: false,
      history: [],
      suggestions: ['bad'],
    })
    assert.deepEqual(
      results.map((r) => r.kind === 'command' && r.action.id),
      ['openFile'],
    )
  }
})

test('one file grant supports empty documents, HEAD and byte seeks, never a sibling, alternate name or write', async (t) => {
  const { home, path, address, file, read } = await fixture(t)
  await writeFile(join(home, 'other.txt'), 'other')
  const head = await read({ method: 'HEAD' })
  assert.equal(head.headers.get('Content-Length'), '10')
  assert.equal(head.headers.get('Content-Type'), 'text/plain; charset=utf-8')
  assert.equal(head.headers.get('cache-control'), 'no-store')
  assert.equal(head.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(head.body, null)
  const part = await read({ headers: { Range: 'bytes=2-5' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('Content-Range'), 'bytes 2-5/10')
  assert.equal(await part.text(), '2345')
  assert.equal((await read({ headers: { Range: 'bytes=40-' } })).status, 416)
  assert.equal((await read({ method: 'POST' })).status, 404)
  for (const url of [
    fileAddress(file.id, 'other.txt'),
    fileAddress(crypto.randomUUID(), address.title),
    address.url + '?a',
    address.url.replace('arc-file:', 'https:'),
  ]) {
    assert.equal((await readDocument(new Request(url), file)).status, 404)
  }
  await writeFile(path, '')
  const empty = await read()
  assert.equal(empty.status, 200)
  assert.equal(empty.headers.get('Content-Length'), '0')
  assert.equal(await empty.text(), '')
})

test('a new inode, symlink, hard link, directory or unsupported format never inherits access', async (t) => {
  const { home, path, read } = await fixture(t)
  await writeFile(path, 'revised')
  assert.equal(await (await read()).text(), 'revised')
  const other = join(home, 'other.txt')
  await rename(path, other)
  await writeFile(path, 'replacement')
  assert.equal((await read()).status, 404)
  await rm(path)
  if (process.platform !== 'win32') {
    await symlink(other, path)
    assert.equal(await selectFile(path), undefined)
    assert.equal((await read()).status, 404)
    await rm(path)
    await link(other, path)
    assert.equal(await selectFile(path), undefined)
    assert.equal((await read()).status, 404)
    await rm(path)
  }
  await mkdir(path)
  assert.equal(await selectFile(path), undefined)
  assert.equal((await read()).status, 404)
  assert.equal(await selectFile(join(home, 'a.app')), undefined)
  assert.equal(await selectFile('file.txt'), undefined)
  assert.equal(await selectFile(join(home, '.secret.txt')), undefined)
})

test('a grant belongs to one local Profile and lasts across restarts only for a retained tab or archive', async (t) => {
  const { home, address, file } = await fixture(t)
  const data = createWorkspace()
  const { id: spaceId, profileId } = data.spaces[0]
  const tab = openTab(data, address.url, { spaceId, zone: 'today' })
  validateWorkspace(data)
  for (const item of [JSON.stringify(project(data)), exportBookmarks(data), exportMarkdown(data)]) {
    assert.ok(!item.includes(address.id))
    assert.ok(!item.includes(address.title))
  }
  let library = new LibraryDB(home)
  library.rememberDocument(profileId, file)
  library.close()
  library = new LibraryDB(home)
  library.pruneNavigation(data)
  assert.deepEqual(library.document(profileId, file.id), file)
  assert.equal(library.document('different', file.id), undefined)
  closeItem(data, tab.id, spaceId)
  library.pruneNavigation(data)
  assert.deepEqual(library.document(profileId, file.id), file)
  data.archive = []
  library.pruneNavigation(data)
  assert.equal(library.document(profileId, file.id), undefined)
  library.rememberDocument(profileId, file)
  library.clearProfile(profileId)
  assert.equal(library.document(profileId, file.id), undefined)
  library.close()
})

test('Finder and Internet shortcuts take only a direct web link, without granting the source', async (t) => {
  const { home } = await fixture(t)
  const file = join(home, 'Restaurant.WebLoc')
  const plist = (body: string) =>
    '<?xml version="1.0"?><plist version="1.0"><dict>' + body + '</dict></plist>'
  const value = '<key>URL</key><string>https://example.test/日本?a=1&amp;b=2#c</string>'
  const href = 'https://example.test/%E6%97%A5%E6%9C%AC?a=1&b=2#c'
  await writeFile(file, plist(value))
  assert.equal((await readWebLocation(file))?.url, href)
  assert.equal(await selectFile(file), undefined)
  // plistlib.FMT_BINARY for the same URL with a UTF-16BE string.
  await writeFile(
    file,
    Buffer.from(
      'YnBsaXN0MDDRAQJTVVJMbxAhAGgAdAB0AHAAcwA6AC8ALwBlAHgAYQBtAHAAbABlAC4AdABlAHMAdAAvZeVnLAA/AGEAPQAxACYAYgA9ADIAIwBjCAsPAAAAAAAAAQEAAAAAAAAAAwAAAAAAAAAAAAAAAAAAAFQ=',
      'base64',
    ),
  )
  assert.equal((await readWebLocation(file))?.url, href)
  const alias = join(home, 'Alias.webloc')
  await symlink(file, alias)
  assert.equal(await readWebLocation(alias), undefined)
  const other = join(home, 'Trip.url')
  await writeFile(
    other,
    Buffer.from('\ufeff[InternetShortcut]\r\nURL=' + href + '\r\nIconFile=unused.ico\r\n', 'utf16le'),
  )
  assert.equal((await readWebLocation(other))?.url, href)
  await writeFile(other, '[InternetShortcut]\nURL=https://example.org\nURL=https://example.net')
  assert.equal(await readWebLocation(other), undefined)
  for (const body of [
    value + value,
    '<key>URL</key><array><string>https://example.org</string></array>',
    '<key>URL</key><data>Imh0dHBzOi8vZXhhbXBsZS5vcmci</data>',
    '<key>other</key><dict>' + value + '</dict>',
    '<key>URL</key><string>https://example.org/<string>b</string></string>',
    ...[
      'file:///Users/private',
      'data:,test',
      'javascript:void(0)',
      'arc://settings',
      'https://user@example.com',
      'https://example.org/\n?q=4',
    ].map((x) => '<key>URL</key><string>' + x + '</string>'),
  ]) {
    await writeFile(file, plist(body))
    assert.equal(await readWebLocation(file), undefined, body)
  }
  await writeFile(file, ' '.repeat(65536) + plist(value))
  assert.equal(await readWebLocation(file), undefined)
})

test('a failed batch leaves no new document grants in the library', async (t) => {
  const { home, file } = await fixture(t)
  const db = new LibraryDB(home)
  try {
    assert.throws(() => db.rememberDocuments('Work', [file, file]))
    assert.equal(db.document('Work', file.id), undefined)
    db.rememberDocuments('Work', [file])
    assert.deepEqual(db.document('Work', file.id), file)
    assert.equal(db.document('Private', file.id), undefined)
  } finally {
    db.close()
  }
})

test('XHTML keeps its XML MIME type and Switch retains only the filename', async (t) => {
  const { home } = await fixture(t)
  for (const name of ['Chapter 2.XHTML', 'Index.xht']) {
    const path = join(home, name)
    const page = '<html xmlns="http://www.w3.org/1999/xhtml"><body>Hello</body></html>'
    await writeFile(path, page)
    const selected = await selectFile(path)
    assert.ok(selected)
    const response = await readDocument(new Request(selected.address.url), selected.file)
    assert.equal(response.headers.get('Content-Type'), 'application/xhtml+xml')
    assert.match(response.headers.get('Content-Security-Policy')!, /default-src 'none'/)
    assert.equal(await response.text(), page)
    assert.equal(importedFilename('file:///Older/Folder/' + encodeURIComponent(name)), name)
  }
})

test('Finder references are resolved only for exact local file IDs, before checking the file type', () => {
  const ref = '/.file/id=6571367.247954'
  const renamed = '/Users/test/Downloads/Rome #2.html'
  const called: string[] = []
  const resolve = (id: string) => {
    called.push(id)
    return renamed
  }
  assert.equal(selectedPath(renamed, resolve), renamed)
  for (const path of [
    null,
    0,
    {},
    '',
    'id=42.2',
    'file:///Users/test/Downloads/name.html',
    '/.file/id=2',
    '/.file/id=1.2/other.html',
    ref + '.html',
    ref + '/../x.txt',
    ref + '?x',
    ref + '#path',
    ref + '\0x',
    'file://other.local' + ref,
    'file:///.file/id=1%2E2',
    '/.file/id=100000000000000000000.1',
  ])
    assert.equal(selectedPath(path, resolve), undefined)
  assert.deepEqual(called, [])
  for (const value of [ref, 'file://' + ref, 'file://localhost' + ref]) {
    assert.equal(selectedPath(value, resolve), renamed)
  }
  assert.deepEqual(called, [ref, ref, ref])
  for (const result of [undefined, '', ref, '//server/name.txt', 'name.txt', renamed + '\0hidden']) {
    assert.equal(
      selectedPath(ref, () => result),
      undefined,
    )
  }
})
