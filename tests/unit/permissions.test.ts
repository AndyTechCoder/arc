import test from 'node:test'
import assert from 'node:assert/strict'
import { checkGrants, permissionKeys, setGrant } from '../../src/shared/permissions'
import type { Grant } from '../../src/shared/types'

test('a joint permission cannot override a separately blocked camera', () => {
  const settings: Record<string, Grant> = { media: 'allow', 'media:video': 'deny' }
  const audio = permissionKeys('media', ['audio'])
  const video = permissionKeys('media', ['video'])
  assert.equal(checkGrants(settings, audio).allowed, true)
  assert.equal(checkGrants(settings, video).denied, true)
  for (const devices of [undefined, [], ['audio', 'video'], ['video', 'audio'], ['unknown']]) {
    const result = checkGrants(settings, permissionKeys('media', devices))
    assert.equal(result.allowed, false)
    assert.equal(result.denied, true)
  }
  setGrant(settings, 'media:video')
  assert.deepEqual(settings, { 'media:audio': 'allow' })
  const joint = permissionKeys('media', ['video', 'audio'])
  assert.deepEqual(checkGrants(settings, joint).unanswered, ['media:video'])
  setGrant(settings, 'media:video', 'allow')
  assert.equal(checkGrants(settings, joint).allowed, true)
})

test('alternate permission names use the same saved choices', () => {
  const choices = { 'local-network': 'deny', geolocation: 'deny' } as const
  for (const key of ['local-network', 'local-network-access', 'geolocation', 'geolocation-approximate'])
    assert.equal(checkGrants(choices, permissionKeys(key)).denied, true)
})

test('profile defaults suppress prompts while keeping explicit site exceptions and legacy grants', () => {
  const blocked = ['notifications', 'media:audio']
  assert.deepEqual(checkGrants(undefined, ['notifications'], blocked), {
    denied: true,
    unanswered: [],
    allowed: false,
  })
  assert.equal(checkGrants({ notifications: 'allow' }, ['notifications'], blocked).allowed, true)
  assert.equal(checkGrants({ media: 'allow' }, ['media:audio'], blocked).allowed, true)
  assert.equal(checkGrants(undefined, ['media:video'], blocked).denied, false)
  assert.equal(checkGrants(undefined, ['media:audio', 'media:video'], blocked).denied, true)
})

test('default content rules never grant a device request and a site can override a Profile block', () => {
  for (const key of ['javascript', 'images', 'background-sync', 'popups', 'sound']) {
    assert.equal(checkGrants(undefined, [key]).allowed, true)
    assert.equal(checkGrants(undefined, [key], [key]).denied, true)
    assert.equal(checkGrants({ [key]: 'allow' }, [key], [key]).allowed, true)
    assert.equal(checkGrants({ [key]: 'deny' }, [key]).denied, true)
  }
  for (const key of [
    'sensors',
    'geolocation',
    'usb',
    'media:video',
    'screen-wake-lock',
    'persistent-storage',
  ]) {
    const prompt = checkGrants(undefined, [key])
    assert.equal(prompt.allowed, false)
    assert.deepEqual(prompt.unanswered, [key])
  }
})
