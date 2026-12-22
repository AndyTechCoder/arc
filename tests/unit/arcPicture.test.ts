import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readArcPicture, pictureTarget, pictureOrigin } from '../../src/shared/arcPicture'
import { decodePreferences, preferenceLabels } from '../../src/main/arcSwitch/preferences'
import { placeVideo, onScreen } from '../../src/shared/picture'
import { documentFrame, documentLanding } from '../../src/shared/documentPicture'

const main = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 33, width: 1728, height: 1084 },
}
const left = {
  bounds: { x: -1440, y: -100, width: 1440, height: 900 },
  workArea: { x: -1440, y: -75, width: 1440, height: 835 },
}
const video = { screen: { _0: { bottomLeft: {} }, _1: [782, 440], _2: 0 } }
const call = {
  absolute: {
    _0: [
      [-1220, 930],
      [400, 272],
    ],
  },
}

test('Arc preferences import the two floating panel positions, preferring the current key', () => {
  const data = (v: unknown) => '<data>' + Buffer.from(JSON.stringify(v)).toString('base64') + '</data>'
  const parse = (pairs: string) =>
    decodePreferences(Buffer.from('<plist version="1.0"><dict>' + pairs + '</dict></plist>')).settings
  const old = '<key>LastPiPPosition</key>' + data({ screen: { _0: { topRight: {} } } })
  assert.deepEqual(parse(old).videoPosition, { kind: 'corner', corner: 'topRight' })
  const settings = parse(
    old +
      '<key>LastVideoPIPPosition</key>' +
      data(video) +
      '<key>LastDocumentPIPPosition</key><string>' +
      JSON.stringify(call) +
      '</string>',
  )
  assert.deepEqual(settings.videoPosition, {
    kind: 'corner',
    corner: 'bottomLeft',
    size: { width: 782, height: 440 },
  })
  assert.deepEqual(settings.documentPosition, {
    kind: 'absolute',
    box: { x: -1220, y: 930, width: 400, height: 272 },
  })
  assert.deepEqual(preferenceLabels(settings), [
    'Mini Video Player · Bottom left · 782 × 440 pt',
    'Floating call window · Custom position · 400 × 272 pt',
  ])
})

test('absolute coordinates convert from the primary lower left while calls keep the new site’s dimensions', () => {
  const target = pictureTarget(readArcPicture(call), 1117, [main, left], main)
  assert.equal(target.display, left)
  assert.equal(target.y, -85)
  const frame = documentFrame(left.workArea, { width: 500, height: 300, back: true, initial: false })
  const placed = pictureOrigin(frame, left.workArea, target)
  assert.deepEqual(documentLanding(placed, left.workArea), { x: -1220, y: -65, width: 500, height: 332 })
  const fallback = pictureTarget(readArcPicture(call), 1117, [main], main)
  assert.equal(fallback.display, main)
  assert.equal(fallback.x, undefined)
  const top = placeVideo(main, 2, fallback.width!)
  assert.deepEqual(pictureOrigin(top, main.workArea, fallback), {
    x: 1318,
    y: 43,
    width: 400,
    height: 200,
  })
})

test('corner positions use the current screen and the video aspect while ignoring stale display metadata', () => {
  const target = pictureTarget(readArcPicture(video), 1117, [main, left], left)
  const frame = placeVideo(left, 4 / 3, target.width!)
  const corner = pictureOrigin(frame, left.workArea, target)
  assert.deepEqual(onScreen(corner, left), { x: -1430, y: 163, width: 782, height: 587 })
})

test('malformed, ambiguous or offscreen positions never turn into native window coordinates', () => {
  for (const value of [
    { screen: { _0: { unhandled: {} } } },
    { screen: { _0: { topLeft: {}, topRight: {} } } },
    { screen: { _0: { topRight: {} }, _1: ['400', 200] } },
    {
      absolute: {
        _0: [
          [0, Infinity],
          [200, 100],
        ],
      },
    },
    {
      absolute: {
        _0: [
          [0, 0],
          [1, 0],
        ],
      },
    },
    {
      absolute: {
        _0: [
          [-170000, 0],
          [1, 1],
        ],
      },
    },
    {
      absolute: {
        _0: [
          [1, 2],
          [9, 16385],
        ],
      },
    },
    { ...call, ...video },
    { offscreen: {} },
    'text',
  ])
    assert.equal(readArcPicture(value), undefined)
})
