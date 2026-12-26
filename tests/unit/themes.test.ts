import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, paints, displayP3, toastColors, primaryPalette } from '../../src/shared/colors'
import {
  themeGround,
  THEMES,
  materialColor,
  solidAlpha,
  themeValues,
  emptyTheme,
  themeStops,
} from '../../src/shared/themes'

test('the empty pad resolves both Arc defaults and a fixed four-tone primary palette', () => {
  const light = themeValues(emptyTheme, false)
  const dark = themeValues(emptyTheme, true)
  assert.equal(light.style['--key'], '#c8caff')
  assert.equal(dark.style['--key'], '#01021f')
  assert.equal(dark.style['--base'], '#232436')
  assert.equal(primaryPalette().midTone, '#8389ff')
  // The Mac's blue is 259/255 in the file. Only the legacy hex clips it.
  assert.equal(dark.style['--tone-mid'], 'color(srgb 0.51372549 0.5372549 1.01568627)')
  assert.equal(light.style['--tone-mid'], dark.style['--tone-mid'])
  assert.equal(light.lightInk, false)
  assert.equal(dark.lightInk, true)
  assert.deepEqual(emptyTheme.colors, [])
})
test('solid and gradient materials fit measured Arc foreground and inactive patches', () => {
  const check = (hex: string, expected: number[], tolerance = 3) => {
    for (const [i, value] of expected.entries()) {
      const actual = parseInt(hex.slice(i * 2 + 1, i * 2 + 3), 16)
      assert.ok(Math.abs(actual - value) <= tolerance, hex + ' vs ' + expected.join('/'))
    }
  }
  const key = '#26456b'
  // This navy capture used an earlier saved theme without a light style.
  const one = themeGround('dark', true, true, { systemDark: true })
  // The two navy readings on this display were captured in Display P3.
  const p3 = (hex: string) =>
    '#' +
    displayP3(hex)
      .map((v) =>
        Math.round(255 * v)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  check(p3(materialColor(key, solidAlpha(1), one, 0)), [42, 60, 86])
  check(p3(materialColor(key, solidAlpha(1), one, 255)), [66, 83, 110])
  const inactive = themeGround('dark', true, true, { systemDark: true, focused: false })
  check(materialColor(key, solidAlpha(0.8), inactive, 255), [33, 53, 77])
  assert.equal(inactive.transmission, 0)
  const windowBehind = { systemDark: true, focused: false }
  assert.equal(themeGround('light', true, true, windowBehind).floor, 207)
  const gradient = themeGround('light', false, true, windowBehind)
  check(materialColor('#6cbad9', solidAlpha(0.8), gradient, 0), [146, 193, 215])
  const active = themeGround('light', false, true, {})
  check(materialColor('#6cbad9', solidAlpha(0.8), active, 0), [94, 139, 162])
  check(materialColor('#6cbad9', solidAlpha(0.8), active, 255), [144, 187, 210])
  const dark = themeGround('dark', false, true, {})
  check(materialColor('#666789', solidAlpha(0.8), dark, 0), [79, 78, 100])
  check(materialColor('#666789', solidAlpha(0.8), dark, 255), [112, 112, 134])
})
test('page two brand pairs retain their extended RGB rounding and overlay', () => {
  assert.deepEqual(
    paints[1].map((color) => arrange(color, 3)[1]),
    ['#eff1e3', '#efb19b', '#a6727f', '#eaaf5a', '#f0e941', '#a4f454', '#38e5e7', '#7f7edc', '#7f6589'],
  )
  const theme = { ...emptyTheme, colors: arrange('#6cbad9', 3), vibrant: true }
  const picked = themeValues(theme, true)
  assert.equal(picked.lightInk, false)
  assert.match(picked.style['--gradient'], /45deg.*transparent.*135deg.*76%/)
  assert.ok(picked.style['--window-opacity'] < 1)
  assert.equal(themeValues(theme, true, { focused: false }).style['--window-opacity'], 1)
})

test('notifications use unblended colors from the active half including the two default color pairs', () => {
  const fill = (theme: typeof emptyTheme, dark: boolean) => toastColors(themeStops(theme, dark).raw)
  assert.deepEqual(fill(emptyTheme, false), { dark: false, rgb: '157 105 181' })
  assert.deepEqual(fill(emptyTheme, true), { dark: true, rgb: '42 5 103' })
  const halves = {
    ...emptyTheme,
    colors: ['#1a1a1a'],
    darkFill: { ...emptyTheme, colors: ['#1e3a8a', '#3b2a7a'] },
  }
  assert.deepEqual(fill(halves, false), { dark: true, rgb: '13 13 13' })
  assert.deepEqual(fill(halves, true), { dark: true, rgb: '28 31 120' })
  assert.deepEqual(fill({ ...halves, appearance: 'light' }, true), fill(halves, false))
})

test('a preset flattens over the actual desktop ground even with a different page appearance', () => {
  const read = (focused: boolean, systemDark: boolean) =>
    themeValues(THEMES.Lilac, true, { focused, systemDark }).style
  const front = read(true, true)
  const inactive = read(false, true)
  const lightDesktop = read(false, false)
  assert.equal(front['--window-opacity'], 0.89)
  for (const style of [inactive, lightDesktop]) {
    assert.equal(style['--window-opacity'], 1)
    assert.equal(style['--window-fill'], style['--gradient'])
    assert.equal(style['--key'], front['--key'])
  }
  assert.notEqual(inactive['--base'], lightDesktop['--base'])
})

test('sidebar titles keep the primary tone in both appearances, including extended blue', () => {
  const title = (source: typeof emptyTheme, dark: boolean) =>
    themeValues(source, dark).style['--tab-ink']
  assert.equal(title(emptyTheme, true), 'color(srgb 0.86823529 0.87470588 1.00411765)')
  assert.equal(title(emptyTheme, false), 'color(srgb 0.03647059 0.04941176 0.30823529)')
  const gray = { ...emptyTheme, colors: ['#333333'], appearance: 'dark' as const }
  assert.equal(title(gray, true), '#e0e0e0')
  assert.equal(
    title({ ...gray, palette: primaryPalette('#333333') }, true),
    'color(srgb 0.88 0.88 0.88)',
  )
  const deep = themeValues({ ...gray, palette: primaryPalette() }, true, { focused: false })
  assert.equal(deep.style['--tab-ink'], title(emptyTheme, true))
})

test('custom title colors from Arc follow the content appearance rather than the system', () => {
  const base: typeof emptyTheme = {
    ...emptyTheme,
    colors: ['#17172b'],
    material: 'light',
    semantic: { light: { title: [0.2, 0.13, 0.02, 1] }, dark: { title: [0.97, 0.91, 1.015, 0.95] } },
  }
  const dark = themeValues({ ...base, contentAppearance: 'dark' }, false)
  const light = themeValues({ ...base, contentAppearance: 'light' }, true)
  assert.equal(dark.style['--tab-ink'], 'color(srgb 0.97 0.91 1.015 / 0.95)')
  assert.equal(light.style['--tab-ink'], 'color(srgb 0.2 0.13 0.02)')
})
