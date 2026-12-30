import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../../src/shared/workspace'
import {
  checkGrants,
  secureControlOrigin,
  permissionKeys,
  promptPermission,
  setGrant,
  profileDefault,
  popupRule,
} from '../../src/shared/permissions'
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
  for (const key of ['javascript', 'images', 'background-sync', 'sound']) {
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
    'idle-detection',
    'window-management',
    'midi',
    'persistent-storage',
  ]) {
    const prompt = checkGrants(undefined, [key])
    assert.equal(prompt.allowed, false)
    assert.deepEqual(prompt.unanswered, [key])
  }
})

test('automatic pop-ups are opt-in and site rules override both profile choices', () => {
  const profile = createWorkspace().profiles[0]
  const origin = 'https://store.example'
  assert.equal(checkGrants(undefined, ['popups']).denied, true)
  assert.equal(profileDefault(profile, 'popups'), 'deny')
  assert.equal(popupRule(profile, origin), undefined)
  profile.allowPopups = true
  assert.equal(profileDefault(profile, 'popups'), 'allow')
  assert.equal(popupRule(profile, origin), 'allow')
  assert.equal(popupRule(profile, undefined), undefined)
  profile.sites[origin] = { permissions: { popups: 'deny' } }
  assert.equal(popupRule(profile, origin), 'deny')
  assert.equal(popupRule(profile, 'https://other.example'), 'allow')
  profile.blockedPermissions = ['popups']
  assert.equal(profileDefault(profile, 'popups'), 'deny')
  assert.equal(popupRule(profile, 'https://other.example'), 'deny')
  profile.sites[origin] = { permissions: { popups: 'allow' } }
  assert.equal(popupRule(profile, origin), 'allow')
})

test('combined site requests respect separate local device blocks, including the outstanding half of a prompt', () => {
  const keys = permissionKeys('local-network-access')
  assert.equal(promptPermission(keys), 'local-network-access')
  const allowDevices = { 'local-network': 'allow' } as const
  assert.equal(checkGrants(allowDevices, keys).allowed, false)
  assert.equal(promptPermission(checkGrants(allowDevices, keys).unanswered), 'loopback-network')
  assert.equal(checkGrants(allowDevices, keys, ['loopback-network']).denied, true)
  assert.equal(checkGrants(allowDevices, ['local-network'], ['loopback-network']).allowed, true)
  assert.equal(promptPermission(permissionKeys('media')), 'media')
  assert.equal(promptPermission(permissionKeys('media', ['video'])), 'media:video')
})

test('automatic full screen is opt-in even when other features are enabled for a Profile', () => {
  const profile = createWorkspace().profiles[0]
  profile.allowPopups = true
  const origin = 'https://work.example'
  const name = 'automatic-fullscreen'
  assert.equal(profileDefault(profile, name, origin), 'deny')
  assert.equal(checkGrants({}, [name]).denied, true)
  assert.equal(checkGrants({ [name]: 'allow' }, [name]).allowed, true)
  assert.equal(profileDefault(profile, 'keyboardLock', origin), undefined)
  for (const url of [
    origin,
    'http://localhost:9000',
    'http://app.localhost',
    'http://127.0.0.1',
    'http://[::1]',
  ])
    assert.equal(secureControlOrigin(url), true, url)
  for (const url of [
    'http://127.0.0.1.example',
    'http://localhost.evil',
    'http://work.example',
    'http://192.168.0.12',
    'file:///hello',
    'https://user@example.com',
  ])
    assert.equal(secureControlOrigin(url), false, url)
})
