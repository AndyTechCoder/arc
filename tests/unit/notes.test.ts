import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { readHTMLNote } from '../../src/main/arcSwitch/noteHTML'
import { noteName, noteArchive, noteFile, noteMarkdown } from '../../src/shared/notes'
import type { Note } from '../../src/shared/types'
import {
  readNoteText,
  editNote,
  setNoteBlock,
  setNoteLink,
  linkAt,
  noteParagraphs,
} from '../../src/shared/richNote'

function note(title: string, body = ''): Note {
  return { type: 'note', id: crypto.randomUUID(), profileId: 'a', title, body, updated: Date.now() }
}

test('export names remain single file components and preserve visible titles inside Markdown', () => {
  const files = unzipSync(
    noteArchive([
      note('Paris', 'One'),
      note('PARIS', 'Two'),
      note('../Paris', 'Three'),
      note('Café', 'Four'),
      note('Cafe\u0301', 'Five'),
      note('', 'Six'),
      note('...', 'Seven'),
    ]),
  )
  assert.deepEqual(Object.keys(files), [
    'Paris.md',
    'PARIS (2).md',
    'Paris (3).md',
    'Café.md',
    'Café (2).md',
    'Untitled Note.md',
    'Untitled Note (2).md',
  ])
  assert.equal(strFromU8(files['PARIS (2).md']), '# PARIS\n\nTwo')
  assert.equal(strFromU8(files['Paris (3).md']), '# ../Paris\n\nThree')
  assert.equal(strFromU8(files['Untitled Note.md']), '# Untitled Note\n\nSix')
})
test('pasting a path or long Unicode text cannot create a subfolder, hidden document or device name', () => {
  assert.equal(noteName(' CON '), 'Note CON')
  assert.equal(noteName('👩'.repeat(1000)), '👩'.repeat(55))
  assert.equal(noteName('https://example.org/title?key:value'), 'https example.org title key value')
  assert.equal(noteName('..\\..\\a\u202E.md'), 'a .md')
})

test('rich Notes keep UTF-16 ranges, block order and links while editing and exporting', () => {
  let original = note('Summer', 'Seaside\n☀️ Read the guide\nPack lunch\nTake a map')
  original.formats = [
    { type: 'h2', location: 0, length: 7 },
    { type: 'bold', location: 11, length: 4 },
    { type: 'link', location: 16, length: 9, url: 'https://guide.test/shore' },
    { type: 'italic', location: 20, length: 5 },
    { type: 'orderedList', location: 26, length: 21 },
  ]
  const file =
    '# Summer\n\n## Seaside\n☀️ **Read** [the _guide_](https://guide.test/shore)\n1. Pack lunch\n2. Take a map'
  assert.equal(noteMarkdown(original), file)
  assert.deepEqual(noteFile(original, false), { name: 'Summer.md', data: file })
  const html = strFromU8(unzipSync(noteArchive([original]))['Summer.html'])
  const restored = readHTMLNote(html, 'x')!
  assert.equal(restored.title, original.title)
  assert.equal(restored.body, original.body)
  assert.equal(noteMarkdown({ ...original, ...restored }), file)
  const base = readNoteText(original)
  const replacement = editNote(base, 11, 15, 'Browse')
  assert.equal(replacement.formats[1].length, 6)
  assert.equal(linkAt(replacement, 18, 27)?.url, 'https://guide.test/shore')
  const altered = setNoteBlock(base, 37, 44, 'unorderedList')
  assert.deepEqual(
    noteParagraphs(altered)?.map((p) => p.marker),
    [undefined, undefined, '1.', '•'],
  )
  assert.deepEqual(
    noteParagraphs(setNoteBlock(base, 26, 37, 'body'))?.map((p) => p.marker),
    [undefined, undefined, undefined, '1.'],
  )
  assert.equal(setNoteLink(base, 16, 25, 'file:///tmp/file'), base)
  assert.equal(setNoteLink(base, 16, 25, 'https://user:test@host.test/secret'), base)
  assert.equal(setNoteLink(base, 16, 26, 'https://new.test/'), base)
  const edited = setNoteLink(base, 16, 25, 'https://new.test/')
  assert.equal(linkAt(edited, 17, 17)?.url, 'https://new.test/')
  assert.equal(linkAt(setNoteLink(edited, 16, 25, ''), 17, 17), undefined)
  assert.equal(linkAt(base, 17, 17)?.url, 'https://guide.test/shore')
  const limit = editNote({ text: 'a'.repeat(999_999), formats: [] }, 0, 0, '🚣')
  assert.equal(limit.text.length, 999_999)
})

test('literal content cannot introduce markup, remote images or a non-web link in formatted Note exports', () => {
  const literal = note('Markup', '<script>**No**</script> ![foo](https://bad.test/)\n_link_')
  literal.formats = [{ type: 'link', location: 0, length: 1, url: 'file:///secret' }]
  const markdown = noteMarkdown(literal)
  assert.doesNotMatch(markdown, /script>|file:|!\[foo\]|\*\*No\*\*/)
  assert.match(markdown, /&lt;script&gt;/)
  assert.ok(markdown.endsWith('\\_link\\_'))
  assert.equal(noteParagraphs({ text: '\n'.repeat(4096), formats: [] }), undefined)
})

test('formatted Note HTML keeps blank lines, preformatted whitespace, nesting and inert punctuation', () => {
  const body = 'Line \n\n  A\tB\n\nC\n<script>x</script>\n'
  const doc = note('T "A" & </title> / <img>', body)
  doc.formats = [
    { type: 'unorderedList', location: 8, length: 3, level: 3 },
    { type: 'link', location: 8, length: 1, url: 'https://test.example/?x=1&b=2' },
    { type: 'h3', location: 14, length: 1 },
    { type: 'underline', location: 16, length: 8 },
  ]
  const file = noteFile(doc)
  assert.ok(file.name.endsWith('.html'))
  assert.doesNotMatch(file.data, /<script|<img|<\/title> \/|src="https:/)
  assert.match(file.data, /Content-Security-Policy/)
  const restored = readHTMLNote(file.data, 'name')!
  assert.equal(restored.title, doc.title)
  assert.equal(restored.body, doc.body)
  assert.deepEqual(
    restored.formats.find((f) => f.type === 'link'),
    doc.formats[1],
  )
  assert.equal(restored.formats.find((f) => f.type === 'unorderedList')?.level, 3)
  assert.equal(readHTMLNote(noteFile({ ...doc, body: '', formats: [] }).data, 'name')?.body, '')
})
