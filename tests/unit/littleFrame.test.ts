import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodePreferences } from '../../src/main/arcSwitch/preferences'
import { readLittleSize } from '../../src/main/littleSize'
import {
  expandedLittleFrame,
  littleFrame,
  littleOrigin,
  littleSearchFrame,
} from '../../src/shared/littleFrame'

test('Little Arc keeps a size but centers each new window on the display of the link', () => {
  const display = { x: -1728, y: -163, width: 1728, height: 1042 }
  assert.deepEqual(littleFrame(display), { x: -1456, y: -58, width: 1185, height: 832 })
  const size = { width: 895, height: 728 }
  assert.deepEqual(littleFrame(display, size), { x: -1311, y: -6, ...size })
  assert.deepEqual(littleFrame({ x: 12, y: 46, width: 700, height: 613 }, size), {
    x: 12,
    y: 46,
    width: 700,
    height: 613,
  })
  assert.deepEqual(littleFrame(display, { width: 0, height: NaN }), littleFrame(display))
  assert.deepEqual(littleFrame(display, null), littleFrame(display))
})

test('the Little Arc starting rectangle follows the link without going outside the live surface', () => {
  const frame = { x: 390, y: 70, width: 880, height: 620 }
  assert.deepEqual(littleOrigin(frame, { x: 545, y: 433 }), { x: 155, y: 363, scale: 0.2 })
  assert.deepEqual(littleOrigin(frame, { x: 10, y: 900 }), { x: 88, y: 558, scale: 0.2 })
  assert.deepEqual(littleOrigin(frame, { x: 1870, y: 5 }), { x: 792, y: 62, scale: 0.2 })
  // Even a page resized to exactly the dimensions of a card opens like a link.
  for (const width of [490, 790, 1185, 1688]) {
    const start = littleOrigin({ ...frame, width }, { x: 0, y: 0 })
    assert.equal(start.x, width * 0.1)
    assert.equal(start.scale, 0.2)
  }
  assert.equal(littleOrigin(frame, { x: 830, y: 380 }).x, 440)
})

test('an empty card is 20 pt from the usable top-right corner and opens down and left', () => {
  const display = { x: -1728, y: 32, width: 1728, height: 1085 }
  const card = littleSearchFrame(display)
  assert.deepEqual(card, { x: -510, y: 52, width: 490, height: 329 })
  assert.deepEqual(littleOrigin(card, { x: 0, y: 920 }, true), { x: 245, y: 164.5, scale: 0.98 })
  assert.deepEqual(expandedLittleFrame(display, card), { x: -1205, y: 52, width: 1185, height: 832 })
  assert.deepEqual(expandedLittleFrame(display, card, { width: 1186, height: 834 }), {
    x: -1206,
    y: 52,
    width: 1186,
    height: 834,
  })
  const small = { x: 200, y: -768, width: 700, height: 700 }
  const input = littleSearchFrame(small)
  assert.deepEqual(expandedLittleFrame(small, input), { x: 200, y: -748, width: 680, height: 680 })
  assert.deepEqual(expandedLittleFrame(small, { ...input, x: -151, y: -83 }), {
    x: 200,
    y: -348,
    width: 408,
    height: 280,
  })
  assert.deepEqual(littleSearchFrame({ x: 13, y: 22, width: 417, height: 320 }), {
    x: 13,
    y: 22,
    width: 417,
    height: 320,
  })
})

test('Little Arc recognizes a complete preferred size in XML, JSON data and binary preferences', () => {
  const size = { width: 681, height: 445 }
  const binary =
    'YnBsaXN0MDDRAQJfEBhMaXR0bGVCcm93c2VyV2luZG93X3NpemWiAwQjQIVIAAAAAAAjQHvIAAAAAAAICyYpMgAAAAAAAAEBAAAAAAAAAAUAAAAAAAAAAAAAAAAAAAA7'
  assert.deepEqual(decodePreferences(Buffer.from(binary, 'base64')).littleWindowSize, size)
  const xml = (s: string) =>
    decodePreferences(
      Buffer.from(
        '<plist version="1.0"><dict><key>LittleBrowserWindow_size</key>' + s + '</dict></plist>',
      ),
    ).littleWindowSize
  for (const encoded of [
    '<string>{681.3, 444.5}</string>',
    '<array><integer>681</integer><real>445.2</real></array>',
    '<dict><key>height</key><integer>445</integer><key>width</key><integer>681</integer></dict>',
    '<data>' + Buffer.from('[681,445]').toString('base64') + '</data>',
  ])
    assert.deepEqual(xml(encoded), size)
  for (const candidate of [
    null,
    0,
    '681x445',
    '{681, 445} extra',
    '{{0, 0}, {681, 445}}',
    [681, 445, 0],
    [681],
    [681, -20],
    [NaN, 445],
    [680, Infinity],
    [17000, 450],
    [407, 400],
    [900, 279],
    { width: '681', height: 445 },
    { ...size, x: 0 },
    { ...size, screenId: 2 },
  ])
    assert.equal(readLittleSize(candidate), undefined)
})
