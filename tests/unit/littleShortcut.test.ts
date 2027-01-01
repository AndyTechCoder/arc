import test from 'node:test'
import assert from 'node:assert/strict'
import { littleShortcut, shortcutText } from '../../src/shared/commands'
import { LittleShortcut } from '../../src/main/littleShortcut'

function desktop(mac = true) {
  const keys = new Map<string, () => void>()
  let count = 0
  const service = new LittleShortcut(
    {
      isRegistered: (key) => keys.has(key),
      register(key, fn) {
        if (key === 'Alt+F18') throw Error('unavailable')
        if (key === 'Alt+B') return false
        keys.set(key, fn)
        return true
      },
      unregister(key) {
        keys.delete(key)
      },
    },
    mac,
    () => count++,
  )
  return { keys, service, count: () => count }
}

test('Little Arc follows the actual menu binding and rejects unmodified, missing and losing shortcuts', () => {
  assert.equal(littleShortcut({}, true), 'Mod+Alt+N')
  assert.equal(shortcutText(littleShortcut({ little: 'Mod+Ctrl+Alt+Shift+N' }, true)!, true), '⌃⌥⇧⌘N')
  assert.equal(littleShortcut({ little: 'Mod+Ctrl+Alt+Shift+N' }, false), undefined)
  assert.equal(littleShortcut({ little: 'Ctrl+Alt+J' }, false), 'Ctrl+Alt+J')
  for (const little of ['', 'F12', 'Shift+F5', '7', 'Mod+Q', 'Mod+Bad']) {
    assert.equal(littleShortcut({ little }, true), undefined)
  }
  assert.equal(littleShortcut({ sidebar: 'Mod+Alt+N' }, true), undefined)
  assert.equal(littleShortcut({ little: 'Mod+L' }, true), 'Mod+L')
  assert.equal(littleShortcut({ history: 'Mod+L', little: 'Mod+L' }, true), undefined)
})

test('recording, editing, and disabling unregister the right key and queued events cannot reopen it', () => {
  const { service, keys, count } = desktop()
  assert.equal(service.set(true, {}), true)
  const old = keys.get('CommandOrControl+Alt+N')!
  old()
  assert.equal(count(), 1)
  assert.equal(service.set(true, {}), true)
  assert.equal(keys.get('CommandOrControl+Alt+N'), old)
  assert.equal(service.set(false, {}), true)
  assert.equal(keys.size, 0)
  old()
  assert.equal(count(), 1)
  assert.equal(service.set(true, {}), true)
  old()
  assert.equal(count(), 1)
  const custom = { little: 'Mod+Ctrl+Alt+Shift+N' }
  assert.equal(service.set(true, custom), true)
  assert.deepEqual([...keys.keys()], ['CommandOrControl+Ctrl+Alt+Shift+N'])
  old()
  keys.values().next().value!()
  assert.equal(count(), 2)
  assert.equal(service.set(true, { little: '' }), false)
  assert.equal(keys.size, 0)
})

test('a failed or occupied desktop shortcut neither retains the previous key nor releases another owner', () => {
  const { service, keys } = desktop(false)
  const other = () => {}
  keys.set('Alt+J', other)
  for (const little of ['Alt+J', 'Alt+B', 'Alt+F18']) {
    assert.equal(service.set(true, {}), true)
    assert.equal(service.set(true, { little }), false)
    assert.deepEqual([...keys], [['Alt+J', other]])
    assert.equal(service.set(false, {}), true)
    assert.equal(keys.get('Alt+J'), other)
  }
})

test('reserving a replacement leaves the old key live through cancellation, competition and rollback', () => {
  const { keys, service, count } = desktop()
  assert.equal(service.set(true, {}), true)
  const initial = 'CommandOrControl+Alt+N'
  const first = keys.get(initial)!
  const other = () => {}
  keys.set('Alt+J', other)
  for (const little of ['', 'F1', 'Mod+Q', 'Alt+J', 'Alt+B', 'Alt+F18']) {
    assert.equal(service.reserve(true, { little }), undefined)
    assert.equal(keys.get(initial), first)
    assert.equal(keys.get('Alt+J'), other)
  }
  const trial = { little: 'Mod+Alt+Shift+U' }
  const key = 'CommandOrControl+Alt+Shift+U'
  const abandon = service.reserve(true, trial)!
  const pending = keys.get(key)!
  pending()
  assert.equal(count(), 0)
  first()
  assert.equal(count(), 1)
  abandon(false)
  abandon(true)
  assert.equal(keys.has(key), false)
  assert.equal(keys.get(initial), first)
  const save = service.reserve(true, trial)!
  const active = keys.get(key)!
  save(true)
  save(false)
  assert.equal(keys.has(initial), false)
  assert.equal(keys.get(key), active)
  first()
  pending()
  assert.equal(count(), 1)
  active()
  assert.equal(count(), 2)
  service.reserve(false, {})!(false)
  assert.equal(keys.get(key), active)
  service.reserve(false, {})!(true)
  active()
  assert.equal(count(), 2)
  assert.deepEqual([...keys], [['Alt+J', other]])
})
