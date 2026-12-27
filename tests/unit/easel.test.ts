import test from 'node:test'
import assert from 'node:assert/strict'
import { wrapRows } from '../../src/ui/tools/easelDrawing'
import type { Easel, EaselObject } from '../../src/shared/types'
import {
  applySpacing,
  headingId,
  spacingAt,
  stretchSpacing,
  shifted,
  arrowHead,
  contains,
  cornerAt,
  cursor,
  defaultShade,
  elements,
  fitPoints,
  heading,
  placedShape,
  pointsOf,
  resize,
  shadeColor,
  snapped,
  textMetrics,
} from '../../src/shared/easel'
const item: EaselObject = {
  id: 'a',
  x: 200,
  y: 150,
  width: 160,
  height: 80,
  kind: 'rectangle',
  color: '#000000',
}

test('a click places a centred square, drags follow the pointer even above or left of the start', () => {
  assert.deepEqual(placedShape(item, { x: 200, y: 150 }), {
    ...item,
    x: 100,
    y: 50,
    width: 200,
    height: 200,
  })
  assert.deepEqual(placedShape(item, { x: 140, y: 125 }), {
    ...item,
    x: 140,
    y: 125,
    width: 60,
    height: 25,
  })
  assert.deepEqual(placedShape(item, { x: 140, y: 125 }, true), {
    ...item,
    x: 140,
    y: 90,
    width: 60,
    height: 60,
  })
  assert.equal(defaultShade('rectangle'), 'lightGreen')
  assert.equal(defaultShade('ellipse'), 'red')
  assert.equal(defaultShade('arrow'), 'lightBlue')
  assert.equal(shadeColor('lightGreen'), '#34e895')
  assert.equal(shadeColor('lightGreen', 'chill'), '#d0d87f')
  assert.equal(shadeColor('black', 'chill', true), '#ffffff')
})
test('each shape edge and corner stays pickable at any zoom and the opposite remains fixed', () => {
  for (const scale of [0.5, 1, 2]) {
    assert.equal(cornerAt(item, { x: 360 + 6 / scale, y: 175 }, scale), 'e')
    assert.equal(cornerAt(item, { x: 200, y: 153 }, scale), 'nw')
    assert.equal(cornerAt(item, { x: 352, y: 230 }, scale), scale >= 1 ? 's' : 'se')
  }
  assert.equal(cursor(cornerAt(item, { x: 200, y: 190 }, 1)), 'ew-resize')
  assert.equal(cursor(cornerAt(item, { x: 271, y: 150 }, 1)), 'ns-resize')
  const resized = resize(item, 'nw', -100, 50)
  assert.equal(resized.width, 260)
  assert.equal(resized.height, 30)
  assert.equal(resized.x + resized.width, 360)
  assert.equal(resized.y + resized.height, 230)
  assert.equal(resize(item, 'e', 100, 50).height, 80)
  assert.equal(resize(item, 'e', 100, 50).width, 260)
  assert.equal(resize({ ...item, kind: 'image' }, 'se', 100, 50).height, 130)
  assert.equal(cornerAt({ ...item, kind: 'link' }, item, 1), undefined)
  assert.equal(contains({ ...item, kind: 'ellipse' }, item, 1), false)
})

test('text ignores vertical deltas and left resizes keep the right side stationary', () => {
  const text: EaselObject = { ...item, kind: 'text' }
  assert.equal(resize(text, 's', 90, 80), text)
  const wider = resize(text, 'nw', -100, -50)
  assert.equal(wider.y, text.y)
  assert.equal(wider.x, 100)
  assert.equal(wider.width, 260)
  assert.equal(wider.height, text.height)
  assert.equal(resize(text, 'se', 0, 100), text)
  assert.equal(textMetrics({ style: 'h2', face: 'hip' }).size, 21)
  const doc: Easel = {
    id: 'd',
    type: 'easel',
    title: 'Travel',
    profileId: 'p',
    updated: 1,
    objects: [item],
  }
  assert.equal(heading(doc)?.x, 53)
  assert.equal(heading(doc)?.width, 894)
  assert.equal(heading(doc)?.y, 52)
  assert.deepEqual(elements({ ...doc, titleFrame: null }), [item])
})

test('only the stroke or arrowhead catches the pointer, moving the start through the end flips it', () => {
  const a = { x: 150, y: 100 },
    b = { x: 250, y: 180 }
  const arrow = fitPoints({ ...item, kind: 'arrow' }, [a, b])
  assert.deepEqual(pointsOf(arrow), [a, b])
  assert.equal(contains(arrow, { x: 245, y: 105 }, 1), false)
  const wing = arrowHead(a, b)[0]
  assert.ok(Math.abs(Math.hypot(wing.x - b.x, wing.y - b.y) - 32) < 1e-6)
  assert.equal(contains(arrow, wing, 1), true)
  assert.equal(cornerAt(arrow, a, 1), 'start')
  assert.equal(cornerAt(arrow, b, 1), 'end')
  const flip = resize(arrow, 'start', 160, 120)
  assert.deepEqual(pointsOf(flip), [{ x: 310, y: 220 }, b])
  assert.equal(flip.x, 250)
  assert.equal(flip.y, 180)
})

test('alignment uses the nearest edge or centre in viewport space and never sticks to itself', () => {
  const other = { ...item, id: 'b', x: 355, y: 194, width: 95, height: 116 }
  const result = snapped(item, [item, other], 1)
  assert.equal(result.item.x, 195)
  assert.equal(result.item.y, 154)
  assert.equal(result.guides.length, 2)
  assert.deepEqual(snapped(item, [item, other], 2).guides, [])
  assert.deepEqual(snapped(item, [item], 1), { item, guides: [] })
})

test('narrow captions wrap between whole characters and preserve deliberate empty lines', () => {
  const ctx = { measureText: (text: string) => ({ width: text.length }) } as CanvasRenderingContext2D
  assert.deepEqual(wrapRows(ctx, 'e\u0301👨‍👧🇬🇧\n\na b', 1), ['e\u0301', '👨‍👧', '🇬🇧', '', 'a', 'b'])
  assert.deepEqual(wrapRows(ctx, 'Hello  again\nnow', 5), ['Hello', 'again', 'now'])
})

test('a spacing cut includes the exact bottom edge, freezes membership and keeps newer metadata', () => {
  const inside = { ...item, id: 'paragraph', y: 121, height: 24 }
  const link: EaselObject = { ...item, id: 'link', y: 500, kind: 'link' }
  const board: Easel = {
    type: 'easel',
    id: 'board',
    profileId: 'profile',
    updated: 1,
    title: 'Flowers',
    objects: [inside, item, link],
    thumbnail: link.id,
  }
  const cut = spacingAt(elements(board), 230)
  assert.deepEqual([...cut.ids], ['a', 'link'])
  const upward = stretchSpacing(cut, -400)
  assert.deepEqual(upward.ids, cut.ids)
  assert.equal(shifted(inside, upward), inside)
  assert.equal(shifted(item, upward).y, 0)
  assert.equal(shifted(link, upward).y, 350)
  assert.equal(item.y, 150)
  board.objects[2] = { ...link, description: 'Arrived during drag' }
  board.objects.push({ ...link, id: 'arrival' })
  applySpacing(board, stretchSpacing(upward, 287.25))
  assert.deepEqual(
    board.objects.map((o) => o.y),
    [121, 207.25, 557.25, 500],
  )
  assert.equal(board.objects[2].description, 'Arrived during drag')
  assert.equal(board.thumbnail, link.id)
  assert.equal(board.titleFrame, undefined)
  const all = spacingAt(elements(board), 10)
  assert.ok(all.ids.has(headingId))
  applySpacing(board, stretchSpacing(all, -75))
  assert.equal(heading(board)?.y, 0)
  assert.equal(board.objects[0].y, 69)
  board.titleFrame = null
  applySpacing(board, stretchSpacing(all, 49))
  assert.equal(heading(board), undefined)
})
