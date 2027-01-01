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
