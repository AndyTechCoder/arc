import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bindingFor,
  menuShortcut,
  shortcutConflicts,
  modifiers,
  modifierParts,
  defaultPriorityFor,
  commandForBinding,
  actionFor,
  keyFor,
  keyStroke,
  shortcutText,
  shortcutActions,
  switcherModifier,
} from '../../src/shared/commands'
import { matchingShortcut, normalizeStroke, validShortcut } from '../../src/shared/commands'

test('Control–grave is the Mac backward switcher fallback and respects explicit bindings', () => {
  const stroke = keyStroke(
    { key: 'Dead', code: 'Backquote', alt: false, meta: false, control: true, shift: false },
    true,
  )
  assert.equal(stroke, 'Ctrl+`')
  assert.equal(keyFor('reverseSwitcher', {}, true), 'Ctrl+Shift+Tab')
  assert.equal(bindingFor(stroke, {}, true), 'reverseSwitcher')
  assert.equal(actionFor(stroke, { reverseSwitcher: '' }, true), undefined)
  assert.equal(actionFor(stroke, { reverseSwitcher: 'Ctrl+P' }, true), undefined)
  assert.equal(actionFor(stroke, { reload: stroke }, true), 'reload')
  assert.equal(actionFor('Mod+`', {}, true), undefined)
  assert.equal(actionFor('Mod+`', {}, false), undefined)
})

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
  for (const key of ['ы', 'ד', 'س']) {
    const stroke = keyStroke(
      { key, code: 'KeyS', alt: false, meta: true, shift: false, control: false },
      true,
    )
    assert.equal(stroke, 'Mod+S')
    assert.equal(bindingFor(stroke, {}, true), 'sidebar')
  }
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
  assert.equal(validShortcut('Escape'), false)
  assert.equal(validShortcut('Shift+Escape'), true)
  assert.equal(keyFor('taskManager', {}, true), '')
  assert.equal(actionFor('Shift+Escape', { taskManager: 'Shift+Escape' }, true), 'taskManager')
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

test('every displayed binding dispatches the same action without duplicate Control keys', () => {
  for (const mac of [true, false]) {
    const occupied = new Set<string>()
    for (const command of shortcutActions) {
      const key = keyFor(command.id, {}, mac)
      if (!key) continue
      const normalized = normalizeStroke(key, mac)
      assert.equal(occupied.has(normalized), false, command.title + ' duplicates ' + normalized)
      occupied.add(normalized)
      assert.ok(!shortcutText(key, mac).includes('Ctrl+Ctrl'))
      assert.equal(bindingFor(normalized, {}, mac), command.id)
      assert.equal(actionFor(normalized, {}, mac), commandForBinding(command.id))
      assert.notEqual(bindingFor(normalized, { [command.id]: '' }, mac), command.id)
    }
  }
})
test('keypad assignments stay in the browser and do not replace the number row', () => {
  const input = { key: '5', code: 'Numpad5', meta: true, control: false, shift: false, alt: false }
  const keys = { sidebar: 'Mod+Numpad5', zoomIn: 'Mod+NumpadAdd' }
  assert.equal(keyStroke(input, true, 'record'), 'Mod+Numpad5')
  assert.equal(shortcutText(keys.sidebar, true), '⌘Num 5')
  assert.equal(actionFor(keyStroke(input, true, {}), {}, true), 'index:5')
  assert.equal(actionFor(keyStroke(input, true, keys), keys, true), 'sidebar')
  assert.equal(actionFor(keyStroke({ ...input, code: 'Digit5' }, true, keys), keys, true), 'index:5')
  assert.equal(keyStroke({ ...input, key: 'Clear' }, true, keys), 'Mod+Clear')
  assert.equal(keyStroke({ ...input, code: 'NumpadAdd', key: '+' }, true, keys), keys.zoomIn)
  assert.equal(keyStroke({ ...input, code: 'Equal', key: '=' }, true, keys), 'Mod+=')
  assert.equal(menuShortcut('sidebar', keys, true), undefined)
  for (const name of ['0', '9', 'Add', 'Subtract', 'Multiply', 'Divide', 'Decimal', 'Equal', 'Enter']) {
    const stroke = 'Mod+Numpad' + name
    assert.ok(validShortcut(stroke))
    assert.ok(!validShortcut('Numpad' + name))
  }
  for (const invalid of ['Mod+NumpadF', 'Mod+Numpad10', 'Mod+Bogus+5', 'Mod++F1', 'Mod+Mod+5'])
    assert.ok(!validShortcut(invalid))
})

test('numbered shortcuts participate in conflicts, clearing and reassignment', () => {
  assert.equal(actionFor('Mod+9', {}, true), 'index:9')
  assert.equal(actionFor('Ctrl+2', {}, true), 'space:2')
  assert.equal(actionFor('Alt+2', {}, false), 'space:2')
  assert.equal(actionFor('Ctrl+Shift+3', {}, true), 'pane:3')
  assert.equal(actionFor('Mod+3', { 'index:3': 'Mod+Alt+B' }, true), undefined)
  assert.equal(actionFor('Mod+Alt+B', { 'index:3': 'Mod+Alt+B' }, true), 'index:3')
  assert.equal(matchingShortcut('blank', 'Ctrl+Shift+1', {}, true)?.id, 'pane:1')
  assert.equal(matchingShortcut('blank', 'Alt+1', {}, false)?.id, 'space:1')
})

test('search finds one matching chord with symbols, names, and either order of modifiers', async () => {
  const { matches } = await import('../../src/ui/settings/shortcutCatalog')
  const find = (value: string, mac = true) =>
    shortcutActions.filter((c) => matches(c, keyFor(c.id, {}, mac), value, mac)).map((c) => c.id)
  assert.deepEqual(find('command e'), ['openExtensions'])
  assert.deepEqual(find('⌘e'), ['openExtensions'])
  assert.deepEqual(find('command Shift 2'), ['capture'])
  assert.deepEqual(find('Shift+CMD+2'), ['capture'])
  assert.deepEqual(find('⌃⇧2'), ['pane:2'])
  assert.deepEqual(find('Control E', false), ['openExtensions'])
  assert.deepEqual(find('control shift 2', false), ['pane:2'])
})

test('records modifiers in Mac keycap order while preserving the primary key elsewhere', () => {
  const input = { meta: true, shift: true, control: true, alt: true }
  assert.deepEqual(modifierParts(modifiers(input, true), true), ['⌃', '⌥', '⇧', '⌘'])
  assert.deepEqual(modifierParts(modifiers(input, false), false), ['Ctrl', 'Alt', 'Shift'])
  assert.equal(defaultPriorityFor('space:2', true), 'web')
  assert.equal(defaultPriorityFor('captureFull', true), 'web')
  assert.equal(defaultPriorityFor('escape', true), 'both')
  assert.equal(defaultPriorityFor('escape', false), 'both')
  assert.equal(defaultPriorityFor('split', true), 'both')
  assert.equal(defaultPriorityFor('sidebar', true), 'both')
  assert.equal(defaultPriorityFor('settings', true), 'web')
  assert.equal(defaultPriorityFor('close', true), 'browser')
})

test('duplicate keys retain the other bindings without registering duplicate menu accelerators', () => {
  const keys = { captureFull: 'Ctrl+2', split: 'Ctrl+2' }
  const conflicts = shortcutConflicts(keys, true)
  assert.equal(conflicts.size, 3)
  assert.deepEqual(conflicts.get('split'), ['captureFull', 'space:2'])
  assert.deepEqual(conflicts.get('space:2'), ['split', 'captureFull'])
  assert.equal(bindingFor('Ctrl+2', keys, true), 'captureFull')
  assert.equal(menuShortcut('captureFull', keys, true), 'Ctrl+2')
  assert.equal(menuShortcut('split', keys, true), undefined)
  assert.equal(menuShortcut('space:2', keys, true), undefined)
  assert.equal(bindingFor('Ctrl+2', { split: 'Ctrl+2' }, true), 'split')
  assert.equal(bindingFor('Ctrl+2', {}, true), 'space:2')
  assert.equal(bindingFor('Mod+Shift+M', { split: 'Shift+Ctrl+M' }, false), 'split')
  assert.equal(bindingFor('Mod+Shift+M', { split: 'Shift+Ctrl+M' }, true), undefined)
})
test('Go to Space shortcuts sort by name and remain searchable by position', async () => {
  const { shortcutCatalog, matches, conflictMessage } =
    await import('../../src/ui/settings/shortcutCatalog')
  const entries = shortcutCatalog([{ name: 'Personal' }, { name: 'Bookmarks' }])
  const shown = entries.filter((c) => !c.more)
  assert.deepEqual(
    shown.slice(0, 5).map((c) => c.title),
    ['Add Split View', 'Archive Tab', 'Blank Window', 'Go to “Bookmarks”', 'Capture Full Page'],
  )
  assert.equal(matches(shown[3], 'Ctrl+2', 'Go to Space 2', true), true)
  assert.equal(
    conflictMessage('⌃2', ['Capture Full Page', 'Bookmarks']),
    '⌃2 is already in use by “Capture Full Page” and “Bookmarks”',
  )
  assert.equal(conflictMessage('⌃2', []), undefined)
})

test('alternate bindings have their own defaults and independent conflicts', () => {
  assert.equal(bindingFor('Mod+Left', {}, true), 'alternate:back')
  assert.equal(actionFor('Mod+Left', { back: '' }, true), 'back')
  assert.equal(actionFor('Mod+Left', { 'alternate:back': '' }, true), undefined)
  assert.equal(actionFor('Mod+[', { 'alternate:back': '' }, true), 'back')
  assert.equal(matchingShortcut('location', 'Mod+Right', {}, true)?.id, 'alternate:forward')
  assert.equal(actionFor('Mod+Alt+L', { 'alternate:location': 'Mod+Alt+L' }, true), 'location')
  assert.equal(actionFor('Mod+Ctrl+Left', {}, true), 'cycleBackward')
  assert.equal(actionFor('Mod+Ctrl+Right', {}, true), 'cycleForward')
  assert.equal(actionFor('Mod+H', {}, true), 'hideArc')
  assert.equal(actionFor('Mod+H', {}, false), 'history')
})

test('Recent Tabs uses the primary modifier and treats bare function keys as single presses', () => {
  for (const [binding, mac, release] of [
    ['Ctrl+Shift+Tab', true, 'Control'],
    ['Mod+D', true, 'Meta'],
    ['Mod+D', false, 'Control'],
    ['Mod+Ctrl+Alt+Shift+C', true, 'Control'],
    ['Alt+Shift+F12', true, 'Alt'],
    ['Shift+F7', false, 'Shift'],
    ['F7', false, undefined],
    ['F24', true, undefined],
  ] as const) {
    assert.ok(validShortcut(binding))
    assert.equal(switcherModifier(binding, mac), release)
  }
})
test('letter shortcuts use the active Latin layout before the physical US position', () => {
  const cmd = (key: string, code: string, shift = false) =>
    keyStroke({ key, code, shift, alt: false, meta: true, control: false }, true)
  assert.equal(cmd('z', 'KeyW'), 'Mod+Z')
  assert.equal(cmd('Z', 'KeyW', true), 'Mod+Shift+Z')
  assert.equal(cmd('w', 'KeyZ'), 'Mod+W')
  assert.equal(cmd('a', 'KeyQ'), 'Mod+A')
  assert.equal(cmd('z', 'KeyY'), 'Mod+Z')
  assert.equal(cmd('s', 'Semicolon'), 'Mod+S')
  assert.equal(cmd(',', 'KeyW'), 'Mod+,')
  assert.equal(cmd('!', 'Digit1', true), 'Mod+Shift+1')
  assert.equal(cmd('ц', 'KeyW'), 'Mod+W')
  assert.equal(cmd('Dead', 'Quote'), "Mod+'")
  assert.equal(
    keyStroke({ key: 'z', code: 'KeyW', shift: false, alt: false, meta: false, control: true }, false),
    'Mod+Z',
  )
})

test('New Folder is unassigned on Mac until set, and can be replaced, cleared or claimed by another command', () => {
  const stroke = 'Mod+Alt+Shift+N'
  assert.equal(keyFor('newFolder', {}, true), '')
  assert.equal(bindingFor(stroke, {}, true), undefined)
  assert.equal(menuShortcut('newFolder', {}, true), undefined)
  assert.equal(bindingFor(stroke, {}, false), 'newFolder')
  assert.equal(bindingFor(stroke, { newFolder: stroke }, true), 'newFolder')
  assert.equal(menuShortcut('newFolder', { newFolder: stroke }, true), 'CommandOrControl+Alt+Shift+N')
  assert.equal(bindingFor(stroke, { newFolder: '' }, true), undefined)
  assert.equal(bindingFor(stroke, { newSpace: stroke }, true), 'newSpace')
  assert.equal(bindingFor('Mod+Shift+N', {}, true), 'incognito')
})

test('Exit starts on plain Escape and its hints follow the winning shortcut', async () => {
  const { exitShortcut } = await import('../../src/shared/commands')
  const { matches } = await import('../../src/ui/settings/shortcutCatalog')
  const exit = shortcutActions.find((a) => a.id === 'escape')!
  assert.equal(shortcutText('Escape', true), '⎋')
  assert.equal(shortcutText('Mod+Escape', true), '⌘⎋')
  for (const mac of [true, false]) {
    assert.equal(keyFor('escape', {}, mac), 'Escape')
    assert.equal(actionFor('Escape', {}, mac), 'escape')
    assert.equal(actionFor('Mod+Escape', {}, mac), undefined)
    for (const query of ['esc', '⎋', 'Escape']) assert.equal(matches(exit, 'Escape', query, mac), true)
    assert.equal(matches(exit, 'Mod+Alt+Shift+U', 'esc', mac), false)
    const custom = { escape: 'Mod+Alt+Shift+U' }
    assert.equal(actionFor('Escape', custom, mac), undefined)
    assert.equal(exitShortcut(custom, mac), custom.escape)
    assert.equal(actionFor(custom.escape, custom, mac), 'escape')
    assert.equal(exitShortcut({ escape: '' }, mac), undefined)
    assert.equal(exitShortcut({ history: custom.escape, ...custom }, mac), undefined)
  }
})

test('Shortcuts shows an exact Escape key above ordered title matches, and understands the other menu names', async () => {
  const { findShortcuts, shortcutCatalog } = await import('../../src/ui/settings/shortcutCatalog')
  const rows = shortcutCatalog([{ name: 'Research' }])
  const filter = (query: string) => findShortcuts(rows, {}, query, true).filter((item) => !item.more)
  const expected = [
    'Exit',
    'Archive Tab',
    'Enter/Exit Full Screen',
    'Manage Spaces…',
    'Network Inspector',
    'New Space…',
    'Next Space',
    'Previous Space',
  ]
  assert.deepEqual(
    filter('Esc')
      .slice(0, 8)
      .map((c) => c.title),
    expected,
  )
  assert.deepEqual(
    filter('command e').map((c) => c.id),
    ['openExtensions'],
  )
  assert.deepEqual(
    filter('⌘e').map((c) => c.id),
    ['openExtensions'],
  )
  assert.equal(filter('nwki')[0].title, 'Network Inspector')
  assert.equal(filter('toggle network panel')[0].title, 'Network Inspector')
  assert.equal(filter('Open in Another Space')[0].title, 'Show Little Arc “Open In” Menu')
  assert.equal(filter('Open In')[0].id, 'moveTo')
  assert.ok(filter('rsc').some((item) => item.title.includes('Research')))
  assert.ok(!findShortcuts(rows, {}, 'hide', false).some((item) => item.id === 'hideArc'))
})

test('the Mac shortcut catalog uses the measured Arc priorities before any override', () => {
  for (const id of [
    'sidebar',
    'toolbar',
    'split',
    'removePane',
    'devtools',
    'inspect',
    'pin',
    'print',
    'source',
    'joinMeeting',
    'devMode',
    'reveal',
  ])
    assert.equal(defaultPriorityFor(id, true), 'both', id)
  for (const id of [
    'nextSpace',
    'previousSpace',
    'settings',
    'blank',
    'console',
    'library',
    'clearToday',
    'history',
    'fullscreen',
    'alternate:back',
    'alternate:forward',
  ])
    assert.equal(defaultPriorityFor(id, true), 'web', id)
  for (let n = 1; n <= 9; n++) {
    assert.equal(defaultPriorityFor('index:' + n, true), 'web')
    assert.equal(defaultPriorityFor('space:' + n, true), 'web')
  }
  for (const id of ['quote', 'newTab', 'close', 'back', 'forward']) {
    assert.equal(defaultPriorityFor(id, true), 'browser', id)
  }
  assert.equal(defaultPriorityFor('fullscreen', false), 'browser')
})
