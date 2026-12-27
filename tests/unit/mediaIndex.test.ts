import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { mkdtemp, mkdir, readFile, writeFile, rm, link, symlink, rename } from 'node:fs/promises'
import { importedPathKey, hiddenPathKey } from '../../src/main/hiddenMedia'
import { MediaIndex, mediaRange, matchesFormat } from '../../src/main/mediaIndex'
import {
  recentScreenshots,
  recentImages,
  screenshotLifetime,
  mediaUrl,
  type LocalMedia,
  type LibraryMedia,
} from '../../src/shared/libraryMedia'

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'library-media-'))
  const desktop = join(home, 'Desktop'),
    screenshots = join(home, 'Screenshots')
  await mkdir(desktop)
  await mkdir(screenshots)
  let scans = 0
  const locations = {
    folders: () => {
      scans++
      return { desktop, screenshots }
    },
    isScreenshot: (path: string) => basename(path).startsWith('Marked'),
  }
  const create = () => new MediaIndex(home, locations, () => {})
  const index = create()
  t.after(async () => {
    index.close()
    await rm(home, { recursive: true, force: true })
  })
  return { home, desktop, screenshots, index, create, scans: () => scans }
}
test('imported exclusions match NFC path strings or local URLs without allowing a broad or remote rule', () => {
  assert.equal(
    importedPathKey('file:///Users/one/Desktop/a%20file.png', false),
    hiddenPathKey('/Users/one/Desktop/a file.png'),
  )
  assert.equal(importedPathKey('/Users/one/Cafe\u0301/', true), hiddenPathKey('/Users/one/Café', true))
  assert.notEqual(hiddenPathKey('/Users/one/Desktop', true), hiddenPathKey('/Users/one/Desktop'))
  for (const bad of [
    null,
    1,
    {},
    '',
    'known.png',
    '/',
    '//',
    '/Users/one/../two',
    '/tmp/\0',
    'file://other/shared',
    'file:///Users/a#foo',
    'file:///Users/one%2Ftwo',
    'https://example.com/a',
    '/'.repeat(8193),
  ]) {
    assert.equal(importedPathKey(bad, true), undefined)
  }
})
test('hidden paths avoid scans while sharing is off and keep hiding the original location across replacements', async (t) => {
  const { desktop, screenshots, index, create, scans, home } = await fixture(t)
  const file = join(desktop, 'A private photo.png')
  const visible = join(desktop, 'Visible.png')
  await writeFile(file, png)
  await writeFile(visible, png)
  await writeFile(join(screenshots, 'Marked screenshot.png'), png)
  const excludes = [hiddenPathKey(file), hiddenPathKey(screenshots, true)]
  index.exclude([], excludes)
  index.exclude([], excludes)
  assert.equal((await index.read()).hidden, 2)
  assert.equal(scans(), 0)
  assert.equal((await readFile(join(home, 'Media.json'), 'utf8')).includes('private photo'), false)
  index.close()
  const restored = create()
  try {
    restored.enable(true)
    assert.deepEqual(
      (await restored.read()).files.map((f) => f.name),
      ['Visible.png'],
    )
    await rename(file, join(desktop, 'Moved.png'))
    await writeFile(file, png)
    assert.deepEqual((await restored.read(true)).files.map((f) => f.name).sort(), [
      'Moved.png',
      'Visible.png',
    ])
    restored.clearHidden()
    const after = await restored.read()
    assert.equal(after.hidden, 0)
    assert.equal(after.files.length, 4)
  } finally {
    restored.close()
  }
})
test('switch exclusions can only narrow existing sources and never scan a folder on their own', async (t) => {
  const { index, scans, create } = await fixture(t)
  index.toggle('documents')
  index.exclude(['desktop', 'screenshots'])
  index.exclude(['desktop', 'screenshots'])
  assert.deepEqual((await index.read()).sources, ['captures', 'downloads'])
  index.close()
  const restored = create()
  try {
    assert.equal((await restored.read()).enabled, false)
    assert.equal(scans(), 0)
    restored.enable(true)
    restored.exclude(['captures'])
    const state = await restored.read()
    assert.equal(state.enabled, true)
    assert.deepEqual(state.sources, ['downloads'])
  } finally {
    restored.close()
  }
})
test('a new or malformed Media preference never looks up system folders, including after a source change', async (t) => {
  const { home, index, scans, create } = await fixture(t)
  assert.equal((await index.read()).enabled, false)
  index.toggle('downloads')
  assert.equal((await index.read(true)).files.length, 0)
  await writeFile(join(home, 'Media.json'), '{ "enabled":true, "sources":"desktop" }')
  const other = create()
  assert.equal((await other.read()).enabled, false)
  other.close()
  assert.equal(scans(), 0)
})
test('screenshots follow metadata across folders, independently of regular pictures and the Desktop toggle', async (t) => {
  const { desktop, screenshots, index } = await fixture(t)
  await writeFile(join(desktop, 'Screenshot 2026-12-16.png'), png)
  await writeFile(join(desktop, 'Marked copy.PNG'), png)
  await writeFile(join(screenshots, 'Marked.mov'), Buffer.from('000000146674797071742020', 'hex'))
  await writeFile(join(screenshots, 'Personal.png'), png)
  index.enable(true)
  const files = (await index.read()).files
  assert.equal(files.length, 3)
  assert.deepEqual(
    files.filter((x) => x.movie).map((x) => x.name),
    ['Marked.mov'],
  )
  assert.deepEqual(
    files.filter((x) => x.source === 'desktop').map((x) => x.name),
    ['Screenshot 2026-12-16.png'],
  )
  assert.equal(recentScreenshots(files, Date.now() + 1).length, 2)
  index.toggle('desktop')
  assert.equal((await index.read()).files.length, 2)
  index.toggle('screenshots')
  assert.deepEqual((await index.read()).files, [])
  index.toggle('desktop')
  assert.deepEqual(
    (await index.read()).files.map((x) => x.name),
    ['Screenshot 2026-12-16.png'],
  )
})
test('file references skip hidden files, nested items, hard and symbolic links, executables, and paths in requests', async (t) => {
  const { desktop, index, home } = await fixture(t)
  const nested = join(desktop, 'Nested')
  await mkdir(nested)
  const external = join(home, 'Other.png')
  await writeFile(external, png)
  await writeFile(join(nested, 'test.png'), png)
  await writeFile(join(desktop, '.heic.jpg'), png)
  await writeFile(join(desktop, 'executable.png'), png, { mode: 0o755 })
  await writeFile(join(desktop, 'data.svg'), '<svg/>')
  await symlink(external, join(desktop, 'linked.png'))
  await link(external, join(desktop, 'again.png'))
  await writeFile(join(desktop, 'forged.png'), 'plain text masquerading as an image')
  index.enable(true)
  const { files } = await index.read()
  assert.deepEqual(
    files.map((item) => item.name),
    ['forged.png'],
  )
  await assert.rejects(index.file(files[0].id), /Unsupported media/)
  await assert.rejects(index.file(external))
  assert.ok(!JSON.stringify(files).includes(home))
})
test('turning Media off invalidates a live stream and every old ID, even after re-enabling', async (t) => {
  const { desktop, index } = await fixture(t)
  await writeFile(join(desktop, 'sample.png'), png)
  index.enable(true)
  const { id } = (await index.read()).files[0]
  const opened = await index.file(id)
  await opened.handle.close()
  assert.equal(opened.signal.aborted, false)
  index.enable(false)
  assert.equal(opened.signal.aborted, true)
  assert.deepEqual((await index.read()).files, [])
  await assert.rejects(index.file(id))
  index.enable(true)
  assert.notEqual((await index.read()).files[0].id, id)
  await assert.rejects(index.file(id))
})
test('replacement at the same path cannot reuse a reference or a hidden-file entry', async (t) => {
  const { home, desktop, index, create } = await fixture(t)
  const target = join(desktop, 'Personal.png')
  await writeFile(target, png)
  index.enable(true)
  const first = (await index.read()).files[0]
  await rename(target, join(home, 'Old.png'))
  await writeFile(target, png)
  await assert.rejects(index.file(first.id), /changed/)
  const row = (await index.read(true)).files[0]
  assert.notEqual(row.id, first.id)
  index.hide(row.id)
  index.close()
  const next = create()
  try {
    assert.equal((await next.read()).files.length, 0)
    assert.ok(!(await readFile(join(home, 'Media.json'), 'utf8')).includes('Personal'))
    await rename(target, join(home, 'Hidden.png'))
    await writeFile(target, png)
    assert.equal((await next.read(true)).files.length, 1)
    next.clearHidden()
    assert.equal((await next.read()).hidden, 0)
  } finally {
    next.close()
  }
})
test('the tray cuts off at one day, at the millisecond, and omits future captures', () => {
  const now = 2 * screenshotLifetime
  const rows: LocalMedia[] = [-1, 0, 1, screenshotLifetime, screenshotLifetime + 1].map((age, i) => ({
    id: String(i),
    source: 'screenshots',
    name: 'Test.png',
    movie: false,
    created: now - age,
  }))
  assert.deepEqual(
    recentScreenshots(rows, now).map((item) => item.id),
    ['1', '2'],
  )
})
test('recent Arc Captures follow the active Profile, source choices and the screenshot clock without enabling folder access', () => {
  const now = 2 * screenshotLifetime
  const capture = (id: string, age = 0, profileId = 'work') => ({
    id,
    created: now - age,
    name: 'A Capture',
    profileId,
    url: 'https://example.com/',
  })
  const local: LibraryMedia = {
    enabled: false,
    sources: ['captures', 'screenshots'],
    files: [
      { id: 'mac', source: 'screenshots', name: 'Mac screenshot', movie: false, created: now - 1 },
      { id: 'photo', source: 'desktop', name: 'A photo', movie: false, created: now },
    ],
    blocked: [],
    hidden: 0,
  }
  const items = [
    capture('yesterday', screenshotLifetime),
    capture('private', 0, 'home'),
    capture('older', screenshotLifetime - 1),
    capture('new'),
    capture('future', -1),
  ]
  const ids = (state?: LibraryMedia) => recentImages(state, items, 'work', now).map((i) => i.id)
  assert.deepEqual(ids(), [])
  assert.deepEqual(ids(local), ['new', 'older'])
  local.enabled = true
  assert.deepEqual(ids(local), ['new', 'mac', 'older'])
  local.sources = ['captures']
  assert.deepEqual(ids(local), ['new', 'older'])
  local.sources = ['screenshots']
  assert.deepEqual(ids(local), ['mac'])
  local.enabled = false
  assert.deepEqual(ids(local), [])
  assert.equal(mediaUrl(items[3]), 'arc-media://new')
  assert.equal(mediaUrl(items[3], true), 'arc-media://new/thumbnail')
  assert.equal(mediaUrl(local.files[0], true), 'arc-media://local/mac/thumbnail')
})
test('video reads support normal and suffix byte ranges and reject unsatisfiable or combined requests', () => {
  assert.deepEqual(mediaRange(null, 48), { start: 0, end: 47, status: 200 })
  assert.deepEqual(mediaRange('bytes=0-1', 48), { start: 0, end: 1, status: 206 })
  assert.deepEqual(mediaRange('bytes=20-', 48), { start: 20, end: 47, status: 206 })
  assert.deepEqual(mediaRange('bytes=-3', 48), { start: 45, end: 47, status: 206 })
  assert.deepEqual(mediaRange('bytes=46-51', 48), { start: 46, end: 47, status: 206 })
  for (const invalid of ['bytes=48-', 'bytes=10-8', 'bytes=-0', 'bytes=-', 'bytes=1-2,3-4', 'anything'])
    assert.equal(mediaRange(invalid, 48), undefined)
  assert.ok(matchesFormat(png, 'image/png'))
  assert.ok(!matchesFormat(png, 'video/mp4'))
  assert.ok(!matchesFormat(Buffer.alloc(0), 'image/png'))
})
