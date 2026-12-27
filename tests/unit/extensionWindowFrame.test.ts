import test from 'node:test'
import assert from 'node:assert/strict'
import { windowEdit } from '../../src/main/extensionWindowFrame'

const main = { x: 0, y: 24, width: 1512, height: 908 }
const left = { x: -1280, y: -256, width: 1280, height: 1024 }
const normal = { x: 27, y: 51, width: 907, height: 655 }
const minimum = { width: 590, height: 360 }
const edit = (data: unknown) => windowEdit(data, normal, [main, left], minimum)

test('extension window edits preserve unspecified components and use the owning display', () => {
  assert.deepEqual(edit({ left: 110 }).frame, { ...normal, x: 110 })
  assert.deepEqual(edit({ top: 0 }).frame, { ...normal, y: 24 })
  assert.deepEqual(edit({ left: -1111, top: -118, state: 'normal' }).frame, {
    ...normal,
    x: -1111,
    y: -118,
  })
  assert.deepEqual(edit({ left: -1111, top: -118, width: 1800, height: 1940 }).frame, left)
  assert.deepEqual(edit({ width: 310, height: 200 }).frame, { ...minimum, x: 27, y: 51 })
  assert.deepEqual(edit({ width: 1500 }).frame, { ...normal, x: 12, width: 1500 })
  assert.deepEqual(edit({ left: 10000 }).frame, { ...normal, x: 605 })
  assert.deepEqual(normal, { x: 27, y: 51, width: 907, height: 655 })
})

test('attention, focus and presentation state do not imply a position change', () => {
  assert.deepEqual(edit({ drawAttention: true, focused: false }), {
    drawAttention: true,
    focused: false,
    state: undefined,
    frame: undefined,
  })
  assert.deepEqual(edit({ state: 'fullscreen', focused: true }), {
    drawAttention: undefined,
    focused: true,
    state: 'fullscreen',
    frame: undefined,
  })
  assert.equal(edit({ state: 'minimized', focused: false }).state, 'minimized')
  assert.equal(edit({ drawAttention: false }).drawAttention, false)
  assert.equal(edit({}).frame, undefined)
})

test('invalid window changes and incompatible focus or dimensions are rejected as a unit', () => {
  for (const request of [
    null,
    [],
    false,
    1,
    'state',
    { state: 'locked-fullscreen' },
    { alwaysOnTop: true },
    { state: 'hidden' },
    { width: 0 },
    { width: 3.75 },
    { width: '810' },
    { height: -100 },
    { height: 2147483648 },
    { left: -2147483649 },
    { top: NaN },
    { top: Infinity },
    { focused: 1 },
    { drawAttention: null },
    { state: 'minimized', focused: true },
    { state: 'fullscreen', focused: false },
    { state: 'maximized', focused: false },
    { left: 0, state: 'fullscreen' },
    { height: 512, state: 'minimized' },
    { width: 803, state: 'maximized' },
  ]) {
    assert.throws(() => edit(request))
  }
  assert.throws(() => windowEdit({ width: 650 }, normal, [], minimum))
})
