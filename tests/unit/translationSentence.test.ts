import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unpackSentence } from '../../src/preload/translationSentence'

const pieces = ['  La ', 'vie', ' est ', 'belle', '. '].map((raw) => ({ raw }))

test('a translated phrase can absorb the article before it without losing outer space or punctuation', () => {
  assert.deepEqual(unpackSentence(pieces, '<b id="1">Life</b> is <b id="3">beautiful</b>.'), [
    '  ',
    'Life',
    ' is ',
    'beautiful',
    '. ',
  ])
})

test('incomplete or reordered alignment falls back to translating the original pieces individually', () => {
  for (const result of [
    '',
    'Life is beautiful.',
    '<b id="1">Life</b> is beautiful.',
    '<b id="1">Life</b> is <b id="3">beautiful.',
    '<b id="3">Life</b> is <b id="1">beautiful</b>.',
    '<b id="1">Life</b> is <b id="1">beautiful</b>.',
    '<b id="1">Life</b> is <b id="3"> </b>.',
    '<b id="1">Life</b> is <b id="3">beautiful</b><b id="3">.</b>',
    '<b id="1">Life</b> <strong>is</strong> <b id="3">beautiful</b>.',
    '<b id="1">Life</b> &amp; <b id="3">beautiful</b>.',
  ])
    assert.equal(unpackSentence(pieces, result), undefined, result)
})

test('phrases can be the first node, the last node or both without moving extra words into a link', () => {
  const leading = [{ raw: 'Il ne faut pas' }, { raw: ' traverser le pont.  ' }]
  const trailing = [{ raw: '  La ville de ' }, { raw: 'Paris' }]
  const both = [{ raw: 'Le jardin' }, { raw: ' de ' }, { raw: 'Paris' }]
  assert.deepEqual(unpackSentence(leading, '<b id="1">You should not</b> cross the bridge.', true), [
    'You should not',
    ' cross the bridge.  ',
  ])
  assert.deepEqual(unpackSentence(trailing, 'The city of <b id="1">Paris</b>'), [
    '  The city of ',
    'Paris',
  ])
  assert.deepEqual(unpackSentence(both, '<b id="1">The garden</b> of <b id="3">Paris</b>', true), [
    'The garden',
    ' of ',
    'Paris',
  ])
  assert.equal(
    unpackSentence(leading, 'You should <b id="1">not</b> cross the bridge.', true),
    undefined,
  )
  assert.equal(unpackSentence(trailing, 'The city of <b id="1">Paris</b> today'), undefined)
  assert.equal(unpackSentence(both, '<b id="1">The garden</b> of <b id="1">Paris</b>', true), undefined)
  assert.equal(unpackSentence(both, '<b id="1">The garden</b> of <b id="3">Paris</b>!', true), undefined)
})
