import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spring } from '../../src/shared/spring'
import { peekAperture, peekClose, peekLink, peekOpen, peekProgress } from '../../src/shared/peekMotion'

test('a row can reverse during a press with its presented position and velocity', () => {
  const pressed = spring(0.2, 0.5, 1, 0.992)
  const [position, velocity] = pressed(50)
  assert.ok(position < 1 && velocity < 0)
  const released = spring(0.2, 0.5, position, 1, velocity)
  assert.deepEqual(released(0), [position, velocity])
  assert.ok(released(1)[0] < position)
  assert.ok(Math.abs(released(450)[0] - 1) < 0.00002)
})

test('Peek passes the measured 95% marks and retains the small overshoot in each direction', () => {
  for (const [closing, ms, peak, amount] of [
    [false, 147, 245, 0.0044],
    [true, 143, 252, 0.0018],
  ] as const) {
    const { card } = peekProgress(ms, closing)
    assert.ok(Math.abs(card - 0.95) < 0.001)
    assert.ok(Math.abs(peekProgress(peak, closing).card - 1 - amount) < 0.0001)
    assert.equal(peekProgress(ms, !closing).backdrop, card)
  }
  for (const { frames } of [peekOpen, peekClose]) {
    assert.equal(frames[0].offset, 0)
    assert.equal(frames.at(-1)!.offset, 1)
    assert.ok(frames.every((f, i) => !i || f.offset > frames[i - 1].offset))
  }
})

test('Peek follows the observed strip of visible page at each measured width on open and close', () => {
  const link = { x: 628, y: 611, width: 82, height: 18 }
  const card = { x: 345, y: 43, width: 656, height: 621 }
  assert.deepEqual(peekAperture(link, card, 0), link)
  assert.deepEqual(peekAperture(link, card, 1), card)
  // Two openings of the same Learn more link and an Escape in Arc 1.178.2.
  for (const [width, height, top] of [
    [449, 308, 295],
    [496, 370, 242],
    [566, 472, 159],
    [611, 543, 103],
    [631, 578, 76],
    [363, 204, 385],
    [472, 337, 270],
    [534, 423, 199],
    [579, 492, 143],
    [611, 542, 104],
    [629, 573, 80],
    [502, 375, 239],
    [395, 245, 352],
  ]) {
    const p = (width - link.width) / (card.width - link.width)
    const box = peekAperture(link, card, p)
    assert.ok(Math.abs(box.width - width) < 0.001)
    assert.ok(Math.abs(box.height - height) < 5)
    assert.ok(Math.abs(box.y - top) < 4)
    // Interrupting an open and reversing it must retrace the same bounds.
    const back = peekAperture(link, box, 0.5)
    const half = peekAperture(link, card, p * 0.5)
    assert.ok(Math.abs(half.y - back.y) < 0.001)
    assert.ok(Math.abs(half.height - back.height) < 0.001)
  }
  const tall = peekAperture({ ...link, width: 18, height: 82 }, card, 0.5)
  assert.equal(tall.height, 351.5)
  assert.ok(tall.width < (18 + 656) / 2)
  assert.equal(tall.x + tall.width / 2, (628 + 9 + 345 + 328) / 2)
})

test('the link fades on its own spring, delayed by 35% of the response on close', () => {
  assert.equal(peekProgress(0, false).image, 1)
  assert.ok(Math.abs(peekProgress(40, false).image - 0.373) < 0.001)
  assert.equal(peekProgress(60, false).tools, 0)
  assert.equal(peekProgress(130, false).tools, 1)
  assert.equal(peekProgress(50, true).tools, 0)
  assert.equal(peekProgress(78.75, true).image, 0)
  assert.ok(Math.abs(peekProgress(118.75, true).image - 0.528) < 0.001)
})

test('the last Space ring closes inward without overshoot and releases with a separate response', () => {
  const fill = spring(0.245, 1, 12.5, 0)
  const release = spring(0.32, 0.81, 0, 12.5)
  assert.deepEqual(fill(0), [12.5, 0])
  for (let ms = 0; ms <= 300; ms += 5) {
    const [hole, rate] = fill(ms)
    assert.ok(hole >= 0 && rate <= 0)
    assert.ok(hole >= fill(ms + 5)[0])
  }
  assert.ok(Math.abs(fill(50)[0] - 7.9) < 0.1)
  assert.ok(Math.abs(fill(100)[0] - 3.43) < 0.1)
  assert.ok(Math.abs(release(100)[0] - 8.25) < 0.15)
  const [radius, velocity] = release(80)
  const reverse = spring(0.245, 1, radius, 0, velocity)
  assert.deepEqual(reverse(0), [radius, velocity])
  assert.ok(Math.abs((reverse(0.01)[0] - radius) * 100000 - velocity) < 0.1)
})

test('Peek snaps the two link edges independently in backing pixels', () => {
  const view = { width: 786, height: 580 }
  const link = { x: 125.94, y: 93.7, width: 128.19, height: 31.5 }
  assert.deepEqual(peekLink(link, 0.9, 1, view), { x: 113, y: 84, width: 116, height: 29 })
  assert.deepEqual(peekLink(link, 0.9, 2, view), { x: 113.5, y: 84.5, width: 115, height: 28 })
  assert.deepEqual(
    peekLink({ x: -10, y: 98.1, width: 26.3, height: 29 }, 1.25, 2, { width: 500, height: 131 }),
    { x: 0, y: 122.5, width: 20.5, height: 8.5 },
  )
  assert.equal(peekLink({ ...link, x: 785 }, 1, 2, view), undefined)
  assert.equal(peekLink({ ...link, y: -40 }, 1, 2, view), undefined)
  assert.equal(peekLink(link, NaN, 2, view), undefined)
})
