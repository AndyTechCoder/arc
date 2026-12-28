import test from 'node:test'
import assert from 'node:assert/strict'
import { libraryDays } from '../../src/ui/library/libraryDays'

test('Library headings follow local dates and change age at the first row’s next full day', () => {
  const now = new Date(2026, 0, 4, 9)
  const days = libraryDays(now.getTime(), 'en-US')
  const rows = [
    new Date(2026, 0, 4, 8),
    new Date(2026, 0, 4, 0),
    new Date(2026, 0, 3, 0),
    new Date(2026, 0, 2, 15),
    new Date(2026, 0, 2, 8),
    new Date(2025, 11, 31, 9),
    new Date(2025, 11, 26, 21),
  ]
  const headers = rows.map((row) => days.heading(+row))
  assert.ok(headers.at(-1) instanceof Date)
  assert.deepEqual(
    headers.map((h) => h && days.format(h)),
    ['Today', undefined, 'Yesterday', '1 day ago', undefined, '4 days ago', 'December 26, 2025'],
  )
  assert.equal(days.next, +new Date(2026, 0, 4, 15))
})

test('Two early and late closures of the same age share a heading and long dates are lazy', () => {
  const days = libraryDays(+new Date(2026, 5, 18, 12), 'en-US')
  assert.equal(days.heading(+new Date(2026, 5, 16, 11)), '2 days ago')
  assert.equal(days.heading(+new Date(2026, 5, 15, 23)), undefined)
  const old = days.heading(+new Date(2026, 5, 11, 12))
  assert.ok(old instanceof Date)
  assert.equal(days.format(old), 'June 11')
  assert.equal(days.heading(+new Date(2026, 5, 11, 3)), undefined)
  assert.equal(days.heading(NaN), 'Unknown date')
  assert.equal(days.next, +new Date(2026, 5, 18, 23))
})

test('Yesterday and the next midnight account for both daylight saving transitions', () => {
  const original = process.env.TZ
  try {
    process.env.TZ = 'America/Los_Angeles'
    for (const [month, day, hours] of [
      [2, 8, 23],
      [10, 1, 25],
    ]) {
      const morning = +new Date(2026, month, day)
      const late = +new Date(2026, month, day, 23, 59)
      const midnight = +new Date(2026, month, day + 1)
      const before = libraryDays(late, 'en-US')
      assert.equal(before.heading(morning), 'Today')
      assert.equal(before.next - morning, hours * 3_600_000)
      const after = libraryDays(midnight, 'en-US')
      assert.equal(after.heading(morning), 'Yesterday')
      assert.equal(after.heading(morning - 1), '1 day ago')
      assert.ok(after.next > midnight)
    }
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  }
})
