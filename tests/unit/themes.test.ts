import { createRequire } from 'node:module'
import { crc32 } from 'node:zlib'
import { rampPNG } from '../../src/shared/rampPNG'
import { toDisplayP3 } from '../../src/shared/gamut'
import { threeColorGradient } from '../../src/shared/themeGradient'
import type { RGB } from '../../src/shared/types'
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
  assert.equal(dark.style['--base'], '#242537')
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
// Read the actual embedded pixels, checking the PNG with an independent decoder.
function readRamp(css: string) {
  const match = /xlink:href="data:image\/png;base64,([^"]+)"/.exec(decodeURIComponent(css))
  assert.ok(match)
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const { width, height, data }: { width: number; height: number; data: Buffer } = PNG.sync.read(
    Buffer.from(match[1], 'base64'),
  )
  const pixel = (x: number, y: number) => {
    const start = 4 * (Math.round((height - 1) * y) * width + Math.round((width - 1) * x))
    assert.equal(data[start + 3], 255)
    return Array.from(data.subarray(start, start + 3))
  }
  return pixel
}

test('wide color PNGs preserve repeated colors across rows and keep the Display P3 tag', () => {
  const a = [1.11, 0, 0.3],
    b = [0, 0.91, 0.25],
    c = [0.6, 0.4, 1.08]
  const pixels = new Float32Array([a, a, a, b, b, b, c, c, c, c, b, a].flat())
  const url = rampPNG(4, 3, pixels, 1, 0)
  const bytes = Buffer.from(url.split(',')[1], 'base64')
  const chunks = []
  for (let offset = 8; offset < bytes.length;) {
    const end = offset + 8 + bytes.readUInt32BE(offset)
    const type = bytes.toString('ascii', offset + 4, offset + 8)
    chunks.push(type)
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(offset + 4, end)), type)
    if (type === 'cICP') assert.deepEqual([...bytes.subarray(offset + 8, end)], [12, 13, 0, 1])
    offset = end + 4
  }
  assert.deepEqual(chunks, ['IHDR', 'cICP', 'IDAT', 'IEND'])
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const { data }: { data: Buffer } = PNG.sync.read(bytes)
  for (let i = 0; i < 12; i++) {
    const [r, g, b] = pixels.subarray(i * 3, i * 3 + 3)
    const rgb = toDisplayP3([r, g, b])
    const expected = new Uint8ClampedArray(rgb.map((v) => 255 * v))
    assert.deepEqual([...data.subarray(i * 4, i * 4 + 4)], [...expected, 255])
  }
})

test('the third dot mixes after the Oklab diagonal, including extended channels and reversed axes', () => {
  const rgb: RGB[] = [
    [1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ]
  const paint = (angle: number) => readRamp(threeColorGradient(rgb, angle, 1, 0))
  const forward = paint(135)
  assert.deepEqual(forward(0, 0), [255, 0, 0])
  assert.deepEqual(forward(0.38, 0), [140, 83, 162])
  assert.deepEqual(forward(0.76, 0), [0, 0, 255])
  assert.deepEqual(forward(1, 0), forward(0.76, 0))
  assert.deepEqual(forward(1, 1), [0, 231, 124])
  assert.deepEqual(forward(0, 1), [124, 231, 0])
  assert.deepEqual(paint(315)(0.62, 0), forward(0.38, 0))
  assert.deepEqual(paint(90)(0.76, 1), forward(1, 1))
  assert.deepEqual(paint(0)(0.5, 0), forward(1, 0))
  assert.deepEqual(paint(180)(0.5, 1), forward(1, 1))
  const wide = readRamp(
    threeColorGradient(
      [
        [1, 0, 0],
        [-0.16, 0, 1.08],
        [0, 1.08, 0],
      ],
      135,
      0.63,
      0.29,
    ),
  )
  assert.deepEqual(wide(1, 1), [65, 231, 158])
  assert.deepEqual(wide(1, 0), [48, 74, 247])
})

test('page two brand pairs retain their extended RGB rounding and overlay', () => {
  assert.deepEqual(
    paints[1].map((color) => arrange(color, 3)[1]),
    ['#eff1e3', '#efb19b', '#a6727f', '#eaaf5a', '#f0e941', '#a4f454', '#38e5e7', '#7f7edc', '#7f6589'],
  )
  const theme = { ...emptyTheme, colors: arrange('#6cbad9', 3), vibrant: true }
  const picked = themeValues(theme, true)
  assert.equal(picked.lightInk, false)
  for (const layer of ['--gradient', '--floating-gradient', '--window-fill'] as const) {
    const image = decodeURIComponent(picked.style[layer])
    assert.match(image, /width="calc\(101vw \+ 101vh\)"/)
    assert.match(image, /matrix\(1 0 -1 1 0 0\)/)
    const at = readRamp(picked.style[layer])
    assert.notDeepEqual(at(0, 0), at(1, 0))
    assert.notDeepEqual(at(1, 0), at(1, 1))
  }
  assert.ok(picked.style['--window-opacity'] < 1)
  assert.equal(themeValues(theme, true, { focused: false }).style['--window-opacity'], 1)
})

test('Space materials share the three dots but keep their own opacity, direction and appearance', () => {
  const theme = {
    ...emptyTheme,
    colors: ['#442211', '#00ffff', '#008855'],
    wheel: 'opposite' as const,
    angle: 315,
    intensity: 1,
  }
  const styles = themeValues(theme, true).style
  const fill = styles['--gradient']
  const preview = themeValues(theme, true, { surface: 'preview' }).style
  const picker = themeValues(theme, true, { surface: 'picker' }).style
  assert.deepEqual(picker, { ...preview, '--gradient': 'none' })
  const windows = ['--window-fill', '--floating-gradient', '--floating-page']
  for (const [name, value] of Object.entries(styles)) {
    assert.equal(
      preview[name as keyof typeof preview],
      windows.includes(name) ? 'var(--gradient)' : value,
      name,
    )
  }
  const live = styles['--window-fill']
  assert.notEqual(fill, live)
  assert.notEqual(styles['--floating-gradient'], fill)
  // Along the reversed diagonal the upper left is pure cyan before
  // applying the neutral material. The green-red gap gives its strength.
  const tint = (image: string) => {
    const [red, green] = readRamp(image)(0, 0)
    return (green - red) / 255
  }
  assert.ok(Math.abs(tint(fill) - solidAlpha(1)) <= 1 / 255)
  assert.ok(Math.abs(tint(live) * styles['--window-opacity'] - solidAlpha(1)) <= 1 / 255)
  const lighter = { ...theme, intensity: 0.1 }
  assert.ok(Math.abs(tint(themeValues(lighter, true).style['--gradient']) - solidAlpha(0.1)) <= 1 / 255)
  assert.equal(themeValues(theme, true).style['--gradient'], fill)
  assert.match(themeValues(THEMES.Lilac, true).style['--gradient'], /^linear-gradient\(150deg/)
  assert.match(
    themeValues({ ...theme, colors: theme.colors.slice(0, 2) }, true).style['--gradient'],
    /^linear-gradient\(315deg/,
  )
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

test('only active, tinted dark panels admit light from a live page', () => {
  const custom = { ...emptyTheme, colors: ['#1a1a1a'], material: 'light' as const, intensity: 1 }
  const { style } = themeValues(custom, true)
  assert.equal(style['--floating-opacity'], 0.87)
  // 74% swatch, 26% dark base and a further 13% of filtered light.
  assert.match(style['--floating-page'], /#1b1b1b/)
  assert.match(style['--floating-gradient'], /#1d1d1d/)
  for (const { style } of [
    themeValues(emptyTheme, true),
    themeValues(THEMES.Dusk, true),
    themeValues(custom, false),
    themeValues(custom, true, { focused: false }),
    themeValues({ ...custom, basicColor: true }, true),
  ]) {
    assert.equal(style['--floating-opacity'], 1)
    assert.equal(style['--floating-page'], style['--floating-gradient'])
  }
  const split = { ...custom, colors: ['#112266', '#220033'], contentAppearance: 'dark' as const }
  assert.equal(themeValues(split, true).style['--floating-opacity'], 0.87)
  assert.doesNotMatch(themeValues(split, true).style['--floating-page'], /NaN|Infinity/)
})

test('Peek takes both saved colors from the browser appearance even over a fixed Space', () => {
  const base: typeof emptyTheme = {
    ...emptyTheme,
    appearance: 'dark',
    contentAppearance: 'dark',
    semantic: {
      light: { backgroundExtra: [1, 0.98, 0.96, 1], foregroundPrimary: [0.6, 0.1, -0.01, 1] },
      dark: { background: [0.17, 0.02, 0.03, 1], foregroundPrimary: [1.01, 0.95, 0.97, 1] },
    },
  }
  const light = themeValues(base, false)
  assert.equal(light.dark, true)
  assert.equal(light.style['--peek-paper'], 'color(srgb 1 0.98 0.96)')
  assert.equal(light.style['--peek-ink'], 'color(srgb 0.6 0.1 -0.01)')
  const dark = themeValues({ ...base, appearance: 'light', contentAppearance: 'light' }, true)
  assert.equal(dark.dark, false)
  assert.equal(dark.style['--peek-paper'], 'color(srgb 0.17 0.02 0.03)')
  assert.equal(dark.style['--peek-ink'], 'color(srgb 1.01 0.95 0.97)')
})
