import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, symlink, rename, mkdir, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectFile, readDocument } from '../../src/main/fileReader'
import { LibraryDB } from '../../src/main/storage'
import { project } from '../../src/main/sync/sidebar'
import { localFile, fileAddress, filePartition, fileHint } from '../../src/shared/localFile'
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
