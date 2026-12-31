import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enablePatches } from 'immer'
import { strToU8, zipSync } from 'fflate'
import { pixel } from '../arcSwitch'
import { noteArchive, noteFile } from '../../src/shared/notes'
import { assignNotes, revisedTargets } from '../../src/shared/switchNotes'
import type { Note } from '../../src/shared/types'
import { applyWorkspacePatches } from '../../src/shared/archivePatches'
import { createWorkspace, openTab, newProfile, validateWorkspace, uid } from '../../src/shared/workspace'
import { readNoteFiles } from '../../src/main/arcSwitch/noteExport'
import { previewNotes, notePatches } from '../../src/main/arcSwitch/notePlan'
import type { NotePlan } from '../../src/main/arcSwitch/noteWorker'

enablePatches()
function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'arc-notes-export-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function save(name: string, value: Uint8Array | string) {
    const path = join(root, name)
    writeFileSync(path, value)
    return path
  }
  return { root, save }
}

test('round trip the entire Notes export without losing punctuation, nested headings or accents', async (t) => {
  const { root, save } = folder(t)
  const note: Note = {
    id: uid(),
    type: 'note',
    profileId: uid(),
    title: 'Wed / Thu',
    body: '# Café\n\n☕',
    updated: 1,
  }
  const bytes = noteArchive([
    note,
    { ...note, body: '' },
    { ...note, title: 'Cafe\u0301', body: 'x'.repeat(1_000_000) },
  ])
  const file = save('Arc-Notes-Export-1.zip', bytes)
  const { notes, skipped } = await readNoteFiles([file])
  assert.equal(skipped, 0)
  assert.equal(notes.length, 3)
  assert.deepEqual(notes[0], { name: 'Wed Thu.md', title: 'Wed / Thu', body: note.body })
  assert.deepEqual(notes[1], { name: 'Wed Thu (2).md', title: 'Wed / Thu', body: '' })
  assert.equal(notes[2].body.length, 1_000_000)
  assert.deepEqual(new Uint8Array(readFileSync(file)), bytes)
  assert.deepEqual(readdirSync(root), ['Arc-Notes-Export-1.zip'])
})

test('folders stay virtual, Finder metadata disappears and unreadable content is counted', async (t) => {
  const { root, save } = folder(t)
  const bytes = zipSync({
    'Notes/Map.MARKDOWN': strToU8('\ufeff# Title\r\n\r\nRoad\r\n'),
    'Notes/Other.txt': strToU8('# Title\n\nNot Markdown'),
    'Notes/Trip.md': strToU8('# Heading\nActual text'),
    'Notes/Other.md': [strToU8('../unrelated.txt'), { os: 3, attrs: 0xa1ff0000 }],
    'Notes/Image.png': new Uint8Array(4),
    'Notes/Rich.rtf': strToU8('document'),
    'Notes/.DS_Store': new Uint8Array(10),
    'Notes/._Trip.md': strToU8('ignore'),
    '__MACOSX/Trip.md': strToU8('ignore'),
    'Notes/NUL.txt': strToU8('N\0'),
    'Notes/Bad.md': new Uint8Array([0xff]),
  })
  const file = save('Arc.ZIP', bytes)
  assert.deepEqual(await readNoteFiles([file]), {
    notes: [
      { name: 'Notes/Map.MARKDOWN', title: 'Title', body: 'Road\r\n' },
      { name: 'Notes/Other.txt', title: 'Other', body: '# Title\n\nNot Markdown' },
      { name: 'Notes/Trip.md', title: 'Trip', body: '# Heading\nActual text' },
    ],
    skipped: 5,
  })
  assert.deepEqual(readdirSync(root), ['Arc.ZIP'])
})

test('only explicitly selected regular files can supply Note text', async (t) => {
  const { root, save } = folder(t)
  const first = save('First.txt', 'ok')
  const last = save('Last.md', '# Memo\n\nItem')
  const { notes } = await readNoteFiles([last, first])
  assert.deepEqual(
    notes.map((n) => n.title),
    ['Memo', 'First'],
  )
  const link = join(root, 'Link.md')
  symlinkSync(first, link)
  await assert.rejects(readNoteFiles([first, link]), /regular file/)
  await assert.rejects(readNoteFiles([first, join(root, 'Missing.zip')]), /incomplete or damaged/)
  await assert.rejects(readNoteFiles([save('A.html', 'ok')]), /plain text/)
  await assert.rejects(readNoteFiles([save('A.md', '\0')]), /UTF-8/)
  await assert.rejects(readNoteFiles([save('A.txt', 'a'.repeat(1_000_001))]), /2 MB/)
  await assert.rejects(readNoteFiles(Array(1001).fill(first)), /1,000/)
})

test('malformed ZIPs and oversized entries fail as a whole before producing any choices', async (t) => {
  const { root, save } = folder(t)
  const zip = (value: Uint8Array) => readNoteFiles([save('Notes.zip', value)])
  const first = { 'Short.md': strToU8('Short') }
  await assert.rejects(zip(zipSync({ ...first, '../outside.md': strToU8('Unsafe') })))
  await assert.rejects(
    zip(zipSync({ ...first, 'Large.txt': new Uint8Array(2 * 1024 * 1024 + 1) })),
    /2 MB/,
  )
  const normal = zipSync(first)
  await assert.rejects(zip(normal.slice(0, -4)))
  const directory = Buffer.from(normal).indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
  assert.ok(directory > 0)
  normal[directory + 16] ^= 0x40
  await assert.rejects(zip(normal), /damaged/)
  assert.deepEqual(readdirSync(root), ['Notes.zip'])
})

function example() {
  const data = createWorkspace()
  const a = data.profiles[0]
  const b = newProfile('Work')
  data.profiles.push(b)
  data.spaces[1].profileId = b.id
  function link(index: number, title: string) {
    const id = uid()
    const profile = data.profiles[index]
    profile.pendingDocuments ??= {}
    profile.pendingDocuments[id] = { type: 'note', title }
    openTab(data, 'arc://note/' + id, { spaceId: data.spaces[index].id, zone: 'pinned' }, title)
    return id
  }
  const owners = [a.id, b.id]
  const note = (title: string, body: string) => ({ name: title + '.md', title, body })
  const plan: NotePlan = {
    receipt: uid(),
    profileId: a.id,
    skipped: 1,
    notes: [
      note('Café', 'private contents'),
      note('Home', 'morning'),
      note('Home', 'evening'),
      note('Copy', 'A'),
    ],
  }
  return { data, a, b, owners, plan, link }
}

test('Notes review reconnects only a unique live title, with decisions scoped to the switch receipt', () => {
  const { data, a, b, plan, owners, link } = example()
  const cafe = link(1, 'Cafe\u0301')
  const home = link(0, 'Home')
  link(1, 'Unrelated')
  a.pendingDocuments![uid()] = { type: 'note', title: 'Copy' }
  const preview = previewNotes(data, owners, plan, uid())
  assert.equal(preview.skipped, 1)
  assert.ok(!JSON.stringify(preview).includes('private contents'))
  assert.deepEqual(
    preview.links.map((v) => v.id),
    [cafe, home],
  )
  assert.deepEqual(
    preview.items.map((v) => v.target),
    [cafe, '', '', a.id],
  )
  assert.deepEqual(
    preview.items.map((v) => v.ambiguous),
    [false, true, true, false],
  )
  assert.equal(previewNotes(data, [a.id], plan, uid()).items[0].target, a.id)
  const { patches, added, attached } = notePatches(data, owners, plan, preview, [cafe, home, '', b.id])
  assert.equal(added, 3)
  assert.equal(attached, 2)
  assert.deepEqual(data.docs, {})
  const next = validateWorkspace(applyWorkspacePatches(data, patches))
  assert.equal(next.docs[cafe].profileId, b.id)
  assert.equal(next.docs[home].profileId, a.id)
  assert.equal(next.profiles[1].pendingDocuments?.[cafe], undefined)
  assert.equal(next.items, data.items)
  const again = previewNotes(next, owners, plan, uid())
  assert.deepEqual(
    again.items.map((v) => v.repeated),
    [true, true, false, true],
  )
  const duplicates = notePatches(next, owners, plan, again, [b.id, a.id, '', a.id])
  assert.deepEqual([duplicates.added, duplicates.attached, duplicates.repeated], [1, 0, 2])
})

test('stale or conflicting link and Profile choices never make a partial edit', () => {
  const { data, a, b, plan, owners, link } = example()
  const home = link(1, 'Home')
  link(0, 'Home')
  const preview = previewNotes(data, owners, plan, uid())
  const apply = (targets: string[], allowed = owners) =>
    notePatches(data, allowed, plan, preview, targets)
  assert.throws(() => apply([]))
  assert.throws(() => apply([a.id, home, home, b.id]), /different sidebar link/)
  assert.throws(() => apply([home, '', '', a.id]), /changed/)
  assert.throws(() => apply([a.id, home, '', b.id], [a.id]), /changed/)
  assert.throws(() => apply([a.id, b.id, '', 'not-in-receipt']), /changed/)
  assert.throws(() => apply([a.id, link(0, 'Home'), '', '']), /changed/)
  delete b.pendingDocuments![home]
  assert.throws(() => apply([a.id, home, '', '']), /changed/)
  assert.deepEqual(data.docs, {})
})

test('HTML Notes keep semantic and Cocoa styles, preformatted whitespace and only safe links', async (t) => {
  const { root, save } = folder(t)
  const html =
    '<html><head><title>Café &amp; 🚂</title><style>' +
    'span.s1 {font: italic bold 16px Helvetica; text-decoration:underline;}' +
    'p.p2 {display:none;}' +
    '</style></head>\n<body><h1>Café &amp; 🚂</h1>\n' +
    '<p class="p2">Hidden</p><p>Meet <span class="s1">Zoë</span> &amp; <strong>Lee</strong>.</p>\n' +
    '<p><a href="https://guide.test/path?q=one&amp;y=2">Map</a><br><del>Taxi</del></p>' +
    '<ol><li>Walk</li><li>Train</li></ol><pre>  🌄   dawn\n  night</pre></body></html>'
  const bytes = zipSync({
    'Notes/4.HTML': strToU8(html),
    'Empty.htm': strToU8('<script>run()</script>'),
  })
  const picked = save('Arc-Notes-Export-2.zip', bytes)
  const result = await readNoteFiles([picked])
  assert.equal(result.skipped, 1)
  const [note] = result.notes
  assert.equal(note.title, 'Café & 🚂')
  assert.equal(note.body, 'Meet Zoë & Lee.\nMap\nTaxi\nWalk\nTrain\n  🌄   dawn\n  night')
  assert.deepEqual(
    note.formats?.map((f) => [f.type, note.body.slice(f.location, f.location + f.length)]),
    [
      ['bold', 'Zoë'],
      ['italic', 'Zoë'],
      ['underline', 'Zoë'],
      ['bold', 'Lee'],
      ['link', 'Map'],
      ['strikethrough', 'Taxi'],
      ['orderedList', 'Walk'],
      ['orderedList', 'Train'],
    ],
  )
  assert.equal(note.formats?.find((f) => f.type === 'link')?.url, 'https://guide.test/path?q=one&y=2')
  assert.deepEqual(new Uint8Array(readFileSync(picked)), bytes)
  assert.deepEqual(readdirSync(root), ['Arc-Notes-Export-2.zip'])
})

test('inert HTML import never materializes a stylesheet, code, hidden controls or remote images', async (t) => {
  const { save } = folder(t)
  const html =
    '<article><h1>My trip</h1><h2>Day 1</h2>' +
    '<script src="https://bad.test">boom()</script><style>body{background:url(https://bad.test)}</style>' +
    '<object>Private</object><iframe srcdoc="Private">Private</iframe><template>Private</template>' +
    '<svg><title>Private</title></svg><form><input value=Private>Private</form>' +
    '<div aria-hidden=true>Private</div><div hidden>Private</div>' +
    '<a href="javascript:boom()">One</a> <a href="file:///x">Two</a> <a href="//bad.test">Three</a>' +
    '<img src="https://bad.test/a.png" alt=" sky"><img src="data:image/svg+xml,bad"></article>'
  const { notes } = await readNoteFiles([save('note.htm', html)])
  assert.equal(notes[0].title, 'My trip')
  assert.equal(notes[0].body, 'Day 1\nOne Two Three sky')
  assert.deepEqual(notes[0].formats, [{ type: 'h2', location: 0, length: 5 }])
  assert.equal(notes[0].omitted, 5)
  assert.doesNotMatch(JSON.stringify(notes), /Private|bad\.test|file:|data:|boom/)
  await assert.rejects(readNoteFiles([save('deep.html', '<div>'.repeat(130) + 'x')]), /complex/)
})

test('formatted items stay private in review and different destinations are not mistaken for duplicates', async (t) => {
  const { data, a, owners, plan, link } = example()
  const { save } = folder(t)
  const id = link(0, 'Greece')
  const markup = (host: string) =>
    '<title>Greece</title><p><a href="https://' + host + '/secret">Read the guide</a></p>'
  const result = await readNoteFiles([save('one.html', markup('north.test'))])
  const file = { ...plan, ...result }
  const preview = previewNotes(data, owners, file, uid())
  assert.equal(preview.items[0].formatted, true)
  assert.equal(preview.items[0].target, id)
  assert.doesNotMatch(JSON.stringify(preview), /the guide|north\.test|secret|https?:/)
  const { patches } = notePatches(data, owners, file, preview, [id])
  const next = validateWorkspace(applyWorkspacePatches(data, patches))
  const doc = next.docs[id]
  assert.ok(doc.type === 'note')
  assert.equal(doc.formats?.[0].url, 'https://north.test/secret')
  assert.ok(previewNotes(next, owners, file, uid()).items[0].repeated)
  const other = { ...plan, ...(await readNoteFiles([save('two.htm', markup('south.test'))])) }
  const second = previewNotes(next, owners, other, uid())
  assert.equal(second.items[0].repeated, false)
  assert.equal(second.items[0].target, a.id)
  assert.equal(notePatches(next, owners, other, second, [a.id]).added, 1)
})

test('picture details stay out of review and saved copies with a different picture are distinct', async (t) => {
  const { data, owners, plan, link } = example()
  const { save } = folder(t)
  const id = link(0, 'Portrait')
  const png = pixel.toString('base64')
  const result = {
    ...plan,
    ...(await readNoteFiles([
      save('Portrait.html', '<p>A<img alt="First light" src="data:image/png;base64,' + png + '"></p>'),
    ])),
  }
  const preview = previewNotes(data, owners, result, uid())
  assert.equal(preview.items[0].images, 1)
  assert.doesNotMatch(JSON.stringify(preview), /First light|iVBOR/)
  const next = validateWorkspace(
    applyWorkspacePatches(data, notePatches(data, owners, result, preview, [id]).patches),
  )
  const doc = next.docs[id]
  assert.ok(doc.type === 'note')
  assert.deepEqual(doc.images, [{ location: 1, png, alt: 'First light' }])
  assert.ok(previewNotes(next, owners, result, uid()).items[0].repeated)
  delete result.notes[0].images
  assert.equal(previewNotes(next, owners, result, uid()).items[0].repeated, false)
})

test('a ZIP can supply local PNGs by relative name in either order, once per use, with no extraction', async (t) => {
  const { root, save } = folder(t)
  const zip = zipSync({
    'Notes/Map.html': strToU8(
      '<title>City</title><p>A <b><img alt="Bay" src="./Photos/Caf%C3%A9%201.PNG"></b> B<img src="map.png"></p>',
    ),
    'Notes/Photos/Cafe\u0301 1.PNG': pixel,
    'Notes/map.png': pixel,
    'Notes/New.htm': strToU8(
      '<img src="map.png"><img src="map.png"><img src="data:image/png;base64,' +
        pixel.toString('base64') +
        '">',
    ),
    'Notes/spare.png': pixel,
  })
  const file = save('Photos.zip', zip)
  const { notes, skipped } = await readNoteFiles([file])
  assert.equal(skipped, 1)
  assert.deepEqual(
    notes.map((n) => [n.title, n.body, n.omitted]),
    [
      ['City', 'A \ufffc B\ufffc', undefined],
      ['New', '\ufffc\ufffc\ufffc', undefined],
    ],
  )
  const png = pixel.toString('base64')
  assert.deepEqual(notes[0].images, [
    { location: 2, png, alt: 'Bay' },
    { location: 5, png },
  ])
  assert.deepEqual(
    notes[1].images,
    [0, 1, 2].map((location) => ({ location, png })),
  )
  assert.deepEqual(readdirSync(root), ['Photos.zip'])
  assert.deepEqual(new Uint8Array(readFileSync(file)), zip)
})

test('ZIP image references never escape the Note folder, inherit a base address, or read a file on disk', async (t) => {
  const { save } = folder(t)
  save('disk.png', pixel)
  const refs = [
    'disk.png',
    '../map.png',
    './nested/../map.png',
    '%2e%2e/map.png',
    '/map.png',
    '//map.png',
    'https://bad.test/map.png',
    'file:///map.png',
    'file:map.png',
    'blob:map.png',
    'map.png?q',
    'map.png#x',
    'nested%2fmap.png',
    'nested\\map.png',
    'nested%5cmap.png',
    '.hidden.png',
    'bad%.png',
    'sym.png',
    'MAP.png',
    'Cafe%CC%81.png',
    'huge.png',
    'fake.png',
  ]
  const html = '<p>Photo' + refs.map((src) => '<img src="' + src + '" alt="x">').join('') + '</p>'
  const bytes = zipSync({
    'Notes/Map.html': strToU8(html),
    'Notes/Base.html': strToU8('<base href="https://bad.test/"><p>Base<img src="map.png" alt="!"></p>'),
    'map.png': pixel,
    'Notes/map.png': pixel,
    'Notes/nested/map.png': pixel,
    'Notes/bad%.png': pixel,
    'Notes/.hidden.png': pixel,
    'Notes/fake.png': strToU8('<svg/>'),
    'Notes/sym.png': [pixel, { os: 3, attrs: 0xa1ff0000 }],
    'Notes/Café.png': pixel,
    'Notes/Cafe\u0301.png': pixel,
    'Notes/huge.png': new Uint8Array(2 * 1024 * 1024),
  })
  const result = await readNoteFiles([save('Guard.zip', bytes)])
  assert.deepEqual(
    result.notes.map((n) => [n.body, n.images, n.omitted]),
    [
      ['Photo' + 'x'.repeat(refs.length), undefined, refs.length],
      ['Base!', undefined, 1],
    ],
  )
  const htmlFile = save('Map.html', '<p>A<img src="disk.png" alt="B"></p>')
  assert.equal((await readNoteFiles([htmlFile])).notes[0].body, 'AB')
})

test('bad checksums matter only for requested pictures and repeated images obey Note limits', async (t) => {
  const { save } = folder(t)
  const file = (src: string) => {
    const bytes = zipSync({
      'A.png': pixel,
      'B.html': strToU8('<p>X' + src + '</p>'),
    })
    const directory = Buffer.from(bytes).indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
    bytes[directory + 16] ^= 0x40
    return save('CRC.zip', bytes)
  }
  assert.equal((await readNoteFiles([file('<template><img src="A.png"></template>')])).skipped, 1)
  await assert.rejects(readNoteFiles([file('<img src="A.png">')]), /damaged/)
  const zip = zipSync({
    'A.png': pixel,
    'B.png': pixel,
    'B.html': strToU8('<p>' + '<img src="A.png">'.repeat(64) + '<img src="B.png" alt="B"></p>'),
  })
  const result = await readNoteFiles([save('Repeated.zip', zip)])
  assert.equal(result.skipped, 1)
  assert.equal(result.notes[0].images?.length, 64)
  assert.equal(result.notes[0].omitted, 1)
  assert.ok(result.notes[0].body.endsWith('B'))
})

test('the Notes ZIP picture budget counts every reference even when all files share a PNG', async (t) => {
  const { save } = folder(t)
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const picture: Buffer = PNG.sync.write(new PNG({ width: 512, height: 512, fill: true }), {
    deflateLevel: 0,
  })
  const count = Math.floor((16 * 1024 * 1024) / picture.toString('base64').length)
  assert.ok(count > 8 && count < 16)
  const documents = Array.from({ length: count + 2 }, (_, index) => [
    index + '.html',
    strToU8('<img src="coast.png" alt="Bay">'),
  ])
  const bytes = zipSync({ 'coast.png': picture, ...Object.fromEntries(documents) })
  const { notes, skipped } = await readNoteFiles([save('Budget.zip', bytes)])
  assert.equal(skipped, 0)
  assert.equal(notes.length, count + 2)
  assert.equal(notes.filter((n) => n.images).length, count)
  assert.deepEqual(
    notes.slice(count).map((n) => [n.body, n.omitted]),
    [
      ['Bay', 1],
      ['Bay', 1],
    ],
  )
})

test('full-length exported bodies keep a separate title, UTF-8 bytes and HTML escapes', async (t) => {
  const { save } = folder(t)
  const base: Note = {
    id: uid(),
    type: 'note',
    profileId: uid(),
    title: 'T'.repeat(200),
    updated: 1,
    body: 'A'.repeat(1_000_000),
    formats: [{ type: 'bold', location: 999_998, length: 2 }],
  }
  const multilingual: Note = { ...base, title: '灣', body: '灣'.repeat(1_000_000), formats: undefined }
  const rich: Note = { ...base, title: 'T & T', body: '"'.repeat(350_000) + '日'.repeat(650_000) }
  const { notes } = await readNoteFiles([save('Maximum.zip', noteArchive([base, multilingual, rich]))])
  assert.equal(notes.length, 3)
  for (const [i, expected] of [base, multilingual, rich].entries()) {
    assert.equal(notes[i].title, expected.title)
    assert.equal(notes[i].body.length, expected.body.length)
    assert.ok(notes[i].body === expected.body)
    assert.deepEqual(notes[i].formats, expected.formats)
  }
  assert.equal(
    (await readNoteFiles([save('日.html', noteFile(rich).data)])).notes[0].body.length,
    1_000_000,
  )
  await assert.rejects(
    readNoteFiles([save('One.html', '<h1>Name</h1><p>' + 'x'.repeat(1_000_001) + '</p>')]),
    /one million/,
  )
  await assert.rejects(
    readNoteFiles([save('Two.html', '<p>' + 'x'.repeat(1_000_001) + '</p>')]),
    /one million/,
  )
})

test('an image-only Note remains self-contained when its optional style list is absent', async (t) => {
  const { save } = folder(t)
  const doc: Note = {
    id: uid(),
    type: 'note',
    profileId: uid(),
    title: 'Photo',
    updated: 1,
    body: '\ufffc',
    images: [{ location: 0, png: pixel.toString('base64'), alt: 'Bay' }],
  }
  assert.equal(noteFile(doc).name, 'Photo.html')
  assert.match(noteFile(doc, false).data, /!\[Bay\]\(data:image\/png;base64,iVBOR/)
  const { notes } = await readNoteFiles([save('Photo.zip', noteArchive([doc]))])
  assert.equal(notes[0].name, 'Photo.html')
  assert.deepEqual(notes[0].images, doc.images)
})

test('HTML and Markdown byte allowances are bounded separately and together in a ZIP', async (t) => {
  const { save } = folder(t)
  const html = new Uint8Array(8 * 1024 * 1024 + 1)
  const md = html.subarray(0, 3 * 1024 * 1024 + 1)
  await assert.rejects(readNoteFiles([save('Large.md', md)]), /too large/)
  await assert.rejects(readNoteFiles([save('Large.htm', html)]), /too large/)
  const zip = zipSync({
    'Small.md': strToU8('A'),
    'A.html': html.subarray(1),
    'B.htm': html.subarray(1),
  })
  await assert.rejects(readNoteFiles([save('Combined.zip', zip)]), /16 MB/)
})

test('ZIPs and individual Notes share one review without sharing local picture names', async (t) => {
  const { root, save } = folder(t)
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const cover: Buffer = PNG.sync.write(new PNG({ width: 4, height: 7, fill: true }))
  const zip = (picture?: Buffer) =>
    zipSync({
      'Notes/Log.html': strToU8('<title>Log</title><p>Day <img src="coast.png" alt="Bay"></p>'),
      ...(picture && { 'Notes/coast.png': picture }),
    })
  const one = save('Home.zip', zip(pixel))
  const two = save('Work.zip', zip(cover))
  const loose = save('Draft.md', '# A draft\n\ntext')
  const missing = save('Other.zip', zip())
  const { notes, skipped } = await readNoteFiles([one, loose, two, missing])
  assert.equal(skipped, 0)
  assert.deepEqual(
    notes.map((n) => [n.name, n.title]),
    [
      ['Home.zip / Notes/Log.html', 'Log'],
      ['Draft.md', 'A draft'],
      ['Work.zip / Notes/Log.html', 'Log'],
      ['Other.zip / Notes/Log.html', 'Log'],
    ],
  )
  assert.equal(notes[0].images?.[0].png, pixel.toString('base64'))
  assert.equal(notes[2].images?.[0].png, cover.toString('base64'))
  assert.equal(notes[3].images, undefined)
  assert.equal(notes[3].omitted, 1)
  assert.equal(notes[1].body, 'text')
  assert.ok(notes.every((n) => !n.name.includes(root)))
  const repeated = await readNoteFiles([one, one])
  assert.deepEqual(
    repeated.notes.map((n) => n.name),
    ['1 · Home.zip / Notes/Log.html', '2 · Home.zip / Notes/Log.html'],
  )
  await assert.rejects(readNoteFiles([one, loose, save('Bad.zip', zip().subarray(0, 20))]))
})

test('the Notes member and text limits apply across archives and loose documents', async (t) => {
  const { save } = folder(t)
  const entries = zipSync(
    Object.fromEntries(Array.from({ length: 2050 }, (_, i) => [i + '.gif', new Uint8Array(0)])),
  )
  const file = save('Many.zip', entries)
  await assert.rejects(readNoteFiles([file, file]), /4,096/)
  const text = 'a'.repeat(1_000_000)
  const large = save(
    'Full.zip',
    zipSync(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + '.txt', strToU8(text)]))),
  )
  await assert.rejects(readNoteFiles([large, save('Last.txt', text), large]), /16 MB/)
})

test('unpacked picture limits are shared even when the same images are in separate archives', async (t) => {
  const { save } = folder(t)
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const pic: Buffer = PNG.sync.write(new PNG({ width: 512, height: 512, fill: true }), {
    deflateLevel: 0,
  })
  const count = Math.floor((16 * 1024 * 1024) / pic.toString('base64').length)
  const contents = zipSync({
    'Cover.png': pic,
    ...Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        i + '.html',
        strToU8('<img src="Cover.png" alt="Cover">'),
      ]),
    ),
  })
  const { notes, skipped } = await readNoteFiles([save('A.zip', contents), save('B.zip', contents)])
  assert.equal(notes.length, 2 * count)
  assert.equal(notes.filter((n) => n.images).length, count)
  assert.ok(notes.slice(count).every((n) => n.omitted === 1 && n.body === 'Cover'))
  assert.equal(skipped, 1)
})

test('an explicit batch assignment survives a new suggestion even when it matched the old default', () => {
  const plan = {
    profileId: 'home',
    ticket: 'review',
    links: [],
    skipped: 0,
    items: ['Plan', 'Packing', 'Trip'].map((title) => ({
      title,
      name: title + '.txt',
      target: '',
      length: 1,
      repeated: false,
      ambiguous: false,
    })),
    targets: ['', '', ''],
  }
  const previous = assignNotes(plan, [0, 2], '')
  const next = { ...plan, items: plan.items.map((i) => ({ ...i, target: 'studio' })) }
  assert.deepEqual(revisedTargets(next, previous, ['home', 'studio']), ['', 'studio', ''])
  const manual = assignNotes(previous, [1], 'home')
  assert.deepEqual(revisedTargets(next, manual, ['home', 'studio']), ['', 'home', ''])
  assert.deepEqual(revisedTargets(next, manual, ['studio']), ['', '', ''])
  assert.deepEqual(previous.targets, ['', '', ''])
  assert.deepEqual(plan.targets, ['', '', ''])
})
