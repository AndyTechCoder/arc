import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { noteName, noteArchive } from '../../src/shared/notes'
import type { Note } from '../../src/shared/types'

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
