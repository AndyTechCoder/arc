import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { pixel } from '../arcSwitch'
import { readScratchpad } from '../../src/main/arcSwitch/scratchpad'
import { readNotePNG } from '../../src/main/arcSwitch/notePNG'
import { readHTMLNote } from '../../src/main/arcSwitch/noteHTML'
import { imageSlot, noteImageSize, pngPrefix } from '../../src/shared/noteImages'
import { noteMarkdown } from '../../src/shared/notes'
import { readNoteText, editNote, insertNoteImage, noteParagraphs } from '../../src/shared/richNote'
import type { Note } from '../../src/shared/types'

const png = pixel.toString('base64')
const source = pngPrefix + png

function chunk(type: string, value: string) {
  const buf = Buffer.alloc(12 + value.length)
  buf.writeUInt32BE(value.length)
  buf.write(type + value, 4, 'latin1')
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4)
  return Buffer.concat([pixel.subarray(0, 33), buf, pixel.subarray(33)]).toString('base64')
}

test('accept a bounded PNG and reject other sources, extra bytes, damaged checksums and animation', () => {
  assert.deepEqual(noteImageSize(png), { width: 1, height: 1 })
  assert.equal(readNotePNG(source), png)
  assert.equal(readNotePNG(png), undefined)
  assert.equal(readNotePNG(png, true), png)
  assert.equal(readNotePNG(pngPrefix + chunk('tEXt', 'Name\0Private home')), png)
  const corrupt = Buffer.from(pixel)
  corrupt[45] ^= 1
  const huge = Buffer.from(pixel)
  huge.writeUInt32BE(5000, 16)
  huge.writeUInt32BE(5000, 20)
  huge.writeUInt32BE(crc32(huge.subarray(12, 29)), 29)
  for (const value of [
    pngPrefix + corrupt.toString('base64'),
    pngPrefix + huge.toString('base64'),
    pngPrefix + chunk('acTL', '12345678'),
    pngPrefix + chunk('IDAd', '1').slice(0, -8),
    pngPrefix + Buffer.concat([pixel, pixel]).toString('base64'),
    'data:image/svg+xml;base64,' + png,
    'data:image/jpeg;base64,' + png,
    'https://test.example/p.png',
    'file:///Users/example/p.png',
    source + '");url("https://test.example/p.png',
    pngPrefix + 'A'.repeat(2 * 1024 * 1024),
  ])
    assert.equal(readNotePNG(value), undefined, value.slice(0, 90))
})

test('photos follow the referenced fullBlob range in their own block and skip invalid references', () => {
  const prop = (location: number, value: unknown) => ({ richText: { range: [location, 1], value } })
  const block = (id: string, text: string, properties: unknown[] = []) => ({
    id,
    text,
    type: 'fullBlob',
    properties,
  })
  const photo = prop(2, { image: { image: png } })
  const read = (properties: unknown[]) =>
    readScratchpad({
      data: {
        scratchpad: {
          rootBlocks: ['a', 'b'],
          blocks: [
            block('a', 'Start'),
            block('b', '🌊' + imageSlot, properties),
            block('old', '🌊' + imageSlot, [photo]),
          ],
        },
      },
    })
  assert.deepEqual(read([photo])?.images, [{ location: 8, png }])
  assert.equal(read([photo])?.omitted, false)
  assert.equal(read([photo, photo])?.images?.length, 1)
  assert.equal(read([photo, photo])?.omitted, true)
  assert.equal(read([prop(0, { image: png }), prop(2, { image: { url: source } })])?.images, undefined)
})

test('inline PNGs survive a removed title, emoji, adjoining ranges and edits without changing link offsets', () => {
  const photo = '<img alt="Bay [1]" src="' + source + '">'
  const record = readHTMLNote(
    '<h1>Journey</h1><p>🌊 <a href="https://guide.test/">' +
      photo +
      photo +
      'Next</a></p><p>' +
      photo +
      '</p>',
    'x',
  )!
  const doc: Note = { id: 'a', profileId: 'a', updated: 1, type: 'note', ...record }
  assert.equal(doc.body, '🌊 \ufffc\ufffcNext\n\ufffc')
  assert.deepEqual(
    doc.images?.map((v) => v.location),
    [3, 4, 10],
  )
  const item = readNoteText(doc)
  const rows = noteParagraphs(item)!
  assert.deepEqual(
    rows.flatMap((r) => r.runs.filter((run) => run.image).map((run) => run.image?.location)),
    [3, 4, 10],
  )
  const addition = editNote(item, 3, 3, '👋')
  assert.deepEqual(
    addition.images?.map((v) => v.location),
    [5, 6, 12],
  )
  const replace = editNote(addition, 5, 6, 'ok')
  assert.deepEqual(
    replace.images?.map((v) => v.location),
    [7, 13],
  )
  assert.equal(editNote(replace, 0, replace.text.length, '').images, undefined)
  assert.deepEqual(item.images, doc.images)
  const md = '![Bay \\[1\\]](' + source + ')'
  assert.equal(noteMarkdown(doc), '# Journey\n\n🌊 [' + md + md + 'Next](https://guide.test/)\n' + md)
})

test('limits and offline fallback also apply to edited workspace records and very long bodies', () => {
  const photo = '<img src="' + source + '" alt="Map">'
  const note = readHTMLNote('<p>' + photo.repeat(65) + '</p>', 'x')!
  assert.equal(note.images?.length, 64)
  assert.equal(note.omitted, 1)
  assert.ok(note.body.endsWith('Map'))
  const item = readNoteText({
    body: '\ufffc\n' + '\n'.repeat(4100),
    formats: [],
    images: [
      { location: 0, png: png + '");url("https://example.test' },
      { location: 1, png },
      { location: 0, png },
    ],
  })
  assert.deepEqual(item.images, [{ location: 0, png }])
  assert.equal(noteParagraphs(item)?.[0].runs[0].image?.png, png)
})

test('picture paste replaces a selection atomically at the size and attachment limits', () => {
  const text = imageSlot.repeat(64)
  const images = Array.from(text, (_, location) => ({ location, png, alt: 'Old' }))
  const item = { text, formats: [], images }
  assert.equal(insertNoteImage(item, 2, 2, png), undefined)
  assert.equal(insertNoteImage(item, 2, 3, 'invalid'), undefined)
  const replaced = insertNoteImage(item, 2, 3, png)!
  assert.equal(replaced.text, text)
  assert.equal(replaced.images.length, 64)
  assert.deepEqual(replaced.images[2], { location: 2, png })
  assert.equal(item.images[2].alt, 'Old')
  assert.equal(insertNoteImage({ text: 'a'.repeat(1_000_000), formats: [] }, 0, 0, png), undefined)
})
