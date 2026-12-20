import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentFrame, validDocumentPicture, headerHeight } from '../../src/shared/documentPicture'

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
