import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readArcTheme } from '../../src/shared/arcFormat'
import { parseImport, importPlan } from '../../src/shared/transfer'
import { themeValues } from '../../src/shared/themes'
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
