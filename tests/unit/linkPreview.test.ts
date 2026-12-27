import { test } from 'node:test'
import assert from 'node:assert/strict'
import { areaBounds, viewportFraction, visibleLink } from '../../src/shared/pageViewport'
import { modifiedClick, previewText } from '../../src/shared/linkPreview'

const normal = { optionLittle: true, shiftPeek: true, peekPage: false, little: false }
const noKeys = { primary: false, option: false, shift: false }
const command = { ...noKeys, primary: true }
const shift = { ...noKeys, shift: true }
const option = { ...noKeys, option: true }

test('compact hover hides the scheme and trailing slash, the instructions preserve a real path', () => {
  const root = new URL('https://fast.com/')
  const link = new URL('https://www.example.org:8443/a/b/?topic=1#next')
  assert.deepEqual(previewText(root, noKeys, normal), { address: 'fast.com' })
  assert.deepEqual(previewText(root, command, normal), {
    address: 'https://fast.com',
    suffix: 'in a new tab',
  })
  assert.deepEqual(previewText(link, undefined, normal), {
    address: 'www.example.org:8443/a/b?topic=1#next',
  })
  assert.deepEqual(previewText(link, shift, normal), { address: link.href, suffix: 'in Peek' })
  for (const host of ['127.0.0.1', '[::1]'])
    assert.deepEqual(previewText(new URL('http://' + host + ':34080/next'), command, normal), {
      address: host + ':34080/next',
    })
})

test('modified click decisions are shared by the preview and page, including a second Shift-click inside Peek', () => {
  assert.equal(modifiedClick(noKeys, normal), undefined)
  assert.equal(modifiedClick(noKeys, normal, true), 'background')
  assert.equal(modifiedClick(shift, normal, true), 'foreground')
  assert.equal(modifiedClick(shift, normal), 'peek')
  assert.equal(modifiedClick(shift, { ...normal, shiftPeek: false }), undefined)
  assert.equal(modifiedClick(shift, { ...normal, peekPage: true }), 'window')
  assert.equal(modifiedClick(option, normal), 'split')
  assert.equal(modifiedClick({ ...command, option: true }, normal), 'little')
  assert.equal(modifiedClick({ ...command, shift: true }, normal), 'foreground')
})

test('all three modifiers split and preserve the measured Peek wording', () => {
  const keys = { primary: true, option: true, shift: true }
  const link = new URL('https://example.com/film')
  assert.equal(modifiedClick(keys, normal), 'split')
  assert.equal(previewText(link, keys, normal).suffix, 'in Split View')
  const peek = { ...normal, peekPage: true }
  assert.equal(modifiedClick(keys, peek), 'split')
  assert.equal(previewText(link, keys, peek).suffix, 'in a new tab and focus it')
  assert.equal(previewText(link, option, peek).suffix, 'in Split View')
  assert.equal(modifiedClick({ ...option, shift: true }, peek), 'window')
})

test('Little Arc follows 1.178 for shift, command, option and middle clicks', () => {
  const little = { ...normal, little: true }
  for (const keys of [shift, { ...shift, option: true }]) {
    assert.equal(modifiedClick(keys, little), 'window')
    assert.deepEqual(previewText(new URL('https://example.com/page'), keys, little), {
      address: 'https://example.com/page',
      suffix: 'in a new window',
    })
  }
  for (const keys of [command, option]) assert.equal(modifiedClick(keys, little), 'current')
  assert.equal(modifiedClick(noKeys, little, true), 'current')
  assert.equal(modifiedClick({ ...command, option: true }, little), 'little')
  assert.equal(
    modifiedClick({ ...command, option: true }, { ...little, optionLittle: false }),
    'current',
  )
})

test('pinch clips a Peek source at the visible edges but keeps full Zap bounds', () => {
  const view = { x: 120, y: 80, width: 400, height: 300, scale: 2 }
  const link = { x: 100, y: 335, width: 120, height: 90 }
  assert.deepEqual(visibleLink(link, view), { x: 0, y: 510, width: 200, height: 90 })
  assert.deepEqual(viewportFraction(link, view), { x: -0.05, y: 0.85, width: 0.3, height: 0.3 })
  assert.equal(visibleLink({ ...link, x: 520 }, view), undefined)
  assert.equal(visibleLink({ ...link, y: -12 }, view), undefined)
})

test('image map regions follow the rendered image, including reversed corners, clipping and scale', () => {
  const box = { x: 51, y: 24, width: 400, height: 150 }
  const area = (shape: string, coords: string) => areaBounds(shape, coords, box, 200, 100)
  assert.deepEqual(area('rect', '55,40,5,20'), { x: 61, y: 54, width: 100, height: 30 })
  assert.deepEqual(area('circle', '190 52 20'), { x: 391, y: 72, width: 60, height: 60 })
  assert.deepEqual(area('poly', '-25,24 124,6 55,75 10,96'), { x: 51, y: 33, width: 248, height: 135 })
  for (const [name, coords] of [
    ['default', '2,30,40,50'],
    ['rect', '5,6,n/a,10'],
    ['circ', '4,5'],
    ['poly', '2,3,7,10'],
    ['rect', '1 '.repeat(40000)],
  ])
    assert.deepEqual(area(name, coords), box)
})
