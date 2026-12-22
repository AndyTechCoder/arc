import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  documentFrame,
  validDocumentPicture,
  headerHeight,
  documentLanding,
  slideDocument,
  pictureFlight,
  magnifyDocument,
} from '../../src/shared/documentPicture'

const area = { x: -1200, y: 45, width: 1200, height: 800 }
const request = { width: 375, height: 270, back: true, initial: false }

test('document windows reserve the full requested height below the controls and stay inside the work area', () => {
  const frame = documentFrame(area, request)
  assert.deepEqual(frame, {
    width: 375,
    height: 302,
    x: -385,
    y: 533,
    minWidth: 228,
    minHeight: 104 + headerHeight,
    maxWidth: 960,
    maxHeight: 640,
  })
  const last = { x: -400, y: 95, width: 365, height: 190 }
  assert.deepEqual(documentFrame(area, request, last), { ...frame, ...last })
  assert.deepEqual(documentFrame(area, { ...request, initial: true }, last), frame)
  assert.deepEqual(documentFrame(area, request, { x: 1440, y: -600, width: 1920, height: 1 }), {
    ...frame,
    x: -960,
    y: 45,
    width: 960,
    height: 136,
  })
  const small = { x: 10, y: 20, width: 90, height: 70 }
  const tiny = documentFrame(small, request)
  assert.deepEqual(tiny, { ...small, minWidth: 90, minHeight: 70, maxWidth: 90, maxHeight: 70 })
})

test('document requests must supply both dimensions or neither and real boolean options', () => {
  assert.ok(validDocumentPicture(request))
  assert.ok(validDocumentPicture({ ...request, width: 0, height: 0 }))
  for (const width of [-1, NaN, Infinity, 0])
    assert.equal(validDocumentPicture({ ...request, width }), false)
  assert.equal(validDocumentPicture({ ...request, height: 0 }), false)
  assert.equal(validDocumentPicture({ ...request, back: 1 as unknown as boolean }), false)
})

test('a document released off the side keeps its height and slides only through the crossed edge', () => {
  const area = { x: 0, y: 33, width: 1728, height: 1084 }
  const box = { x: -200, y: 186, width: 400, height: 272 }
  const landing = (x: number, y: number) => documentLanding({ ...box, x, y }, area)
  const left = landing(-200, 186)
  assert.deepEqual(left, { ...box, x: 10 })
  assert.deepEqual(landing(1528, 186), { ...box, x: 1318 })
  assert.deepEqual(landing(381, 981), { ...box, x: 381, y: 835 })
  assert.deepEqual(landing(-210, 2), { ...box, x: 10, y: 43 })
  assert.deepEqual(landing(2, 845), { ...box, x: 2, y: 845 })
  assert.deepEqual(slideDocument(box, left, 0), box)
  assert.deepEqual(slideDocument(box, left, 400), left)
  let x = box.x
  for (let t = 0; t < 400; t++) {
    const frame = slideDocument(box, left, t)
    assert.equal(Object.is(frame.x, -0), false)
    assert.ok(frame.x >= x && frame.x <= 10)
    assert.equal(frame.y, 186)
    x = frame.x
  }
})

test('document magnification keeps the point below the fingers and a usable header on the monitor', () => {
  const box = { x: -900, y: 210, width: 400, height: 272 }
  assert.deepEqual(magnifyDocument(box, area, 200, 152, 0.25), {
    x: -950,
    y: 180,
    width: 500,
    height: 332,
  })
  assert.deepEqual(magnifyDocument(box, area, 20, 25, 0), box)
  const hit = magnifyDocument({ ...box, x: -515, y: 60 }, area, 200, 152, 1)
  assert.deepEqual(hit, { x: -810, y: 55, width: 800, height: 512 })
})

test('native PiP startup stalls cannot consume the whole spring in a single frame', () => {
  const start = { x: 334, y: 450, width: 320, height: 177 }
  const target = { ...start, x: 1590, y: 40 }
  const advance = pictureFlight(start, target, 1000)
  assert.deepEqual(advance(1000), start)
  assert.deepEqual(advance(1740), slideDocument(start, target, 50))
  assert.deepEqual(advance(1752), slideDocument(start, target, 62))
  assert.deepEqual(advance(1751), slideDocument(start, target, 62))
  for (let ms = 16; ms <= 368; ms += 16) {
    assert.deepEqual(advance(1752 + ms), slideDocument(start, target, 62 + ms))
  }
  assert.deepEqual(advance(2150), target)
})
