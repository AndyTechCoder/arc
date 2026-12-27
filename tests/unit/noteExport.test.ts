import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enablePatches } from 'immer'
import { strToU8, zipSync } from 'fflate'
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
