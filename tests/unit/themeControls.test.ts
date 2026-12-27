import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readArcTheme, readLocalTheme } from '../../src/shared/arcFormat'
import { cloneTheme, nextTexture, THEMES, themeValues } from '../../src/shared/themes'
import { crossesMark, dialValue, ThemeEdits, wheelAdjustment } from '../../src/ui/spaces/themeControls'

test('the grain knob cycles four textures, including a distinct overlay for each saved appearance', () => {
  const solid = (overlay: string) => ({
    blendedSingleColor: {
      _0: {
        color: { red: 0.08, green: 0.54, blue: 0.72 },
        modifiers: { overlay, noiseFactor: 0.65, intensityFactor: 0.7 },
      },
    },
  })
  const theme = readArcTheme({
    background: { appearanceBased: { light: solid('denim'), dark: solid('tweed') } },
  })!
  assert.equal(theme.overlay, 'denim')
  assert.equal(theme.darkFill?.overlay, 'tweed')
  const local = readLocalTheme(JSON.parse(JSON.stringify(cloneTheme(theme))))!
  assert.equal(themeValues(local, false).style['--space-texture'], 'var(--denim-image)')
  assert.equal(themeValues(local, true).style['--space-texture'], 'var(--tweed-image)')
  assert.equal(nextTexture(local.overlay), 'tweed')
  assert.equal(nextTexture(local.darkFill?.overlay), 'grain')
  assert.equal(nextTexture(undefined), 'sand')
  assert.equal(nextTexture('grain'), 'sand')
  assert.equal(nextTexture('sand'), 'denim')
  const speckle = readArcTheme({
    background: { appearanceBased: { light: solid('grain'), dark: solid('sand') } },
  })!
  const restored = readLocalTheme(JSON.parse(JSON.stringify(cloneTheme(speckle))))!
  assert.equal(restored.darkFill?.overlay, 'sand')
  assert.equal(themeValues(restored, true).style['--space-texture'], 'var(--sand-image)')
  assert.equal(themeValues(restored, true).style['--grain'], 0.65)
  assert.equal(themeValues(restored, false).style['--grain'], 0.65)
  assert.equal(themeValues(restored, false).style['--space-texture'], 'var(--space-grain-image)')
  assert.equal(readLocalTheme({ ...theme, overlay: 'url(external)' })?.overlay, undefined)
  const mixed = readArcTheme({
    background: { appearanceBased: { light: solid('denim'), dark: solid('unknown') } },
  })!
  assert.equal(themeValues(mixed, true).style['--space-texture'], 'var(--space-grain-image)')
})

test('one theme undo step for each changed drag or wheel burst and no step for an idle press', () => {
  const edits = new ThemeEdits()
  const initial = cloneTheme(THEMES.Lilac)
  const a = { ...initial, grain: 0.25 },
    b = { ...initial, grain: 0.4 },
    c = { ...initial, grain: 0.75 }
  edits.start()
  assert.equal(edits.record(initial, cloneTheme(initial)), false)
  edits.end()
  assert.equal(edits.restore(initial), undefined)
  edits.start()
  edits.record(initial, a)
  edits.record(a, b)
  edits.end()
  assert.deepEqual(edits.restore(b), initial)
  assert.deepEqual(edits.restore(initial, true), b)
  edits.record(b, c, 'grain', 1000)
  edits.record(c, a, 'grain', 1070)
  edits.record(a, c, 'grain', 1470)
  const d = { ...c, intensity: 0.2 }
  edits.record(c, d, 'intensity', 1480)
  assert.deepEqual(edits.restore(d), c)
  assert.deepEqual(edits.restore(c), a)
  assert.deepEqual(edits.restore(a), b)
  assert.deepEqual(edits.restore(b, true), a)
  edits.record(a, initial)
  assert.equal(edits.restore(initial, true), undefined)
})
test('grain drag stops at twelve rather than wrapping around, and wheel notches are bounded', () => {
  assert.equal(dialValue(32, 0, 0, false), 0.25)
  assert.equal(dialValue(0, 32, 0.25, true), 0.5)
  assert.equal(dialValue(-32, 0, 0.5, true), 0.75)
  assert.equal(dialValue(1, -32, 0.99, true), 1)
  assert.equal(dialValue(-1, -32, 0.02, true), 0)
  assert.equal(dialValue(0, 0, 0.75, true), 0.75)
  assert.equal(wheelAdjustment(0.98, 0, -100, 0), 1)
  assert.equal(wheelAdjustment(0.1, -100, 0, 0), 0.05)
  assert.equal(wheelAdjustment(0.5, 0, 3, 1), 0.45)
  assert.equal(wheelAdjustment(0.01, 0, 1, 2), 0)
})
test('texture haptics tick on a crossing in either direction and when reaching a stop', () => {
  assert.equal(crossesMark('intensity', 0.05, 0.1), true)
  assert.equal(crossesMark('intensity', 0.1, 0.12), false)
  assert.equal(crossesMark('grain', 0.15, 0.1), false)
  assert.equal(crossesMark('grain', 0.22, 0.19), true)
  assert.equal(crossesMark('grain', 0.61, 0.60000000000001), true)
  assert.equal(crossesMark('grain', 0.6, 0.59), false)
  assert.equal(crossesMark('intensity', 0.01, 0), true)
  assert.equal(crossesMark('grain', 0.99, 1), true)
  assert.equal(crossesMark('grain', 1, 1), false)
})
