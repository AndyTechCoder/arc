import { strict as assert } from 'node:assert'
import test from 'node:test'
import { musicRates, noteLife, noteAges, noteMotion } from '../../src/shared/musicNotes'

test('the Favorite already has single and beamed notes when it becomes visible', () => {
  const ages = noteAges(musicRates.single, 0.25)
  assert.equal(ages.length, 3)
  assert.equal(ages[0], 0.25)
  assert.ok(Math.abs(ages[1] - 0.25 - 1 / 1.4) < 0.000001)
  assert.deepEqual(noteAges(musicRates.pair, 0.25), [0.25, 1.25])
  assert.deepEqual(noteAges(musicRates.pair, 1200), [0, 1])
  for (let i = 0; i < 3600; i++) {
    for (const rate of Object.values(musicRates)) {
      const sample = noteAges(rate, i / 60)
      assert.ok(sample.length >= 2 && sample.length <= 3)
      assert.ok(sample.every((age) => age >= 0 && age < noteLife))
    }
  }
})

test('a center note rises twenty points per second, grows without spinning and fades after two seconds', () => {
  const position = noteMotion(() => 0.5)
  const start = position(0),
    middle = position(1),
    end = position(2)
  assert.ok(Math.hypot(start.x, start.y) <= 3)
  assert.equal(middle.y - start.y, -20)
  assert.equal(end.y - start.y, -40)
  assert.equal(end.x, start.x)
  assert.equal(middle.scale, 1)
  assert.equal(start.opacity - middle.opacity, 0.5)
  assert.equal(end.opacity, 0)
})

test('the outer rays of the note fan are thirty degrees from vertical', () => {
  for (const sign of [-1, 1]) {
    const position = noteMotion(() => (sign === 1 ? 1 : 0))
    const a = position(0),
      b = position(1)
    const x = b.x - a.x,
      y = a.y - b.y
    assert.ok(Math.abs(Math.hypot(x, y) - (sign === 1 ? 25 : 15)) < 1e-6)
    assert.ok(Math.abs(Math.atan2(x, y) - (sign * Math.PI) / 6) < 1e-6)
  }
})
