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
  assert.deepEqual(extensionPosition(parent, screen, size, { x: 1190, y: 12 }), {
    x: 1008,
    y: 25,
  })
  assert.deepEqual(extensionPosition(parent, { ...screen, x: -1728 }, size, { x: -500, y: 728 }), {
    x: -720,
    y: 540,
  })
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

test('user assigned actions win over alphabetically earlier suggestions but never displace browser or editing shortcuts', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
    id,
    name: id,
    path: '',
    version: '1',
    shortcut: 'Mod+Shift+8',
  }))
  const choices = { b: 'Mod+Shift+8', c: 'Mod+L', d: 'Mod+V', e: 'Mod+Shift+9' }
  assert.deepEqual(
    [...extensionKeys(items, {}, true, choices)],
    [
      ['b', 'Mod+Shift+8'],
      ['e', 'Mod+Shift+9'],
    ],
  )
  assert.deepEqual(
    [...extensionKeys(items, { settings: 'Mod+Shift+9' }, false, { ...choices, b: '' })],
    [['a', 'Mod+Shift+8']],
  )
  assert.deepEqual([...extensionKeys([{ ...items[0], disabled: true }], {}, true)], [])
})

import { extensionAccess } from '../../src/shared/extensionActions'
import { asAddress, internalURL } from '../../src/shared/urls'
import { extensionView, extensionsURL } from '../../src/shared/webUI'

test('extension commands arbitrate per Profile across actions and named commands', () => {
  const item = {
    name: 'Pocket',
    id: 'pocket',
    version: '1',
    path: '',
    shortcut: 'Mod+Shift+9',
    commands: [{ name: 'save', description: 'Save page', shortcut: 'Mod+Shift+9' }],
  }
  assert.deepEqual([...extensionKeys([item], {}, true)], [['pocket', 'Mod+Shift+9']])
  assert.deepEqual(
    [...extensionKeys([item], {}, true, { 'pocket:save': 'Mod+Shift+9' })],
    [['pocket:save', 'Mod+Shift+9']],
  )
  assert.deepEqual([...extensionKeys([item], {}, true, { pocket: '', 'pocket:save': '' })], [])
  assert.deepEqual([...extensionKeys([{ ...item, disabled: true }], {}, true)], [])
})

test('extension access descriptions match origin boundaries, schemes and protected pages', () => {
  const item = {
    name: 'Reader',
    id: 'reader',
    version: '1',
    path: '',
    hosts: ['https://*.example.org/*'],
  }
  for (const url of ['https://example.org', 'https://shop.example.org/posts'])
    assert.equal(extensionAccess(item, url), 'site')
  for (const url of [
    'https://example.org.test',
    'http://example.org',
    'https://badexample.org',
    'arc://history',
  ])
    assert.equal(extensionAccess(item, url), 'none')
  assert.equal(extensionAccess({ ...item, permissions: ['activeTab'] }, 'http://example.org'), 'click')
  assert.equal(extensionAccess({ ...item, hosts: ['<all_urls>'] }, 'https://example.org'), 'all')
  assert.equal(
    extensionAccess({ ...item, hosts: ['<all_urls>'] }, 'https://chromewebstore.google.com/detail'),
    'none',
  )
})

test('the extension manager resolves explicit list, keyboard, site and extension ID routes', () => {
  const id = 'abcdefghijklmnop'.repeat(2)
  const detail = 'arc://extensions/?id=' + id
  assert.equal(asAddress('chrome://extensions/?id=' + id + '#permissions'), detail + '#permissions')
  assert.equal(asAddress('chrome://extensions/?id=' + id + '#options'), detail + '#options')
  assert.equal(extensionsURL(id), detail)
  assert.equal(extensionView(detail), id)
  assert.equal(asAddress('chrome://extensions/shortcuts/'), extensionsURL('shortcuts'))
  assert.equal(asAddress('chrome://extensions/configureCommands'), extensionsURL('shortcuts'))
  for (const [view, route] of [
    ['sitePermissions', 'sitePermissions'],
    ['allSites', 'sitePermissions/allSites'],
  ]) {
    const target = 'arc://extensions/' + route
    assert.equal(asAddress('chrome://extensions/' + route.toLowerCase() + '/'), target)
    assert.equal(extensionView(target), view)
    assert.equal(extensionsURL(view), target)
  }
  for (const url of [
    'arc://extensions@site.example/',
    'arc://extensions/?id=1234',
    detail + '#profile',
    detail + '&other=1',
    'arc://extensions/sitePermissions/?id=' + id,
    'arc://extensions/sitePermissions/allSites#permissions',
    'arc://extensions/sitePermissions/other',
    'arc://extensions/allSites',
    'arc://extensions/something',
  ]) {
    assert.equal(internalURL(url), false)
    assert.equal(asAddress(url), null)
  }
})
