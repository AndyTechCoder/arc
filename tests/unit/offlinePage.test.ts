import test from 'node:test'
import assert from 'node:assert/strict'
import { join, basename, dirname } from 'node:path'
import { mkdtemp, mkdir, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { archiveParts } from '../../src/main/archiveMime'
import { prepareArchive } from '../../src/main/archiveMarkup'
import { loadResources } from '../../src/main/archiveResources'
import { selectFile } from '../../src/main/fileReader'
import { saveArchive } from '../../src/main/pageArchive'
import { LibraryDB } from '../../src/main/storage'

const root = 'arc-file://example/resources/'
const decode = (part: { data: Uint8Array } | null) => part && new TextDecoder().decode(part.data)
const message = [
  'MIME-Version: 1.0',
  'Content-Type: multipart/related; start="<main>";',
  ' boundary="Part 1"',
  'Snapshot-Content-Location: https://news.example/issue/',
  '',
  'MIME preamble',
  '--Part 1',
  'Content-ID: <image>',
  'Content-Type: image/png',
  'Content-Transfer-Encoding: base64',
  'Content-Location: image.png',
  '',
  'YWJjZA==',
  '--Part 1',
  'Content-ID: <main>',
  'Content-Location: page.html',
  'Content-Type: text/html; charset="utf-8"',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  '<!doctype html><meta http-equiv=3D"refresh" content=3D"0; url=3D/leave">',
  '<link rel=3D"stylesheet" href=3D"theme/site.css"><link rel=3D"preload" href=3D"/spy">',
  '<h1 onclick=3D"run()">Caf=C3=A9 =',
  'news</h1>',
  '<script>alert(1)</script><iframe src=3D"/embed"></iframe>',
  '<img src=3D"cid:image" srcset=3D"image.png 1x, absent.png 2x">',
  '<img src=3D"https://other.example/spy">',
  '<a href=3D"../" ping=3D"/spy" target=3D"_blank">Home</a>',
  '<a href=3D"javascript:run()">Bad link</a>',
  '<a href=3D"#topic">Contents</a>',
  '--Part 1',
  'Content-Location: theme/site.css',
  'Content-Type: text/css',
  '',
  '@import "more.css"; h1{ background:url(../image.png#top) }',
  'p{background:url(//other.example/spy)}',
  '--Part 1',
  'Content-Location: theme/more.css',
  'Content-Type: text/css',
  '',
  'img{display:block}',
  '--Part 1--',
  'trailer',
].join('\r\n')

test('a folded MIME archive resolves the main Content-ID, relative CSS and local assets only', () => {
  for (const raw of [message, message.replaceAll('\r\n', '\n')]) {
    const parts = archiveParts(Buffer.from(raw))
    assert.equal(parts[0].url, 'https://news.example/issue/page.html')
    const output = prepareArchive(parts, root)
    assert.equal(output.length, 4)
    assert.equal(decode(output[1]), 'abcd')
    const html = decode(output[0])!
    assert.match(html, /Café news/)
    assert.ok(html.includes('href="' + root + '2"'))
    assert.ok(html.includes('src="' + root + '1" srcset="' + root + '1 1x"'))
    assert.ok(html.includes('<a href="https://news.example/">Home</a>'))
    assert.ok(html.includes('<a href="#topic">Contents</a>'))
    assert.doesNotMatch(html, /onclick|script|iframe|spy|target=|ping=|bad\.js|refresh|absent/)
    const css = decode(output[2])!
    assert.ok(css.includes('@import url("' + root + '3")'))
    assert.ok(css.includes('url("' + root + '1#top")'))
    assert.doesNotMatch(css, /spy/)
  }
})

test('incomplete snapshots, unknown encodings, unsupported roots and extreme nesting are rejected', () => {
  for (const bad of [
    '',
    message.replace('multipart/related', 'multipart/mixed'),
    message.replace('Part 1--', 'Part 1'),
    message.replace('start="<main>"', 'start="<unavailable>"'),
    message.replace('text/html', 'application/octet-stream'),
    message.replace('quoted-printable', 'bad-transfer'),
  ])
    assert.throws(() => archiveParts(Buffer.from(bad)))
  assert.throws(
    () =>
      prepareArchive(
        [
          {
            type: 'text/html',
            url: 'https://example.test/',
            data: Buffer.from('<span>'.repeat(500)),
          },
        ],
        root,
      ),
    /deeply nested/,
  )
})

test('offline pages accept their recorded companion files in one Profile and ignore replacements', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'arc-companion-'))
  const db = new LibraryDB()
  t.after(async () => {
    db.close()
    await rm(home, { recursive: true, force: true })
  })
  const path = join(home, 'Travel & food #7.html')
  const body = '<p>Issue</p>'
  const { manifest, resources } = await saveArchive(
    path,
    'HTMLComplete',
    async (output) => {
      const directory = join(dirname(output), basename(output, '.html') + '_files')
      await mkdir(directory)
      await writeFile(join(directory, 'style.css'), 'body{color:green}')
      await writeFile(join(directory, 'graph'), '<svg width="2"/>')
      await writeFile(join(directory, 'app.js'), 'alert(1)')
      await writeFile(join(directory, 'frame.html'), '<p>embedded</p>')
      await writeFile(output, body)
    },
    () => true,
  )
  assert.ok(manifest && resources)
  const { file, address } = (await selectFile(path))!
  const item = {
    id: 'download',
    profileId: 'work',
    path,
    name: basename(path),
    source: 'https://example.test/',
    size: body.length,
    bytes: body.length,
    started: 1,
    state: 'completed' as const,
  }
  db.saveDownload(item, manifest)
  assert.equal(db.savedResources('home', file), undefined)
  assert.deepEqual(db.savedResources('work', file), manifest)
  assert.deepEqual(db.downloads('work'), [item])
  const read = async () =>
    (
      await loadResources(
        address.url,
        file,
        db.savedResources('work', file),
        Buffer.from(body),
        new AbortController().signal,
      )
    )
      .map((a) => a.type)
      .sort()
  await writeFile(join(resources, 'unrelated.jpg'), 'not in the manifest')
  assert.deepEqual(await read(), ['image/svg+xml', 'text/css', 'text/html'])
  const style = join(resources, 'style.css')
  await writeFile(style, 'body{color:darkred}')
  assert.deepEqual(await read(), ['image/svg+xml', 'text/html'])
  const graph = join(resources, 'graph')
  await rename(graph, join(home, 'graph'))
  await symlink(join(home, 'graph'), graph)
  assert.deepEqual(await read(), ['text/html'])
  await unlink(graph)
  await rename(join(home, 'graph'), graph)
  assert.deepEqual(await read(), ['image/svg+xml', 'text/html'])
  await rename(resources, resources + '.old')
  await symlink(resources + '.old', resources)
  assert.deepEqual(await read(), ['text/html'])
  await unlink(resources)
  await rename(resources + '.old', resources)
  await writeFile(path, 'updated document')
  assert.deepEqual(await read(), ['text/html'])
  db.forgetDownload(item.id)
  assert.equal(db.savedResources('work', file), undefined)
  db.saveDownload(item, manifest)
  db.clearProfile('work')
  assert.equal(db.savedResources('work', file), undefined)
})

test('escaped folder names in Complete saves match captured resources and in-page links stay local', () => {
  const page = 'arc-file://example/News%20%26%20City.html'
  const result = prepareArchive(
    [
      {
        url: page,
        type: 'text/html',
        data: Buffer.from(
          '<img src="News%20&amp;%20City_files/m%20n.png"><a href="' + page + '#top">Top</a>',
        ),
      },
      {
        url: 'arc-file://example/News%20%26%20City_files/m%20n.png',
        type: 'image/png',
        data: Buffer.from('image'),
      },
    ],
    root,
  )
  const html = decode(result[0])!
  assert.ok(html.includes('src="' + root + '1"'))
  assert.ok(html.includes('href="#top"'))
})
