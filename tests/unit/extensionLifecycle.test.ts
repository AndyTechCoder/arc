import test from 'node:test'
import assert from 'node:assert/strict'
import { loadEvents } from '../../src/shared/extensionLifecycle'

const now = { version: '2.0', chromium: '150.0.1' }
const old = { ...now, version: '1.0' }

test('loading an existing Profile and enabling a known version never repeat installation', () => {
  assert.deepEqual(loadEvents('startup', now), { startup: true })
  assert.deepEqual(loadEvents('startup', now, now), { startup: true })
  assert.deepEqual(loadEvents('enable', now, now), { startup: false })
  assert.deepEqual(loadEvents('install', now), { startup: false, installed: { reason: 'install' } })
})

test('runtime update reasons distinguish developer reloads, changed packages and browser upgrades', () => {
  const upgrade = { reason: 'update', previousVersion: '1.0' }
  assert.deepEqual(loadEvents('reload', now, now), {
    startup: false,
    installed: { reason: 'update', previousVersion: '2.0' },
  })
  for (const action of ['update', 'enable', 'reload'] as const)
    assert.deepEqual(loadEvents(action, now, old), { startup: false, installed: upgrade })
  assert.deepEqual(loadEvents('startup', now, old), { startup: true, installed: upgrade })
  assert.deepEqual(loadEvents('startup', now, { ...now, chromium: '149.0.0' }), {
    startup: true,
    installed: { reason: 'chrome_update' },
  })
  assert.deepEqual(loadEvents('startup', now, { ...old, chromium: '149.0.0' }), {
    startup: true,
    installed: upgrade,
  })
})
