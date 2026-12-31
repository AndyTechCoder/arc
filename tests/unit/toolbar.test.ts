import test from 'node:test'
import { frameRegion, linkImage } from '../../src/main/paint'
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

test('the toolbar uses canvas ink until a valid page sample takes over', () => {
  for (const color of [undefined, 'transparent', 'url(https://example.com)', 'red', '#12345678']) {
    assert.deepEqual(toolbarPalette(color), { fill: '#ffffff', dark: false })
    assert.deepEqual(toolbarPalette(color, true), { fill: '#000000', dark: true })
  }
  assert.deepEqual(toolbarPalette('#f6f8fa', true), { fill: '#f6f8fa', dark: false })
  assert.equal(toolbarPalette('#222222').dark, true)
  assert.equal(toolbarPalette('#f6f8fa').dark, false)
  assert.equal(toolbarPalette('#00ff00').dark, false)
  assert.equal(toolbarPalette('#ff0000').dark, true)
})

test('a toolbar or Peek crop uses the full frame’s pixel scale exactly once', () => {
  const view = { width: 786, content: 771, height: 588, ratio: 2, zoom: 1 }
  const strip = toolbarStrip(view.width, view.content, view.zoom)!
  const retina = { width: 1572, height: 1176 }
  const logical = { width: 786, height: 588 }
  assert.deepEqual(frameRegion(strip, logical, view), strip)
  assert.deepEqual(frameRegion(strip, retina, view), { x: 1538, y: 0, width: 4, height: 24 })
  const link = { x: 56, y: 128, width: 83, height: 25 }
  assert.deepEqual(frameRegion(link, retina, view), { x: 112, y: 256, width: 166, height: 50 })
  const zoomed = { width: 629, content: 617, height: 470, ratio: 2.5, zoom: 1.25 }
  assert.deepEqual(frameRegion(link, retina, zoomed), { x: 112, y: 256, width: 166, height: 50 })
  assert.deepEqual(frameRegion(link, logical, zoomed), link)
  const fractional = { width: 900, content: 900, height: 660, ratio: 1.5, zoom: 1 }
  assert.deepEqual(
    frameRegion({ x: 3, y: 7, width: 11, height: 5 }, { width: 1350, height: 990 }, fractional),
    { x: 5, y: 11, width: 16, height: 7 },
  )
  assert.equal(frameRegion(link, { width: 786, height: 286 }, view), undefined)
  assert.equal(frameRegion(link, retina, { ...view, zoom: NaN }), undefined)
  assert.equal(frameRegion(link, retina, { ...view, ratio: 0 }), undefined)
  assert.equal(frameRegion({ ...link, x: -1 }, retina, view), undefined)
  assert.equal(frameRegion({ ...link, y: 582 }, retina, view), undefined)
  assert.equal(frameRegion({ ...link, x: 750 }, retina, view), undefined)
})

test('a fractional Peek never asks for a capture outside the integer crop budget', async () => {
  const guest = {
    isBeingCaptured: () => {
      throw Error('unexpected capture')
    },
  } as unknown as Electron.WebContents
  const link = { x: 0.5, y: 1, width: 2000, height: 1500 }
  for (const box of [
    link,
    { ...link, x: -0.5 },
    { ...link, y: Number.NaN },
    { ...link, width: 0 },
    { ...link, height: Infinity },
    { ...link, x: 0x7fffffff, width: 1 },
  ])
    assert.equal(await linkImage(guest, box), null)
})
