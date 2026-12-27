import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enablePatches } from 'immer'
import { strToU8, zipSync } from 'fflate'
import { pixel } from '../arcSwitch'
import { noteArchive } from '../../src/shared/notes'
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
  await assert.rejects(readNoteFiles([first, 'Arc.zip']), /one Notes ZIP/)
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
