import test from 'node:test'
import assert from 'node:assert/strict'
import { actionFor, keyStroke, shortcutText } from '../../src/shared/commands'
import { matchingShortcut, normalizeStroke, validShortcut } from '../../src/shared/commands'

test('Mac shortcuts resolve layout-sensitive keys and custom overrides', () => {
  const key = keyStroke(
    { key: 'å', code: 'KeyN', alt: true, meta: true, shift: false, control: false },
    true,
  )
  assert.equal(actionFor(key, {}, true), 'little')
  assert.equal(shortcutText(key, true), '⌥⌘N')
  assert.equal(actionFor('Mod+Left', {}, true), 'back')
  assert.equal(actionFor('Mod+Right', {}, true), 'forward')
  assert.equal(actionFor('Alt+Left', {}, true), undefined)
  assert.equal(actionFor('Alt+Right', {}, true), undefined)
  assert.equal(actionFor('Alt+Right', {}, false), 'forward')
  assert.equal(actionFor('Alt+Left', {}, false), 'back')
  assert.equal(actionFor('Alt+Left', { nextTab: 'Alt+Left' }, true), 'nextTab')
  assert.equal(actionFor('Mod+S', {}, true), 'sidebar')
  assert.equal(actionFor('Mod+S', { sidebar: 'Mod+B' }, true), undefined)
  assert.equal(actionFor('Mod+B', { sidebar: 'Mod+B' }, true), 'sidebar')
  assert.equal(actionFor('Ctrl+Tab', {}, true), 'switcher')
  assert.equal(actionFor('Ctrl+Shift+1', {}, true), 'pane:1')
  assert.equal(actionFor('Mod+Shift+4', {}, false), 'pane:4')
  assert.equal(actionFor('Ctrl+Shift+5', {}, true), undefined)
  assert.equal(actionFor('Mod+Tab', {}, false), 'switcher')
  assert.equal(actionFor('Mod+J', {}, true), 'jumpSelection')
  assert.equal(actionFor('Mod+J', {}, false), 'downloads')
  assert.equal(actionFor('Mod+J', { jumpSelection: 'Ctrl+F8' }, true), undefined)
})
test('recorded shortcuts disallow unmodified text and identify collisions even across layouts', () => {
  assert.equal(validShortcut('A'), false)
  assert.equal(validShortcut('Shift+Z'), false)
  assert.equal(validShortcut('F7'), true)
  assert.equal(validShortcut('Mod+Shift+U'), true)
  assert.equal(validShortcut('Ctrl+Shift+='), true)
  assert.equal(normalizeStroke('Ctrl+Shift+=', false), 'Mod+Shift+=')
  assert.equal(matchingShortcut('sidebar', 'Ctrl+Shift+=', {}, true)?.id, 'split')
  assert.equal(
    matchingShortcut('sidebar', 'Mod+Shift+U', { archive: 'Mod+Shift+U' }, true)?.id,
    'archive',
  )
  assert.equal(matchingShortcut('sidebar', 'Mod+Y', { history: '' }, true), undefined)
})
