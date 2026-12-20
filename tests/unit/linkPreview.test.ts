import { test } from 'node:test'
import assert from 'node:assert/strict'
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
