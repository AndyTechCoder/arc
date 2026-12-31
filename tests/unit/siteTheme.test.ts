import test from 'node:test'
import assert from 'node:assert/strict'
import { pageTheme, siteThemeCSS } from '../../src/shared/siteTheme'
import type { Theme } from '../../src/shared/types'
import { emptyTheme } from '../../src/shared/themes'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('the twelve default dark CSS colors include the two translucent interaction states', () => {
  const css = siteThemeCSS(emptyTheme, 'auto', true)
  const hues = Object.fromEntries(
    Array.from(css.matchAll(/--arc-palette-(\w+): (#[A-F\d]{8});/g), (m) => [m[1], m[2]]),
  )
  assert.deepEqual(hues, {
    title: '#DEDFFDFF',
    subtitle: '#76777FFF',
    background: '#0A0D4BFF',
    backgroundExtra: '#050625FF',
    foregroundPrimary: '#ECEDFEFF',
    foregroundSecondary: '#8489FBFF',
    foregroundTertiary: '#3139FBFF',
    focus: '#4D54FBCE',
    hover: '#5D64FB7A',
    cutoutColor: '#212AFBFF',
    maxContrastColor: '#ECEDFEFF',
    minContrastColor: '#212AFBFF',
  })
  assert.match(css, /--arc-background-gradient-color0: #01021FFF;/)
  assert.match(siteThemeCSS(emptyTheme, 'light', true), /--arc-background-gradient-color0: #C8CAFFFF;/)
})

test('page palettes use the saved primaries and reject non-colors in even one stop', () => {
  const gold = {
    ...emptyTheme,
    colors: ['#f8d558', '#a4f454'],
    palette: { shadedDark: '#6f5600', shaded: '#e9b300', midTone: '#e9b300', tintedLight: '#fcedbc' },
  }
  const sheet = siteThemeCSS(gold, 'light', true)
  assert.match(sheet, /--arc-palette-backgroundExtra: #FEFDFCFF;/)
  assert.match(sheet, /--arc-palette-title: #211A00FF;/)
  assert.match(sheet, /--arc-background-gradient-color1: #A4F454FF;/)
  assert.equal(siteThemeCSS({ ...gold, colors: ['#abc123', '#abc123;display:none'] }, 'auto', true), '')
  gold.palette.midTone = 'red'
  assert.equal(siteThemeCSS(gold, 'light', false), '')
})

test('a Favorite follows Spaces, a Today tab and its parked Peek stay put, and a different Profile has no palette', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const favorite = openTab(data, 'https://example.org/', { spaceId: personal.id, zone: 'favorites' })
  const today = openTab(data, 'https://example.net/', { spaceId: personal.id, zone: 'today' })
  const forPage = (id: string, profile = work.profileId, owner?: string) =>
    pageTheme(data, id, profile, work.id, owner)
  assert.equal(forPage(favorite.activePage), undefined)
  data.settings.shareTheme = true
  assert.equal(forPage(favorite.activePage), work.theme)
  assert.equal(forPage(today.activePage), personal.theme)
  assert.equal(forPage('peek', work.profileId, today.id), personal.theme)
  assert.equal(forPage(today.activePage, 'other'), undefined)
  assert.equal(forPage('little'), work.theme)
})

test('gold and blue tint the field, commands and recent tabs from the original extended channels', () => {
  const tones: NonNullable<Theme['palette']> = {
    shadedDark: '#6f5600',
    shaded: '#e9b300',
    midTone: '#e9b300',
    tintedLight: '#fcedbc',
    extended: {
      shadedDark: [0.436925769, 0.336244047, -0.08024805],
      tintedLight: [0.98897487, 0.930583596, 0.737779677],
    },
  }
  const gold = { ...emptyTheme, colors: ['#f8d558'], palette: tones }
  const colors = (theme: Theme, dark: boolean) =>
    Object.fromEntries(
      Array.from(
        siteThemeCSS(theme, 'auto', dark).matchAll(/--arc-palette-(\w+): (#[A-F\d]{8});/g),
        (m) => [m[1], m[2]],
      ),
    )
  const light = colors(gold, false)
  assert.equal(light.subtitle, '#C6BB91FF')
  assert.equal(light.focus, '#B7AA75FF')
  assert.equal(light.hover, '#E2DDC8FF')
  assert.equal(light.background, '#F1EEE3FF')
  const dark = colors(gold, true)
  assert.equal(dark.focus, '#8B7721CE')
  assert.equal(dark.hover, '#9684367A')
  assert.equal(dark.title, '#E9E6D6FF')
  assert.equal(dark.subtitle, '#7E775EFF')
  const blue: Theme = {
    ...gold,
    palette: {
      ...tones,
      shadedDark: '#1f2aff',
      extended: { shadedDark: [0.1224, 0.1661, 1.0259] },
    },
  }
  assert.equal(colors(blue, false).subtitle, '#A5AAFFFF')
  assert.equal(colors(blue, false).focus, '#8F95FFFF')
  assert.equal(colors(blue, true).focus, '#4B54FFCE')
  assert.equal(colors(blue, true).hover, '#5C64FF7A')
  // Only an explicitly saved semantic entry overrides a calculated one.
  const explicit: Theme = {
    ...blue,
    semantic: { dark: { hover: [0.5, 0.25, 1.08, 0.4] } },
  }
  assert.equal(colors(explicit, true).hover, '#8040FF66')
  assert.equal(colors(explicit, true).focus, '#4B54FFCE')
})
