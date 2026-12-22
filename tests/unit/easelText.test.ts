import test from 'node:test'
import assert from 'node:assert/strict'
import { strToU8 } from 'fflate'
import { readFormats, paragraphs, replaceText, toggleMark } from '../../src/shared/easelText'
import { readCollection } from '../../src/shared/easelArchive'
import { portableBoard } from '../../src/shared/easelExport'
import type { EaselFormat, EaselObject } from '../../src/shared/types'

const text = '📍 Venice\nWalk to Rialto\nCoffee\n\nA map'
function range(type: EaselFormat['type'], word: string, extra: Partial<EaselFormat> = {}): EaselFormat {
  return { type, location: text.indexOf(word), length: word.length, ...extra }
}
const formats = [
  range('h2', 'Venice'),
  range('orderedList', 'Walk to Rialto\nCoffee', { level: 2 }),
  range('bold', 'Walk to'),
  range('italic', 'to Rialto'),
  range('link', 'Rialto', { url: 'https://test.example/path' }),
  range('strikethrough', 'Coffee'),
  range('unorderedList', 'map'),
  range('underline', 'map'),
]
const box: EaselObject = {
  id: 'a',
  kind: 'text',
  x: 10,
  y: 20,
  width: 400,
  height: 200,
  text,
  formats,
  color: '#303030',
}

test('an Arc rich text export keeps UTF-16 ranges, nested lists, empty lines and overlapping styles', () => {
  const content = { type: 'richText', text, formats }
  const board = {
    title: 'Travel',
    objects: [{ content, frame: { x: 0.01, y: 0.02, width: 0.4, height: 0.2 } }],
  }
  const open = (value: unknown) =>
    readCollection({ zip: false, name: 'easel.json', data: strToU8(JSON.stringify(value)) }, 'profile')
  const result = open(board)
  assert.equal(result.flattened, 0)
  assert.deepEqual(result.documents[0].objects[0].formats, formats)
  const out = portableBoard(result.documents[0], new Map())
  assert.equal(out.objects[0].content.type, 'richText')
  assert.deepEqual(open(out).documents[0].objects[0].formats, formats)
  const rows = paragraphs(text, formats)
  assert.equal(rows[0].style, 'h2')
  assert.equal(rows.map((r) => r.runs.map((s) => s.text).join('')).join('\n'), text)
  assert.deepEqual(
    rows.map((r) => r.marker),
    [undefined, '1.', '2.', undefined, '•'],
  )
  assert.deepEqual(
    rows.map((r) => r.level),
    [0, 2, 2, 0, 0],
  )
  assert.ok(rows[1].runs.some((r) => r.text === 'to' && r.italic && r.bold))
  assert.ok(rows[1].runs.some((r) => r.text === 'Rialto' && r.url && r.italic && !r.bold))
  assert.ok(rows[2].runs[0].strikethrough)
  assert.ok(rows[4].runs.at(-1)?.underline)
})

test('malformed, out-of-bounds and non-web rich links cannot reach the editor or offline page', () => {
  assert.deepEqual(
    readFormats(text, [
      { type: 'bold', location: 1, length: 3 },
      { type: 'bold', location: 0, length: 1 },
      { type: 'link', location: 3, length: 1, url: 'file:///etc/test' },
      { type: 'bold', location: -1, length: 1 },
      { type: 'bold', location: 0, length: text.length + 1 },
      { type: 'link', location: 2, length: 2, url: 'data:,example' },
      range('link', 'map', { url: 'javascript:alert(1)' }),
      range('link', 'map', { url: 'https://user:test@example.org/' }),
      { type: 'object', location: 1, length: 1 },
      { type: 'bold', location: { toString: 0 }, length: 1 },
      { type: 'link', location: 2, length: 1, url: 'https://example.org/a\nb' },
      null,
    ]),
    [],
  )
  const label = 'travel.example/guide'
  const [link] = readFormats(label, [{ type: 'link', location: 0, length: label.length }])
  assert.equal(link.url, 'https://travel.example/guide')
  assert.equal(readFormats(text, Array(5000).fill(range('h1', 'Venice'))).length, 4096)
})

test('range edits retain selected formatting and do not absorb text adjacent to a link', () => {
  const first = text.indexOf('Rialto')
  const replace = replaceText(box, first, first + 6, 'the train station')
  const title = (item: EaselObject, f: EaselFormat) =>
    item.text!.slice(f.location, f.location + f.length)
  const label = (item: EaselObject) =>
    title(
      item,
      item.formats!.find((f) => f.type === 'link')!,
    )
  assert.equal(label(replace), 'the train station')
  const end = first + 'the train station'.length
  const punct = replaceText(replace, end, end, '!')
  assert.equal(label(punct), 'the train station')
  const prefix = replaceText(punct, 0, 0, '🛶 ')
  assert.equal(label(prefix), 'the train station')
  const cleared = replaceText(replace, first, end, '')
  assert.equal(
    cleared.formats?.some((f) => f.type === 'link'),
    false,
  )
  const bold = toggleMark(box, 'bold', first, first + 6)
  const split = toggleMark(bold, 'bold', first + 2, first + 4)
  assert.deepEqual(
    split.formats!.filter((f) => f.type === 'bold').map((f) => title(split, f)),
    ['Walk to', 'Ri', 'to'],
  )
  assert.equal(label(split), 'Rialto')
})
