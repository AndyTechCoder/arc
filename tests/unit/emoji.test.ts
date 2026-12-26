import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, emojiGroups, searchEmoji, sameEmoji, toneChoices } from '../../src/ui/spaces/emoji'

const all = catalog()

test('the desktop emoji catalogue has eight ordered groups and searches both labels and aliases', () => {
  assert.equal(all.length, 1870)
  assert.deepEqual(
    emojiGroups.map((_, i) => all.filter((entry) => entry.group === i).length),
    [529, 152, 133, 85, 218, 261, 223, 269],
  )
  assert.deepEqual(
    emojiGroups.map((_, i) => all.find((entry) => entry.group === i)?.value),
    ['😀', '🐵', '🍇', '🎃', '🌍', '👓', '🏧', '🏁'],
  )
  assert.equal(searchEmoji(all, '+1')[0]?.value, '👍')
  for (const query of ['  SCARED ', 'fearful'])
    assert.deepEqual(
      searchEmoji(all, query).map(({ value }) => value),
      ['😨'],
    )
  assert.deepEqual(
    searchEmoji(all, 'thumbs').map(({ value }) => value),
    ['👍', '👎'],
  )
  assert.equal(searchEmoji(all, ':wave:')[0]?.value, '👋')
  assert.equal(searchEmoji(all, 'MAN_FACEPALMING')[0]?.value, '🤦‍♂️')
  assert.equal(searchEmoji(all, '✌🏽')[0]?.typed, '✌🏽')
  assert.equal(searchEmoji(all, '👩🏾‍🚀')[0]?.value, '👩‍🚀')
  assert.equal(searchEmoji(all, '👋🏾🏿')[0]?.typed, undefined)
  assert(!all.find((item) => item.value === '🌵')?.tones)
})

test('the 305 skin tone families each have six distinct single graphemes', () => {
  const families = all.filter((item) => item.tones)
  assert.equal(families.length, 305)
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
  for (const { value } of families) {
    const tones = toneChoices(value)
    assert.equal(tones[0], value)
    assert.equal(new Set(tones).size, 6)
    for (const choice of tones) {
      assert.equal([...segmenter.segment(choice)].length, 1, choice)
      assert(sameEmoji(value, choice))
    }
  }
  assert.equal(toneChoices('✌️')[3], '✌🏽')
  assert.equal(toneChoices('🧑‍⚕️')[2], '🧑🏼‍⚕️')
  assert.equal(toneChoices('👩‍❤️‍👨')[4], '👩🏾‍❤️‍👨🏾')
  assert.equal(toneChoices('🧑‍🤝‍🧑')[5], '🧑🏿‍🤝‍🧑🏿')
  assert(!sameEmoji('🤦‍♀️', '🤦🏼‍♂️'))
})
