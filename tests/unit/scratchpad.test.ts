import test from 'node:test'
import assert from 'node:assert/strict'
import { readScratchpad } from '../../src/main/arcSwitch/scratchpad'

const block = (text: string, id = 'a', content: string[] = []) => ({
  id,
  type: 'fullBlob',
  text,
  content,
})
function pad(blocks: unknown, roots?: unknown) {
  return readScratchpad({ data: { scratchpad: { _0: { blocks, rootBlocks: roots } } } })
}

test('Arc scratchpad values decode ranges in UTF-16 and keep only supported styles and safe web links', () => {
  const text = '🚣 Boat café\nVisit https://test.example'
  const properties = [
    { richText: { _0: { range: [3, 4], value: 'underline' } } },
    { richText: { range: '{8, 4}', value: { strikethrough: {} } } },
    { range: { location: 19, length: 20 }, value: 'hyperlink' },
    { range: [0, 1], value: 'bold' },
    { range: [1, 6], value: 'italic' },
    { range: [0, 1e15], value: 'h1' },
    { range: [12, 1], value: 'future' },
    { range: [8, 4], value: { image: { url: 'https://remote.test/b.png' } } },
    { range: [8, 4], value: { formattedHyperlink: { url: 'file:///Users/private' } } },
    { range: [8, 4], value: { formattedHyperlink: { url: 'https://user:pass@test.example/' } } },
    { range: [8, 4], value: { formattedHyperlink: { url: 'javascript:alert(1)' } } },
  ]
  const result = pad([{ ...block(text), properties }])
  assert.equal(result?.body, text)
  assert.equal(result.omitted, true)
  assert.deepEqual(result.formats, [
    { type: 'underline', location: 3, length: 4 },
    { type: 'strikethrough', location: 8, length: 4 },
    { type: 'link', location: 19, length: 20, url: 'https://test.example/' },
  ])
  assert.ok(!JSON.stringify(result).includes('remote.test'))
})

test('root references and explicit descendants define the order, never dictionary or update order', () => {
  const a = block('A', 'a', ['c']),
    b = block('B', 'b'),
    c = block('C', 'c')
  for (const rows of [{ a, b, c }, [b, c, a], ['a', a, 'b', b, 'c', c]])
    assert.equal(pad(rows, ['b', 'a'])?.body, 'B\nA\nC')
  assert.equal(pad({ b, c }, ['b'])?.body, 'B')
  assert.equal(pad({ b, c }), undefined)
  assert.equal(pad({ a, b, c }, ['a', 'c']), undefined)
  assert.equal(pad({ a, b, c }, ['a', 'a']), undefined)
  assert.equal(pad({ a, b, c }, ['d']), undefined)
  assert.equal(pad({ a, b, c }, []), undefined)
  assert.equal(pad({ a, c: { ...c, content: ['a'] } }, ['a']), undefined)
  assert.equal(pad([a, c, { ...a, text: 'replacement' }], ['a']), undefined)
  assert.equal(pad(['b', b, 'a'], ['b']), undefined)
  assert.equal(pad({ a: b }, ['a']), undefined)
  assert.equal(pad({ a: { ...a, type: 'other' } }, ['a']), undefined)
  assert.equal(pad({ a: block('bad\0text') }), undefined)
  assert.equal(pad({ a: block('A'.repeat(1_000_001)) }), undefined)
  assert.equal(pad({ a: block('A'.repeat(1_000_000)), b }, ['a', 'b']), undefined)
})
