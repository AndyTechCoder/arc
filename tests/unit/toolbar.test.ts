import test from 'node:test'
import assert from 'node:assert/strict'
import { toolbarStrip, stripColor, toolbarPalette } from '../../src/shared/toolbar'

test('the toolbar patch is in logical points, inside a classic scrollbar at site zoom', () => {
  assert.deepEqual(toolbarStrip(800, 800, 1), { x: 798, y: 0, width: 2, height: 12 })
  assert.deepEqual(toolbarStrip(640, 628, 1.25), { x: 783, y: 0, width: 2, height: 12 })
  assert.deepEqual(toolbarStrip(1298, 1285, 0.8), { x: 1026, y: 0, width: 2, height: 12 })
  for (const width of [0, 1, -1, Infinity, NaN, 123456789])
    assert.equal(toolbarStrip(width, width, 1), undefined)
  assert.equal(toolbarStrip(100, 88, NaN), undefined)
})

test('a thin red rule over green contributes only its share of the patch', () => {
  const pixels: number[] = []
  for (let y = 0; y < 12; y++)
    for (let x = 0; x < 2; x++) pixels.push(...(y < 2 ? [0, 0, 255, 255] : [0, 255, 0, 255]))
  for (const scale of [1, 2]) {
    const raw: Uint8Array = new Uint8Array(
      Array(scale * scale)
        .fill(pixels)
        .flat(),
    )
    assert.equal(stripColor(raw), '#2bd500')
  }
  assert.equal(stripColor(new Uint8Array([30, 10, 70, 85, 0, 0, 0, 0])), '#f8dae4')
  assert.equal(stripColor(new Uint8Array(8), true), '#121212')
  assert.equal(stripColor(new Uint8Array(8)), '#ffffff')
  assert.equal(stripColor(new Uint8Array([255, 255, 255, 255])), '#ffffff')
  for (const bytes of [[], [255]]) assert.equal(stripColor(new Uint8Array(bytes)), undefined)
})

test('the toolbar keeps a white initial fill and switches ink with the page', () => {
  for (const color of [undefined, 'transparent', 'url(https://example.com)', 'red', '#12345678']) {
    assert.deepEqual(toolbarPalette(color), { fill: '#ffffff', dark: false })
  }
  assert.equal(toolbarPalette('#222222').dark, true)
  assert.equal(toolbarPalette('#f6f8fa').dark, false)
  assert.equal(toolbarPalette('#00ff00').dark, false)
  assert.equal(toolbarPalette('#ff0000').dark, true)
})
