import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  boostFonts,
  caseLabels,
  nextSize,
  nextCase,
  tintColor,
  type Tint,
  shuffleBoost,
  originalBoostEdits,
  hasBoostEdits,
} from '../../src/shared/boost'

const palette: Tint = {
  hue: 210,
  strength: 1,
  brightness: 100,
  saturation: 100,
  contrast: 100,
  invert: false,
}

function channels(input: string, edit: Partial<Tint> = {}) {
  const result = tintColor(input, { ...palette, ...edit })
  const values = result.match(/^hsl\(([-.\d]+) ([.\d]+)% ([.\d]+)% \/ ([.\d]+)\)$/)
  assert.ok(values, result)
  return values.slice(1).map((x) => Math.round(Number(x) * 1000) / 1000)
}

test('the two Boost handles tint the ends of the ramp with one shared intensity', () => {
  assert.deepEqual(channels('rgb(255, 255, 255)'), [210, 50, 90, 1])
  assert.deepEqual(channels('rgb(0, 0, 0)'), [255, 50, 20, 1])
  assert.deepEqual(channels('rgb(0, 0, 0)', { darkOffset: -30 }), [180, 50, 20, 1])
  assert.deepEqual(channels('rgb(255, 255, 255)', { darkOffset: -30 }), [210, 50, 90, 1])
  assert.deepEqual(channels('rgb(0, 0, 0)', { invert: true }), [210, 50, 90, 1])
  assert.deepEqual(channels('rgb(255, 255, 255)', { invert: true }), [255, 50, 20, 1])
})

test('colored swatches with the same lightness and saturation agree across hues and retain alpha', () => {
  const red = channels('rgba(255, 0, 0, 0.25)')
  assert.deepEqual(red, [232.5, 100, 55, 0.25])
  assert.deepEqual(channels('rgba(0, 255, 0, 0.25)'), red)
  assert.deepEqual(channels('rgba(0, 0, 255, 0.25)'), red)
  assert.deepEqual(channels('rgb(0, 0, 255)', { strength: 0 }), [232.5, 50, 50, 1])
  assert.deepEqual(channels('rgb(0, 0, 255)', { saturation: 0 }), [232.5, 100, 55, 1])
  assert.equal(tintColor('rgba(100, 50, 200, 0)', palette), 'rgba(100, 50, 200, 0)')
})

test('advanced contrast and brightness clamp out-of-range lightness while neutral leaves the hue alone', () => {
  assert.deepEqual(channels('rgb(0, 0, 255)', { strength: undefined }), [240, 100, 50, 1])
  assert.equal(channels('rgb(0, 0, 0)', { contrast: 200 })[2], 0)
  assert.equal(channels('rgb(255, 255, 255)', { brightness: 140 })[2], 98)
  assert.equal(channels('rgb(255, 255, 255)', { brightness: 80 })[2], 86)
})

test('the three advanced Boost sliders mix the original HSL with the wheel at the measured endpoints', () => {
  const strength = 0.7 ** (1 / 1.2)
  const ramp = (edits: Partial<Tint>) =>
    [0, 255].map((n) => channels('rgb(' + [n, n, n].join(',') + ')', { strength, ...edits })[2])
  assert.deepEqual(ramp({}), [14, 93])
  assert.deepEqual(ramp({ contrast: 0 }), [28, 86])
  assert.deepEqual(ramp({ contrast: 200 }), [0, 100])
  assert.deepEqual(ramp({ brightness: 0 }), [0, 73])
  assert.deepEqual(ramp({ brightness: 200 }), [34, 100])
  for (const [value, gray, red] of [
    [0, 70, 70],
    [50, 52.5, 77.5],
    [100, 35, 85],
    [200, 0, 100],
  ]) {
    assert.equal(channels('rgb(127, 127, 127)', { strength, saturation: value })[1], gray)
    assert.equal(channels('rgb(255, 0, 0)', { strength, saturation: value })[1], red)
  }
})

test('Size and Case each cycle once, and the second and last font samples stay in their measured slots', () => {
  let size = 100
  for (const n of [110, 125, 150, 90, 100]) {
    size = nextSize(size)
    assert.equal(size, n)
  }
  assert.equal(nextSize(120), 100)
  let casing: keyof typeof caseLabels = 'none'
  for (const label of ['AA', 'aa', 'Aa', 'Case']) {
    casing = nextCase(casing)
    assert.equal(caseLabels[casing], label)
  }
  assert.equal(boostFonts[1][0], 'Helvetica Neue')
  assert.equal(boostFonts.at(-1)?.[0], 'Wingdings')
})

test('a visual shuffle varies both handles, all three adjustments, inversion, text and zoom without touching code or Zaps', () => {
  const clean = {
    ...originalBoostEdits(),
    id: 'fixture',
    profileId: 'profile',
    name: 'Shared',
    enabled: false,
    host: 'example.com',
  }
  assert.equal(hasBoostEdits(clean), false)
  for (const field of [
    { hidden: ['aside'] },
    { css: 'p{}' },
    { js: '/*saved*/' },
    { size: 110 },
    { font: 'Avenir' },
    { invert: true },
    { strength: 0 },
  ])
    assert.equal(hasBoostEdits({ ...clean, ...field }), true)
  const designs = Array.from({ length: 15 }, (_, index) => shuffleBoost(() => index / 15))
  for (const key of [
    'hue',
    'strength',
    'darkOffset',
    'contrast',
    'saturation',
    'brightness',
    'invert',
    'case',
    'font',
    'size',
  ] as const) {
    assert.ok(new Set(designs.map((b) => b[key])).size > 1, key)
  }
  for (const look of designs) {
    for (const v of [look.brightness, look.contrast, look.saturation]) assert.ok(v >= 50 && v <= 150)
    assert.ok(look.strength > 0 && look.strength <= 1)
    assert.ok(look.darkOffset >= -180 && look.darkOffset <= 180)
    for (const key of ['hidden', 'css', 'js', 'jsOrigin', 'jsEnabled', 'enabled', 'name', 'sharedBy'])
      assert.ok(!(key in look), key)
  }
})
