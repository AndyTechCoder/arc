import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { reviewNames } from '../../src/shared/reviewNames'

test('switch labels keep order and identity across normalized names and genuine numeric endings', () => {
  const values = ['Café  notes', 'Unrelated', 'Cafe\u0301 NOTES'].map((name, id) =>
    Object.freeze({ name, id }),
  )
  const rows = reviewNames(values)
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Café  notes (1)', 'Unrelated', 'Cafe\u0301 NOTES (3)'],
  )
  rows.forEach(({ entry }, i) => assert.equal(entry, values[i]))
  const numbered = ['Notes', 'Notes', 'Notes (1)'].map((name) => ({ name }))
  assert.deepEqual(
    reviewNames(numbered).map((row) => row.label),
    ['Notes (1)', 'Notes (2)', 'Notes (1) (3)'],
  )
})

test('directory hints only appear for ambiguous Profiles', () => {
  const profiles = ['Work', 'Home', 'work'].map((name, i) => ({
    name,
    directory: i ? 'Profile ' + i : 'Default',
  }))
  assert.deepEqual(
    reviewNames(profiles, (p) => p.directory).map((row) => row.label),
    ['Work · Default', 'Home', 'work · Profile 2'],
  )
})
