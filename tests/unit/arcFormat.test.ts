import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readArcTheme, readLocalTheme } from '../../src/shared/arcFormat'
import { switcherHighlight } from '../../src/shared/switcher'
import { siteThemeCSS } from '../../src/shared/siteTheme'
import { parseImport, importPlan } from '../../src/shared/transfer'
import { emptyTheme, themeStops, themeValues } from '../../src/shared/themes'
import { createWorkspace, validateWorkspace } from '../../src/shared/workspace'

const rgb = (red: number, green: number, blue: number, alpha = 1) => ({
  red,
  green,
  blue,
  alpha,
  colorSpace: 'extendedSRGB',
})
const solid = (red: number) => ({
  isVibrant: true,
  style: {
    color: {
      _0: {
        blendedSingleColor: {
          _0: {
            color: rgb(red, 0.1, 0.4),
            modifiers: { noiseFactor: 0.125, intensityFactor: 1 },
            translucencyStyle: 'dark',
          },
        },
      },
    },
  },
})
test('reading the saved light and dark halves preserves the source palette and switches on appearance', () => {
  const theme = readArcTheme({
    background: { appearanceBased: { light: solid(1), dark: solid(0.3) } },
    primaryColorPalette: {
      shadedDark: rgb(0.3, 0.2, 0.1),
      shaded: rgb(0.5, 0.4, 0.2),
      midTone: rgb(0.6, 0.5, 0.7),
      tintedLight: rgb(1, 0.93, 0.95),
    },
  })!
  assert.equal(theme.colors[0], '#ff1a66')
  assert.equal(theme.darkFill?.colors[0], '#4d1a66')
  assert.equal(theme.grain, 0.125)
  const light = themeValues(theme, false).style
  const dark = themeValues(theme, true).style
  assert.notEqual(light['--base'], dark['--base'])
  assert.equal(light['--tone-deep'], '#4d331a')
  assert.equal(light['--tone-deep'], dark['--tone-deep'])
})
test('a Space can consist only of a name and a three-color gradient, with transparent stops omitted', () => {
  const gradient = {
    baseColors: [rgb(0.8, 1.02, -0.1), rgb(0, 0.2, 0.8)],
    overlayColors: [rgb(0, 0, 0, 0), rgb(0.2, 0.4, 0.5)],
    wheel: { complimentary: {} },
    modifiers: { intensityFactor: 0, noiseFactor: 0.34 },
  }
  const theme = {
    background: { single: { _0: { style: { color: { _0: { blendedGradient: { _0: gradient } } } } } } },
  }
  const plan = parseImport(
    JSON.stringify({
      spaces: ['sample', { title: 'Reading', customInfo: { windowTheme: theme } }],
      items: [],
    }),
  )
  const model = createWorkspace()
  const out = importPlan(model, plan, model.profiles[0].id, [0])
  assert.equal(out.inserted.length, 1)
  const imported = model.spaces[2].theme
  assert.deepEqual(imported.colors, ['#ccff00', '#0033cc', '#336680'])
  assert.equal(imported.intensity, 0)
  assert.equal(imported.grain, 0.34)
  assert.equal(imported.wheel, 'opposite')
  validateWorkspace(model)
})
test('unrecognized theme styles fall back to the local palette and never import CSS', () => {
  assert.equal(
    readArcTheme({
      background: { single: { _0: { style: { color: { _0: { wallpaper: 'url(nope)' } } } } } },
    }),
    undefined,
  )
  const theme = readArcTheme({
    blendedGradient: { baseColors: [{ red: 'url(nope)', green: 1, blue: 0.2 }] },
  })
  assert.equal(theme, undefined)
})

test('saved hover colors survive the import and a local round trip for both desktop appearances', () => {
  const theme = readArcTheme({
    background: { appearanceBased: { light: solid(1), dark: solid(0.3) } },
    primaryColorPalette: {
      shadedDark: rgb(0.22, 0.19, 0.2),
      shaded: rgb(0.38, 0.34, 0.4),
      midTone: rgb(0.55, 0.5, 0.51),
      tintedLight: rgb(0.94, 0.93, 0.95),
    },
    semanticColorPalette: {
      appearanceBased: {
        dark: { hover: rgb(0.36, 0.392, 1.019, 0.48) },
        light: { hover: rgb(0.78, 0.71, 0.84) },
      },
    },
  })!
  assert.equal(switcherHighlight(theme, true), '#5c64ff7a')
  assert.equal(switcherHighlight(theme, false), '#c7b5d6ff')
  const copy = readLocalTheme(JSON.parse(JSON.stringify(theme)))!
  assert.deepEqual(copy.palette, theme.palette)
  assert.equal(switcherHighlight({ ...copy, appearance: 'light' }, true), '#c7b5d6ff')
  assert.equal(switcherHighlight({ ...copy, appearance: 'dark' }, false), '#5c64ff7a')
  assert.match(siteThemeCSS(copy, 'auto', true), /--arc-palette-hover: #5C64FF7A;/)
  assert.equal(
    readLocalTheme({ ...copy, palette: { ...copy.palette, darkHover: 'var(--other)' } })?.palette
      ?.darkHover,
    undefined,
  )
})
test('the switcher uses the active Space tones even when two Spaces share the same accent', () => {
  const neutral = { ...emptyTheme, colors: ['#161616'] }
  assert.equal(switcherHighlight(emptyTheme, true), '#5c64ff7a')
  assert.equal(switcherHighlight(neutral, true), '#5656567a')
  assert.equal(switcherHighlight({ ...emptyTheme, darkFill: neutral }, true), '#5656567a')
  assert.equal(
    switcherHighlight({ ...emptyTheme, darkFill: neutral }, false),
    switcherHighlight(emptyTheme, false),
  )
})

test('translucency and text appearance on a dark Mac stay independent after a round trip', () => {
  const black = rgb(0.1, 0.1, 0.1)
  const swatch = (style?: string, content = 'dark') =>
    readArcTheme({
      contentOverBackgroundAppearance: content,
      blendedSingleColor: { color: black, translucencyStyle: style, modifiers: { intensityFactor: 1 } },
    })!
  const original = swatch('light')
  const theme = readLocalTheme(JSON.parse(JSON.stringify(original)))!
  assert.equal(theme.contentAppearance, 'dark')
  assert.equal(theme.material, 'light')
  const sample = (value: typeof theme, focused: boolean) =>
    themeValues(value, true, { systemDark: true, focused })
  assert.equal(sample(theme, true).lightInk, true)
  assert.equal(sample(swatch('light', 'light'), true).lightInk, false)
  assert.equal(sample(theme, true).style['--window-opacity'], 1 - 0.26 * 0.515)
  assert.equal(sample(swatch('dark'), true).style['--window-opacity'], 1 - 0.26 * 0.35)
  assert.deepEqual(sample(swatch(), false).style, sample(swatch('dark'), false).style)
  const grey = (css: string) => +(css.match(/color\(srgb ([\d.]+)/)?.[1] ?? '0') * 255
  const parked = sample(theme, false).style
  assert.ok(Math.abs(grey(parked['--gradient']) - 72) < 1)
  assert.ok(Math.abs(grey(parked['--floating-gradient']) - 27) < 1)
  assert.ok(Math.abs(grey(sample(theme, true).style['--floating-gradient']) - 29) < 1)
})

test('the appearance-based default stores paint for both backdrops but no editable colors', () => {
  const byte = (r: number, g: number, b: number) => rgb(r / 255, g / 255, b / 255)
  const half = (light: boolean) => ({
    isVibrant: false,
    style: {
      color: {
        _0: {
          blendedGradient: {
            _0: {
              baseColors: light
                ? [byte(200, 202, 255), byte(255, 229, 229)]
                : [byte(1, 2, 31), byte(26, 0, 31)],
              modifiers: { intensityFactor: light ? 0.5 : 0.8, noiseFactor: 0 },
            },
          },
        },
      },
    },
  })
  const theme = readArcTheme({
    background: { appearanceBased: { _0: { light: half(true), dark: half(false) } } },
    primaryColorPalette: {
      _0: {
        midTone: byte(131, 137, 259),
        tintedLight: byte(237, 238, 255),
        shaded: byte(49, 57, 255),
        shadedDark: byte(31, 42, 255),
      },
    },
  })!
  assert.equal(theme.palette?.extended?.midTone?.[2], 259 / 255)
  const saved = readLocalTheme(JSON.parse(JSON.stringify(theme)))!
  for (const dark of [false, true]) {
    const { empty, theme: fill, raw } = themeStops(saved, dark)
    const fallback = themeStops(emptyTheme, dark)
    assert.equal(empty, true)
    assert.deepEqual(raw, fallback.raw)
    assert.equal(fill.intensity, dark ? 0.8 : 0.5)
    assert.equal(fill.intensity, fallback.theme.intensity)
    assert.equal(fill.extended?.length, 2)
    assert.equal(themeValues(saved, dark).style['--window-opacity'], 1)
  }
  assert.deepEqual(saved.colors, ['#c8caff', '#ffe5e5'])
  assert.deepEqual(saved.darkFill?.colors, ['#01021f', '#1a001f'])
  assert.equal(themeStops({ ...saved, darkFill: undefined }, false).empty, false)
  assert.equal(
    themeStops({ ...saved, darkFill: { ...saved.darkFill!, colors: ['#01021f', '#1a0020'] } }, true)
      .empty,
    false,
  )
  assert.equal(
    themeStops({ ...saved, palette: { ...saved.palette!, midTone: '#8388ff' } }, false).empty,
    false,
  )
  assert.equal(themeStops({ ...saved, colors: [...saved.colors, '#112233'] }, true).empty, false)
})
