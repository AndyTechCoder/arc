import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extensionKeyword,
  matchKeyword,
  keywordText,
  descriptionRuns,
  defaultDescription,
  keywordSuggestions,
} from '../../src/shared/extensionOmnibox'

test('extension keywords require an exact unique match from enabled packages', () => {
  const item = { id: 'a', path: 'x', version: '1', name: 'Search things', keyword: 'things' }
  assert.equal(extensionKeyword('ThInGs'), 'things')
  assert.equal(matchKeyword([item], 'THINGS')?.id, 'a')
  assert.equal(matchKeyword([item], 'thing'), undefined)
  assert.equal(matchKeyword([item, { ...item, id: 'b' }], 'things'), undefined)
  assert.equal(matchKeyword([item, { ...item, id: 'b', disabled: true }], 'things')?.id, 'a')
  assert.equal(matchKeyword([{ ...item, disabled: true }], 'things'), undefined)
  assert.equal(matchKeyword([{ ...item, name: 'Hello\u202eworld' }], 'things'), undefined)
  assert.equal(matchKeyword([{ ...item, keyword: '理' }], '理')?.id, 'a')
  for (const key of [null, 2, {}, '', '/', '   ', 'foo bar', '\u202e', 'foo\n', 'a'.repeat(65)])
    assert.equal(extensionKeyword(key), undefined)
  for (const bad of [{}, 'a'.repeat(2049), '\t', 'a\u202eb']) assert.equal(keywordText(bad), false)
})

test('omnibox descriptions flatten only styled text and XML entities and keep inserted text literal', () => {
  const runs = descriptionRuns(
    'Read <match>%s</match> <url>A &amp; B<dim> &#x1f4d6; &lt;i&gt; &#65;&quot;&apos;</dim></url>',
  )!
  assert.equal(runs.length, 5)
  assert.deepEqual(runs[4], { dim: true, url: true, match: false, text: ' 📖 <i> A"\'' })
  const next = defaultDescription(runs, '<url>$&</url>')
  assert.deepEqual(next[1], { dim: false, url: false, match: true, text: '<url>$&</url>' })
  assert.equal(runs[1].text, '%s')
  assert.equal(defaultDescription(descriptionRuns('Find %s at %s')!, 'arc')[0].text, 'Find arc at %s')
  for (const bad of [
    false,
    null,
    {},
    ' ',
    '<url>',
    '</url>',
    '<url/>',
    '<match></match>',
    '&alpha;',
    '&#x202e;',
    '&amp',
    '&#9999999;',
    '&#xD800;',
    '<url href="x">site</url>',
    '<script>alert(1)</script>',
    '<match><url>nested</match></url>',
    'a'.repeat(4097),
    '<dim>'.repeat(13) + 'x' + '</dim>'.repeat(13),
    '<match>a</match>'.repeat(129),
  ])
    assert.equal(descriptionRuns(bad), undefined)
})

test('malformed, duplicate, bidi and overlong extension suggestions never displace valid choices', () => {
  const row = { description: '<match>Hello</match>', content: 'hello' }
  const result = keywordSuggestions([
    null,
    [],
    { ...row, content: '' },
    { ...row, content: 'foo\u202ebar' },
    { ...row, description: '<img>' },
    row,
    { ...row, description: 'One more', deletable: true },
    { ...row, content: 'there', deletable: true },
  ])
  assert.deepEqual(
    result.map((r) => [r.content, r.deletable]),
    [
      ['hello', false],
      ['there', true],
    ],
  )
  assert.equal(
    keywordSuggestions(Array.from({ length: 64 }, (_, i) => ({ ...row, content: String(i) }))).length,
    10,
  )
  assert.deepEqual(keywordSuggestions('hello'), [])
})
