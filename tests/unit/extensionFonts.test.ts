import test from 'node:test'
import assert from 'node:assert/strict'
import {
  effectiveFonts,
  fontChange,
  fontDetails,
  fontOperation,
  type FontOverrides,
} from '../../src/main/extensionFontValues'
import { webFontPreferences } from '../../src/shared/pageFonts'

test('font overrides compose per field without overwriting imported settings or the fixed size', () => {
  const base = { size: 18, minimum: 8, families: { standard: 'Georgia', cursive: 'Snell Roundhand' } }
  const original = structuredClone(base)
  const first = {
    id: 'a',
    values: { DefaultFontSize: 24, standard: 'Helvetica', fixed: 'Menlo', MinimumFontSize: 0 },
  }
  const second = { id: 'b', values: { standard: 'Times', sansserif: 'Arial', fantasy: 'Luminari' } }
  const active = effectiveFonts(base, [first, second], true)
  assert.deepEqual(active.settings, {
    size: 24,
    fixed: 15,
    minimum: 0,
    families: {
      standard: 'Times',
      cursive: 'Snell Roundhand',
      monospace: 'Menlo',
      sansSerif: 'Arial',
      fantasy: 'Luminari',
    },
  })
  assert.deepEqual(fontChange(active, 'a', 'standard'), {
    name: 'onFontChanged',
    details: {
      script: 'Zyyy',
      genericFamily: 'standard',
      fontId: 'Times',
      levelOfControl: 'controlled_by_other_extensions',
    },
  })
  assert.deepEqual(fontDetails(active, 'b', 'standard'), {
    fontId: 'Times',
    levelOfControl: 'controlled_by_this_extension',
  })
  assert.deepEqual(fontChange(active, 'b', 'DefaultFontSize'), {
    name: 'onDefaultFontSizeChanged',
    details: { pixelSize: 24, levelOfControl: 'controlled_by_other_extensions' },
  })
  assert.deepEqual(fontDetails(active, 'b', 'MinimumFontSize'), {
    pixelSize: 0,
    levelOfControl: 'controlled_by_other_extensions',
  })
  assert.deepEqual(fontDetails(active, 'b', 'DefaultFixedFontSize'), {
    pixelSize: 15,
    levelOfControl: 'controllable_by_this_extension',
  })
  const values = fontOperation('clear', 'Font', { genericFamily: 'standard' }).edit(second.values)
  const next = effectiveFonts(base, [first, { ...second, values }], true)
  assert.equal(next.values.standard, 'Helvetica')
  assert.equal(next.owners.standard, 'a')
  assert.equal(next.owners.fixed, 'a')
  assert.equal(next.owners.fantasy, 'b')
  assert.equal(next.values.math, 'STIX Two Math')
  assert.equal(next.values.cursive, 'Snell Roundhand')
  assert.equal(second.values.standard, 'Times')
  assert.deepEqual(base, original)
  assert.equal(effectiveFonts(base, [], true).settings, base)
  assert.equal(effectiveFonts(undefined, [{ id: 'a', values: {} }], false).settings, undefined)
})

test('all seven common-script names and three sizes reach native page preferences', () => {
  let values: FontOverrides = {}
  const names = {
    standard: 'A',
    serif: 'B',
    sansserif: 'C',
    fixed: 'D',
    cursive: 'E',
    fantasy: 'F',
    math: 'G',
  }
  for (const [genericFamily, fontId] of Object.entries(names))
    values = fontOperation('set', 'Font', { genericFamily, fontId, script: 'Zyyy' }).edit(values)
  for (const [key, pixelSize] of [
    ['DefaultFontSize', 22],
    ['DefaultFixedFontSize', 14],
    ['MinimumFontSize', 8],
  ] as const)
    values = fontOperation('set', key, { pixelSize }).edit(values)
  const layer = { id: 'first', values }
  const { settings } = effectiveFonts(undefined, [layer], false)
  assert.deepEqual(webFontPreferences(settings, false), {
    defaultFontSize: 22,
    defaultMonospaceFontSize: 14,
    minimumFontSize: 8,
    defaultFontFamily: {
      standard: 'A',
      serif: 'B',
      sansSerif: 'C',
      monospace: 'D',
      cursive: 'E',
      fantasy: 'F',
      math: 'G',
    },
  })
  assert.equal(fontOperation('get', 'Font', { genericFamily: 'sansserif' }).key, 'sansserif')
  assert.equal(fontOperation('get', 'MinimumFontSize', undefined).key, 'MinimumFontSize')
  assert.equal(
    fontOperation('set', 'Font', { genericFamily: 'fixed', fontId: '' }).edit(values).fixed,
    undefined,
  )
  assert.equal(
    fontOperation('clear', 'MinimumFontSize', undefined).edit(values).MinimumFontSize,
    undefined,
  )
})

test('invalid font options cannot choose a scope, an unknown script or unsafe preferences', () => {
  for (const [name, input] of [
    ['Font', {}],
    ['Font', { genericFamily: 'sansSerif' }],
    ['Font', { genericFamily: 'serif', script: 'Zzzz', fontId: 'B' }],
    ['Font', { genericFamily: 'serif', fontId: 'B', scope: 'incognito_session_only' }],
    ['Font', { genericFamily: 'fixed', fontId: '\u202eInvalid' }],
    ['Font', { genericFamily: 'cursive', fontId: '.Private' }],
    ['Font', { genericFamily: '__proto__', fontId: 'Invalid' }],
    ['Font', { genericFamily: 'serif', fontId: false }],
    ['__proto__', {}],
    ['constructor', {}],
    ['MinimumFontSize', { pixelSize: -1 }],
    ['MinimumFontSize', { pixelSize: '11' }],
    ['DefaultFontSize', { pixelSize: 4.5 }],
    ['DefaultFixedFontSize', { pixelSize: 1000 }],
    ['DefaultFontSize', null],
    ['DefaultFontSize', []],
    ['DefaultFontSize', { pixelSize: 15, profileId: 'other' }],
  ])
    assert.throws(() => fontOperation('set', name, input).edit({}), Error, JSON.stringify(input))
})
test('writing systems override one field at a time and clear back to the original Profile', () => {
  const base = {
    scripts: {
      Jpan: { serif: 'Hiragino Mincho ProN', sansSerif: 'Gothic' },
      Hans: { serif: 'Songti SC' },
    },
    families: { serif: 'Times' },
  }
  const saved = structuredClone(base)
  const japanese = { genericFamily: 'serif', script: 'Jpan' }
  const cyrillic = { genericFamily: 'fixed', script: 'Cyrl' }
  const one = fontOperation('set', 'Font', { ...japanese, fontId: 'New Mincho' })
  const two = fontOperation('set', 'Font', { ...cyrillic, fontId: 'Mono' })
  const values = two.edit(one.edit({}))
  const override = fontOperation('set', 'Font', { ...japanese, fontId: 'Another Mincho' })
  const first = { id: 'one', values }
  const second = { id: 'two', values: override.edit({}) }
  const active = effectiveFonts(base, [first, second], true)
  assert.deepEqual(active.settings?.scripts, {
    ...saved.scripts,
    Jpan: { ...saved.scripts.Jpan, serif: 'Another Mincho' },
    Cyrl: { monospace: 'Mono' },
  })
  assert.deepEqual(fontChange(active, 'one', one.key), {
    name: 'onFontChanged',
    details: {
      script: 'Jpan',
      genericFamily: 'serif',
      fontId: 'Another Mincho',
      levelOfControl: 'controlled_by_other_extensions',
    },
  })
  assert.deepEqual(fontDetails(active, 'one', two.key), {
    fontId: 'Mono',
    levelOfControl: 'controlled_by_this_extension',
  })
  assert.equal(fontDetails(active, 'one', 'serif').fontId, 'Times')
  assert.equal(
    fontDetails(active, 'one', fontOperation('get', 'Font', { ...japanese, script: 'Hans' }).key).fontId,
    'Songti SC',
  )
  const after = effectiveFonts(
    base,
    [first, { id: 'two', values: fontOperation('clear', 'Font', japanese).edit(second.values) }],
    true,
  )
  assert.equal(fontDetails(after, 'one', one.key).fontId, 'New Mincho')
  const user = effectiveFonts(base, [], true)
  assert.equal(fontDetails(user, 'one', one.key).fontId, 'Hiragino Mincho ProN')
  assert.equal(fontDetails(user, 'one', two.key).fontId, '')
  assert.deepEqual(base, saved)
})

test('an invalid script or field in an old font grant cannot reach a page', () => {
  const stale = {
    'serif:__proto__': 'Invalid',
    'standard:Latn:Hans': 'Extra',
    'invalid:Jpan': 'Invalid',
    'serif:Cyrl': '.Private',
    'fixed:Zyyy': 'Conflicting',
  }
  const active = effectiveFonts(undefined, [{ id: 'one', values: stale as FontOverrides }], true)
  assert.deepEqual(active.owners, {})
  assert.equal(active.settings, undefined)
})
