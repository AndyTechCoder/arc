import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readArcTheme, readLocalTheme } from '../../src/shared/arcFormat'
import {
  arrangeFill,
  fromHex,
  padColor,
  padPoint,
  paints,
  primaryPalette,
} from '../../src/shared/colors'
import {
  linear,
  gamma,
  channels,
  displayColor,
  fromLinearP3,
  hexColor,
  toDisplayP3,
} from '../../src/shared/gamut'
import { siteThemeCSS } from '../../src/shared/siteTheme'
import { cloneTheme, themeValues } from '../../src/shared/themes'
import type { RGB } from '../../src/shared/types'

function match(samples: number[], expected: number[], delta = 1e-7) {
  assert.equal(samples.length, expected.length)
  samples.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < delta, samples + ' vs ' + expected))
}

const rgb = ([red, green, blue]: RGB) => ({ red, green, blue, alpha: 1, colorSpace: 'extendedSRGB' })
const single = (c: RGB) => ({
  blendedSingleColor: { color: rgb(c), translucencyStyle: 'dark', modifiers: { intensityFactor: 1 } },
})

test('extended sRGB keeps its sign, Display P3 primaries and the unquantized inverse', () => {
  for (const v of [-0.9, -0.34, -0.04, 0, 0.03, 0.5, 1.08]) {
    assert.ok(Math.abs(gamma(linear(v)) - v) < 1e-8)
    assert.equal(linear(-v), -linear(v))
  }
  const vivid: RGB = [1.08, -0.23, 0.5]
  assert.equal(hexColor(vivid), '#ff0080')
  match(
    toDisplayP3(vivid).map((c) => Math.max(0, c) * 255),
    [252, 0, 127],
    1,
  )
  match(
    toDisplayP3(channels('#ff0080')).map((c) => c * 255),
    [234, 51, 127],
    1.5,
  )
  for (const c of [vivid, [1, 0, 0], [0, 1, 0], [0, 0, 1], [-0.18, 0.45, 0.77]] as RGB[])
    match(fromLinearP3(toDisplayP3(c).map(linear)), c)
})

test('a single dark olive key retains its bright P3 folder outline after save and load', () => {
  const olive: RGB = [0.1326, 0.1354, -0.0207]
  const theme = readArcTheme(single(olive))!
  assert.deepEqual(theme.colors, ['#222300'])
  const plain = primaryPalette('#222300')
  const real = primaryPalette('#222300', olive)
  assert.notDeepEqual(real.extended, plain.extended)
  match(real.extended!.tintedLight!, [0.9554, 0.976, -0.3356], 0.001)
  assert.deepEqual(real.extended!.shadedDark, olive)
  const copied = cloneTheme(theme)
  assert.deepEqual(copied.extended, [olive])
  assert.notEqual(copied.extended![0], theme.extended![0])
  const reloaded = readLocalTheme(JSON.parse(JSON.stringify(copied)))!
  assert.deepEqual(themeValues(reloaded, true), themeValues(theme, true))
  const style = themeValues(reloaded, true).style
  assert.equal(style['--tone-deep'], 'color(srgb 0.1326 0.1354 -0.0207)')
  assert.match(style['--tone-light'], / -0\.335/)
  assert.match(style['--gradient'], /color\(srgb/)
  assert.match(style['--window-fill'], /color\(srgb/)
  assert.equal(primaryPalette('#222300'), plain)
})

test('an imported gradient and its palette stay numeric and opt-in page CSS keeps Arc hex notation', () => {
  const red: RGB = [1.018991947, 0.458895862, 0.402591884]
  const gold: RGB = [0.913607657, 0.703232825, -0.231447995]
  const theme = readArcTheme({
    background: {
      single: {
        blendedGradient: {
          baseColors: [
            rgb([0.97253412, 0.834938824, 0.345750153]),
            rgb([0.64194721, 0.95835561, 0.3305983]),
          ],
          overlayColors: [{ alpha: 0 }, rgb(red)],
        },
      },
    },
    primaryColorPalette: {
      shadedDark: rgb([0.436925769, 0.336244047, -0.08024805]),
      shaded: rgb(gold),
      midTone: rgb(gold),
      tintedLight: rgb([0.98897487, 0.930583596, 0.737779677]),
    },
  })!
  assert.deepEqual(theme.extended?.[2], red)
  assert.deepEqual(theme.palette?.extended?.midTone, gold)
  const restored = readLocalTheme(JSON.parse(JSON.stringify(theme)))!
  assert.deepEqual(restored.extended, theme.extended)
  assert.deepEqual(restored.palette, theme.palette)
  const copy = cloneTheme(theme)
  assert.notEqual(copy.palette!.extended!.shaded, theme.palette!.extended!.shaded)
  assert.equal(
    themeValues(restored, false).style['--tone-mid'],
    'color(srgb 0.91360766 0.70323282 -0.23144799)',
  )
  const css = siteThemeCSS(restored, 'auto', false)
  assert.match(css, /--arc-background-gradient-color2: #FF7567FF;/)
  assert.doesNotMatch(css, /color\(/)
})

test('wide color additions to local files cannot override legacy keys or inject CSS', () => {
  const valid = readArcTheme(single([1.08, -0.23, 0.5]))!
  for (const c of [
    [1, 0],
    [1, 0, 0, 0],
    [1, 0, -Infinity],
    [1, NaN, 0],
    ['url(x)', 0, 0],
    [1, 0, 1000],
    [-0.1, 1, 0.5],
    new Array(3),
  ]) {
    const fill = readLocalTheme({ ...valid, extended: [c] })!
    assert.deepEqual(fill.colors, ['#ff0080'])
    assert.equal(fill.extended, undefined)
    assert.equal(displayColor('#ff0080', c as RGB), '#ff0080')
  }
  assert.equal(readArcTheme(single([0.2, NaN, 1])), undefined)
})

test('pad hues run clockwise from red at the right and a secondary grab preserves its turn', () => {
  for (const [x, y, h] of [
    [225, 170, 0],
    [170, 225, 90],
    [115, 170, 180],
    [170, 115, 270],
  ]) {
    const picked = padColor(x, y, '#6cbad9', 0)
    const actual = fromHex(picked.hex, picked.srgb)
    match([actual.h > 359 ? 0 : actual.h], [h], 0.0001)
    const point = padPoint(picked.hex, picked.srgb)
    match([point.x, point.y], [x, y], 0.001)
  }
  // Opposite blue and orange dots measured on the Arc picker.
  const first = padColor(98, 126, '#6cbad9', 0)
  const opposite = padColor(242, 214, '#6cbad9', 180)
  match(first.srgb, opposite.srgb)
  match([fromHex(first.hex, first.srgb).h], [211.32], 0.2)
  const green = padColor(96, 210, '#226149', 0)
  match([fromHex(green.hex, green.srgb).h], [151.36], 0.4)
})

test('picker rotations retain a saturated handle and a trip through the add/remove buttons', () => {
  const color = padColor(190, 170, '#6cbad9', 0)
  assert.ok(color.srgb[1] < 0)
  const point = padPoint(color.hex, color.srgb)
  match([point.x, point.y], [190, 170], 1e-4)
  const fill = arrangeFill(color.hex, 3, 'opposite', color.srgb)
  assert.ok(fill.extended)
  const first = fromHex(fill.colors[0], fill.extended[0])
  for (const [i, hue] of [0, 150, 210].entries()) {
    const { h, s, b } = fromHex(fill.colors[i], fill.extended[i])
    match([h > 359 ? 0 : h, s, b], [hue, first.s, first.b], 1e-4)
  }
  for (const base of paints[1]) {
    const three = arrangeFill(base, 3)
    const two = arrangeFill(base, 2, 'analogous', three.extended?.[0])
    const again = arrangeFill(base, 3, 'analogous', two.extended?.[0])
    assert.deepEqual(again, three)
  }
})

test('saved semantic colors keep their own alpha and appearance while site data stays strictly hex', () => {
  const theme = readArcTheme({
    ...single([0.21, 0.43, 0.19]),
    semanticColorPalette: {
      appearanceBased: {
        _0: {
          light: {
            _0: { focus: { ...rgb([0.25, 0.5, 0.75]), alpha: 0.6 }, backgroundExtra: rgb([1, 1, 1]) },
          },
          dark: {
            focus: { ...rgb([0.9, 0.55, -0.2]), alpha: 0.81 },
            subtitle: rgb([0.31, 0.22, 0.08]),
            hover: { ...rgb([0.38, 0.41, 1.02]), alpha: 0.48 },
            extra: 'url(bad)',
          },
        },
      },
    },
  })!
  const edited = cloneTheme(theme)
  assert.notEqual(edited.semantic!.light!.focus, theme.semantic!.light!.focus)
  const saved = readLocalTheme(JSON.parse(JSON.stringify(edited)))!
  assert.deepEqual(saved.semantic, theme.semantic)
  // The Create menu and navigation menus follow the app appearance even
  // if the Space asks for the other one.
  const menu = themeValues({ ...saved, appearance: 'light' }, true).style
  assert.equal(menu['--menu-highlight'], 'color(srgb 0.38 0.41 1.02 / 0.48)')
  assert.equal(menu['--menu-secondary'], 'color(srgb 0.31 0.22 0.08)')
  assert.equal(menu['--menu-paper'], undefined)
  const pale = themeValues({ ...saved, appearance: 'dark' }, false).style
  assert.equal(pale['--menu-paper'], 'color(srgb 1 1 1)')
  assert.equal(pale['--menu-secondary'], undefined)
  const legacy = {
    ...saved,
    semantic: undefined,
    palette: { ...primaryPalette(), lightHover: '#abcdef89', darkHover: 'url(bad)' },
  }
  assert.equal(themeValues(legacy, false).style['--menu-highlight'], '#abcdef89')
  assert.equal(themeValues(legacy, true).style['--menu-highlight'], undefined)
  assert.equal(themeValues(legacy, true).style['--tip-cap'], '#abcdef89')
  assert.equal(themeValues(legacy, false).style['--tip-cap'], '#abcdef89')
  const light = siteThemeCSS(saved, 'auto', false)
  const dark = siteThemeCSS(saved, 'auto', true)
  assert.match(light, /--arc-palette-focus: #4080BF99;/)
  assert.match(dark, /--arc-palette-focus: #E68C00CF;/)
  assert.match(dark, /--arc-palette-subtitle: #4F3814FF;/)
  assert.equal((dark.match(/--arc-palette-/g) ?? []).length, 12)
  assert.doesNotMatch(dark, /url\(|--arc-palette-extra:/)
  const invalid = readLocalTheme({
    ...saved,
    semantic: { single: { foregroundPrimary: [0.8, 1, 0, 'url(x)'], focus: [2, 0, 0.75, Infinity] } },
  })!
  assert.equal(invalid.semantic, undefined)
})

test('Developer Mode composites extended dark focus over black before any clipping', () => {
  const theme = readArcTheme({
    ...single([0.3, 0.4, 0.8]),
    semanticColorPalette: {
      appearanceBased: {
        light: { focus: rgb([1, 0, 0]) },
        dark: {
          focus: { ...rgb([0.294, 0.329, 1.021]), alpha: 0.8075 },
          foregroundPrimary: rgb([0.92, 0.93, 1]),
          foregroundSecondary: { ...rgb([0.5, 0.55, 1]), alpha: 0.88 },
        },
      },
    },
  })!
  for (const dark of [true, false]) {
    const { style } = themeValues(theme, dark)
    assert.equal(style['--dev-surface'], 'color(srgb 0.237405 0.2656675 0.8244575)')
    assert.equal(style['--dark-primary'], 'color(srgb 0.92 0.93 1)')
    assert.equal(style['--dev-secondary'], 'color(srgb 0.5 0.55 1 / 0.88)')
  }
  theme.semantic!.dark!.focus![3] = Infinity
  assert.equal(themeValues(theme, false).style['--dev-surface'], undefined)
})

test('two-dot Space gradients apply their material before clipping an extended stop', () => {
  const keys: RGB[] = [
    [1.03, 0.1, -0.07],
    [0.1, 0.24, 1.08],
  ]
  const imported = readArcTheme({
    background: {
      single: {
        isVibrant: true,
        blendedGradient: {
          baseColors: keys.map(rgb),
          modifiers: { intensityFactor: 0.8 },
          translucencyStyle: 'light',
        },
      },
    },
  })!
  const restored = readLocalTheme(JSON.parse(JSON.stringify(imported)))!
  assert.deepEqual(restored.extended, keys)
  for (const focused of [true, false]) {
    const style = themeValues(restored, true, { focused }).style
    for (const key of ['--gradient', '--floating-gradient', '--window-fill'] as const) {
      const value = style[key]
      assert.match(
        value,
        /color-mix\(in srgb,color-mix\(in oklab,color\(srgb 1.03 0.1 -0.07\),color\(srgb 0.1 0.24 1.08\) 100%\)/,
      )
      assert.match(value, / 76%\)$/)
      assert.doesNotMatch(value, /NaN|Infinity/)
    }
  }
})

test('Arc’s 18 measured swatches move by whole percentage points of P3 lightness', () => {
  // Deltas relative to the original swatch in the four saved palette slots.
  const steps: Record<string, number[]> = {
    '#f29bbb': [-37, 0, 0, 19],
    '#a6729d': [-17, 0, 8, 40],
    '#f25e6b': [-25, 0, 3, 31],
    '#ff8558': [-33, 0, 0, 28],
    '#f8d558': [-46, -21, -21, 18],
    '#6cbad9': [-35, 0, 0, 27],
    '#666789': [-8, 0, 17, 48],
    '#ffe9f3': [-57, -16, -16, 0],
    '#ffcbd1': [-49, -9, -9, 7],
    '#defdeb': [-72, -47, -47, 0],
    '#c5c6e5': [-37, -4, -4, 12],
    '#4e3a5a': [0, 0, 34, 66],
    '#8f4042': [0, 0, 25, 55],
    '#d7b35d': [-35, 0, 0, 30],
    '#cdcca4': [-45, -8, -8, 18],
    '#7aa982': [-27, 0, 0, 34],
    '#226149': [0, 0, 21, 63],
    '#26456b': [0, 0, 34, 65],
  }
  const lightness = (color: RGB) => {
    const p3 = toDisplayP3(color)
    return 50 * (Math.max(...p3) + Math.min(...p3))
  }
  for (const [hex, increments] of Object.entries(steps)) {
    const fill = arrangeFill(hex, 1)
    assert.ok(fill.extended, hex)
    const source = fill.extended[0]
    assert.equal(hexColor(source), hex)
    const palette = primaryPalette(hex, source).extended!
    const levels = [palette.shadedDark, palette.shaded, palette.midTone, palette.tintedLight]
    match(
      levels.map((rgb) => lightness(rgb!) - lightness(source)),
      increments,
      0.00001,
    )
  }
})

test('the picker preserves catalog precision, including a negative red tone and the gold pair', () => {
  const mint = arrangeFill('#defdeb', 1)
  const tones = primaryPalette(mint.colors[0], mint.extended?.[0])
  match(
    tones.extended!.shadedDark!.map((v) => 255 * v),
    [-44, 103.2, 32.9],
    0.065,
  )
  match(
    tones.extended!.shaded!.map((v) => 255 * v),
    [-105.5, 219.7, 67.6],
    0.065,
  )
  const gold = arrangeFill('#f8d558', 3)
  assert.deepEqual(gold.colors, ['#f8d558', '#a4f454', '#ff7567'])
  match(toDisplayP3(gold.extended![0]), [0.95, 0.84, 0.428])
  const user: RGB = [248 / 255, 213 / 255, 88 / 255]
  assert.deepEqual(arrangeFill('#f8d558', 1, 'analogous', user).extended, [user])
  assert.notDeepEqual(primaryPalette('#f8d558', user), primaryPalette('#f8d558', gold.extended![0]))
  const orange = arrangeFill('#ff8558', 3)
  match(orange.extended![0].map(linear), [1, 0.235, 0.097])
})
