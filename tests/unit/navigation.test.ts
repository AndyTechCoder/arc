import test from 'node:test'
import assert from 'node:assert/strict'
import { ReadingPositions, navigationSnapshot } from '../../src/main/navigation'

const doc = (n: number) => ({ url: 'https://travel.test/' + n, title: 'Page ' + n })
const pos = (top: number) => ({ left: 0, top })

test('reading positions follow the bounded HTTP history after invalid entries are skipped', () => {
  const entries = Array.from({ length: 80 }, (_, i) => doc(i))
  entries[19].url = 'file:///not-saved'
  entries[41].url = 'about:blank'
  const point = { ...pos(52), form: 'discard' }
  const saved = navigationSnapshot(
    {
      entries,
      index: 40,
      scroll: pos(150.25),
      offsets: {
        2: pos(2),
        18: pos(703),
        19: pos(9),
        29: pos(0),
        31: pos(Infinity),
        33: pos(-1e10),
        40: pos(40),
        41: pos(41),
        52: point,
        64: { top: 0, left: -24 },
        67: pos(67),
      },
    },
    entries[40].url,
  )!
  assert.equal(saved.index, 23)
  assert.equal(saved.entries.length, 47)
  assert.deepEqual(saved.scroll, pos(150.25))
  assert.deepEqual(saved.offsets, { 2: pos(703), 34: pos(52), 46: { top: 0, left: -24 } })
  assert.deepEqual(navigationSnapshot(saved, entries[40].url), saved)
})

test('a reading position is restored just once, even with extra entries from a live transfer', () => {
  const stack = [doc(0), doc(1), doc(2), doc(1), doc(3)]
  const positions = new ReadingPositions({
    entries: stack.slice(1, 4),
    index: 1,
    offsets: { 0: pos(580), 2: pos(300) },
  })
  positions.update(stack, 2)
  assert.equal(positions.resume(), undefined)
  assert.equal(positions.update(stack, 3).scroll?.top, 300)
  assert.deepEqual(positions.resume(), pos(300))
  assert.equal(positions.resume(), undefined)
  positions.update(stack, 3, pos(64))
  positions.forget(0)
  const left = stack.slice(1)
  assert.deepEqual(positions.update(left, 0), { scroll: pos(580), offsets: { 2: pos(64) } })
  assert.deepEqual(positions.resume(), pos(580))
  positions.clearCurrent()
  assert.deepEqual(positions.update(left, 0), { scroll: undefined, offsets: { 2: pos(64) } })
  positions.forget()
  assert.deepEqual(positions.update([doc(1)], 0), { scroll: undefined, offsets: {} })
})

test('new navigations truncate Forward and retain the right offsets when Chromium evicts the oldest entry', () => {
  const old = [doc(1), doc(2), doc(3), doc(4)]
  const positions = new ReadingPositions({
    entries: old,
    index: 3,
    scroll: pos(400),
    offsets: { 0: pos(10), 1: pos(20), 2: pos(30) },
  })
  positions.update(old, 3)
  const next = [doc(2), doc(3), doc(4), doc(5)]
  assert.deepEqual(positions.update(next, 3), {
    scroll: undefined,
    offsets: { 0: pos(20), 1: pos(30), 2: pos(400) },
  })
  assert.deepEqual(positions.update(next, 0), { scroll: pos(20), offsets: { 1: pos(30), 2: pos(400) } })
  assert.deepEqual(positions.update(next.slice(0, 2), 1), { scroll: undefined, offsets: { 0: pos(20) } })
  assert.equal(positions.resume(), undefined)
})

test('evicting identical addresses shifts every saved paragraph only once', () => {
  const entries = [doc(1), doc(1), doc(1)]
  const positions = new ReadingPositions({
    entries,
    index: 2,
    scroll: pos(987),
    offsets: { 0: pos(10), 1: pos(544) },
  })
  positions.update(entries, 2)
  const offsets = { 0: pos(544), 1: pos(987) }
  assert.deepEqual(positions.update(entries, 2, undefined, true), { scroll: undefined, offsets })
  assert.equal(positions.resume(), undefined)
  assert.deepEqual(positions.update(entries, 2, pos(410)), { scroll: pos(410), offsets })
  assert.deepEqual(positions.update(entries, 1), {
    scroll: pos(987),
    offsets: { 0: pos(544), 2: pos(410) },
  })
})
