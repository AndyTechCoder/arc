import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { closeFocusedInspector, developerTools } from '../../src/main/devTools'

function opening() {
  const guest = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isDevToolsOpened: () => true,
    devToolsWebContents: undefined as WebContents | undefined,
    closes: 0,
    closeDevTools() {
      guest.closes++
    },
  })
  const toggle = () => developerTools(guest as unknown as WebContents, 'devtools', true)
  const ready = () => {
    guest.devToolsWebContents = {
      isDestroyed: () => false,
      executeJavaScript: async () => true,
    } as unknown as WebContents
    guest.emit('devtools-opened')
  }
  return { guest, toggle, ready }
}

test('a toggle during the first DevTools resize waits for the docked frontend', async () => {
  const { guest, toggle, ready } = opening()
  const result = toggle()
  assert.equal(guest.closes, 0)
  ready()
  await result
  assert.equal(guest.closes, 1)
  assert.deepEqual(guest.eventNames(), [])
})

test('closing while the frontend starts never toggles an inspector opened later', async () => {
  for (const event of ['devtools-closed', 'destroyed']) {
    const { guest, toggle, ready } = opening()
    const result = toggle()
    guest.emit(event)
    ready()
    await result
    assert.equal(guest.closes, 0)
    assert.deepEqual(guest.eventNames(), [])
  }
})

test('Close uses the focused native inspector even when no BrowserWindow is active', () => {
  const first = opening()
  const second = opening()
  first.ready()
  second.ready()
  let focused: WebContents | null = null
  let nativeFocus = false
  const list = {
    getAllWebContents: () =>
      [
        Object.assign(first.guest, { isDevToolsFocused: () => false }),
        Object.assign(second.guest, { isDevToolsFocused: () => nativeFocus }),
      ] as unknown as WebContents[],
    getFocusedWebContents: () => focused,
  }
  assert.equal(closeFocusedInspector(list), false)
  assert.equal(first.guest.closes, 0)
  assert.equal(second.guest.closes, 0)
  nativeFocus = true
  assert.equal(closeFocusedInspector(list), true)
  assert.equal(first.guest.closes, 0)
  assert.equal(second.guest.closes, 1)

  nativeFocus = false
  focused = first.guest.devToolsWebContents!
  assert.equal(closeFocusedInspector(list), true)
  assert.equal(first.guest.closes, 1)
  assert.equal(second.guest.closes, 1)
})
