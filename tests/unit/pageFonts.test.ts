import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import {
  chooseSize,
  pageFonts,
  webFontPreferences,
  familyName,
  fontSizes,
  minimumSizes,
} from '../../src/shared/pageFonts'
import { separateWorkspace } from '../../src/shared/standalone'
import { createWorkspace } from '../../src/shared/workspace'

test('Arc uses separate fixed and variable sizes and the Mac defaults stay native', () => {
  assert.deepEqual(webFontPreferences(undefined, true), {
    defaultFontSize: 16,
    defaultMonospaceFontSize: 13,
    minimumFontSize: 0,
    defaultFontFamily: {
      standard: 'Times',
      serif: 'Times',
      sansSerif: 'Helvetica',
      monospace: 'Menlo',
      math: 'STIX Two Math',
      cursive: 'Apple Chancery',
      fantasy: 'Papyrus',
    },
  })
  assert.deepEqual(webFontPreferences(undefined, false), {})
  for (const size of fontSizes) assert.deepEqual(chooseSize(size), { size, fixed: size - 3 })
  for (const minimum of minimumSizes) assert.equal(pageFonts({ minimum }, true).minimum, minimum)
  assert.equal(pageFonts({ size: 17 }, true).fixed, 14)
  assert.equal(pageFonts({ size: 17, fixed: 15 }, true).fixed, 15)
  assert.deepEqual(
    pageFonts({ size: 90, fixed: -1, minimum: NaN, families: { standard: '.AppleSystemUIFont' } }, true),
    pageFonts(undefined, true),
  )
})

test('the switch keeps common families separate from each writing system', () => {
  const fonts = {
    standard: { Zyyy: 'Baskerville', Hani: 'Script-specific' },
    serif: { Zyyy: 'New York' },
    sansserif: { Zyyy: '  Helvetica Neue ' },
    fixed: { Zyyy: 'SF Mono' },
    math: { Zyyy: 'STIX Two Math' },
    fantasy: { Zyyy: 'Luminari' },
    cursive: { Zyyy: 'Snell Roundhand', Hang: 'Script-specific' },
  }
  const { changes, count } = profilePreferences(
    {
      webkit: {
        webprefs: { fonts, default_font_size: 19, default_fixed_font_size: 13, minimum_font_size: 12 },
      },
    },
    {},
  )
  assert.equal(count, 12)
  assert.deepEqual(changes.pageFonts, {
    size: 19,
    fixed: 13,
    minimum: 12,
    scripts: { Hani: { standard: 'Script-specific' }, Hang: { cursive: 'Script-specific' } },
    families: {
      standard: 'Baskerville',
      serif: 'New York',
      sansSerif: 'Helvetica Neue',
      monospace: 'SF Mono',
      math: 'STIX Two Math',
      fantasy: 'Luminari',
      cursive: 'Snell Roundhand',
    },
  })
  for (const mac of [true, false]) {
    const family: ReturnType<typeof webFontPreferences>['defaultFontFamily'] = webFontPreferences(
      changes.pageFonts,
      mac,
    ).defaultFontFamily
    assert.equal(family?.fantasy, 'Luminari')
    assert.equal(family?.cursive, 'Snell Roundhand')
  }
  assert.equal(
    webFontPreferences({ families: { fantasy: '.Private' } }, true).defaultFontFamily?.fantasy,
    'Papyrus',
  )
  assert.equal(
    webFontPreferences({ families: { cursive: 'Serif' } }, false).defaultFontFamily?.fantasy,
    undefined,
  )
  const bad = profilePreferences(
    {
      webkit: {
        webprefs: {
          default_font_size: '15',
          default_fixed_font_size: 1000,
          minimum_font_size: -8,
          fonts: {
            standard: { Hani: '', Invalid: 'A', latn: 'A' },
            fixed: { Zyyy: ['invalid'] },
            sansserif: { Zyyy: 'A"bad' },
            cursive: { Hant: '.Private', Zzzz: 'B' },
            fantasy: { Zyyy: 'LastResort' },
          },
        },
      },
    },
    {},
  )
  assert.equal(bad.changes.pageFonts, undefined)
  assert.equal(bad.count, 0)
  for (const name of [
    ' ',
    '.SF',
    'LastResort',
    'A"b',
    'A\\b',
    'A\rb',
    'A\u202eb',
    'a'.repeat(129),
    {},
    2,
  ])
    assert.equal(familyName(name), undefined)
  assert.equal(familyName('游明朝体'), '游明朝体')
})

test('a private window inherits type choices without sharing subsequent edits', () => {
  const data = createWorkspace()
  data.profiles[0].pageFonts = {
    size: 15,
    families: { standard: 'Geneva' },
    scripts: { Latn: { standard: 'A' } },
  }
  const other = separateWorkspace(data, 'incognito')
  const fonts = other.profiles[0].pageFonts!
  assert.deepEqual(fonts, data.profiles[0].pageFonts)
  fonts.families!.standard = 'Times'
  fonts.scripts!.Latn.standard = 'B'
  assert.equal(data.profiles[0].pageFonts.scripts?.Latn.standard, 'A')
  assert.equal(data.profiles[0].pageFonts.families?.standard, 'Geneva')
})
