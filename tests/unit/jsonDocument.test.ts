import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acceptsJson, readJsonDocument } from '../../src/shared/jsonDocument'

test('the JSON display keeps precise tokens, repeated keys and source order', () => {
  const text = String.raw`{ "2": -0.00e+3, "1": 90071992547409939999, "2": false, "__proto__": [null, "a\"b", {"x":"\u0020"}] }`
  const root = readJsonDocument(text)!
  assert.deepEqual(
    root.children?.map((e) => [e.key, e.token]),
    [
      ['"2"', '-0.00e+3'],
      ['"1"', '90071992547409939999'],
      ['"2"', 'false'],
      ['"__proto__"', '['],
    ],
  )
  const array = root.children![3].children!
  assert.equal(array[0].token, 'null')
  assert.equal(array[1].token, '"a\\"b"')
  assert.equal(array[2].children?.[0].token, '"\\u0020"')
})

test('only JSON and plain text documents are candidates and primitive text stays plain', () => {
  for (const type of [
    'application/json',
    'application/problem+json',
    'application/vnd.api+json',
    'text/json',
    'text/plain',
  ])
    assert.ok(acceptsJson(type))
  for (const type of ['application/json-seq', 'text/html', 'text/javascript', 'application/xml'])
    assert.ok(!acceptsJson(type))
  assert.equal(readJsonDocument('  false  ')?.token, 'false')
  assert.equal(readJsonDocument('123', true), undefined)
  assert.equal(readJsonDocument(' \n [1,2,"three"]', true)?.children?.length, 3)
})

test('invalid, oversized or excessively nested JSON falls back to the original document', () => {
  for (const text of [
    '',
    'not json',
    '\u00a0{"only":"json whitespace"}',
    '{"x":true}\u000b',
    '<tag>',
    '{"a":1,}',
    '[[]',
    '{"x":NaN}',
    '[[1]2]',
    '['.repeat(102) + ']'.repeat(102),
    '"' + '0'.repeat(8388608) + '"',
    '[' + '0,'.repeat(120000) + '0]',
  ]) {
    assert.equal(readJsonDocument(text), undefined)
  }
})
