import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extensionBadge,
  extensionPosition,
  tabAction,
  actionColor,
} from '../../src/shared/extensionActions'

test('badge ink aligns to the bottom right until it spans the middle of the icon', () => {
  assert.deepEqual(extensionBadge('7', 16), { width: 7, left: 8, top: 8, text: '7' })
  assert.deepEqual(extensionBadge('42', 16), { width: 8, left: 7, top: 8, text: '42' })
  assert.deepEqual(extensionBadge('1234', 16), { width: 14, left: 1, top: 8, text: '1234' })
  assert.equal(extensionBadge('🇺🇸😀😇😁', 18).text, '🇺🇸😀😇')
  assert.equal(actionColor([255, 30, 600, 255]), 'rgba(255,30,255,1)')
  assert.equal(actionColor([NaN, 0, 400]), undefined)
})

test('an empty per-tab popup overrides the global popup and keeps the rest of the defaults', () => {
  const item = { id: 'city', popup: 'global.html', text: '3', tabs: { 7: { popup: '', text: '2' } } }
  assert.equal(tabAction(item, 7).popup, '')
  assert.equal(tabAction(item, 7).text, '2')
  assert.equal(tabAction(item, 8).popup, 'global.html')
  assert.equal(tabAction(item, 8).text, '3')
})

test('the extension window follows the reference corner and stays visible on negative-coordinate displays', () => {
  const size = { width: 720, height: 540 }
  const screen = { x: 0, y: 25, width: 1728, height: 1055 }
  const parent = { x: 43, y: 25, width: 1280, height: 1084 }
  assert.deepEqual(extensionPosition(parent, screen, size), { x: 83, y: 35 })
  assert.deepEqual(extensionPosition({ ...parent, x: 224 }, screen, size), { x: 264, y: 35 })
  assert.deepEqual(extensionPosition(parent, screen, size, { x: 1190, y: 12, width: 32, height: 28 }), {
    x: 545,
    y: 70,
  })
  assert.deepEqual(
    extensionPosition(parent, { ...screen, x: -1728 }, size, undefined, { x: -500, y: 728 }),
    { x: -720, y: 540 },
  )
})

import { extensionKeys, extensionStroke } from '../../src/shared/extensionActions'

test('suggested extension accelerators respect browser, custom and previously bound shortcuts', () => {
  assert.equal(extensionStroke('MacCtrl+Command+S', true), 'Mod+Ctrl+S')
  assert.equal(extensionStroke('Command+Option+K', true), 'Mod+Alt+K')
  assert.equal(extensionStroke('Ctrl+Shift+8', false), 'Mod+Shift+8')
  assert.equal(extensionStroke('Ctrl+Q', true), undefined)
  assert.equal(extensionStroke('F1', true), undefined)
  assert.equal(extensionStroke('Alt+Shift+Fake', true), undefined)
  const rows = ['Mod+L', 'Mod+Shift+8', 'Mod+Shift+8', 'Mod+8', 'Mod+Shift+9'].map((shortcut, i) => ({
    name: 'Example',
    path: '',
    version: '1',
    id: String(i),
    shortcut,
  }))
  assert.deepEqual([...extensionKeys(rows, { settings: 'Mod+Shift+9' }, true)], [['1', 'Mod+Shift+8']])
})
