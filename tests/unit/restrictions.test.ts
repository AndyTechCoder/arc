import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { checkGrants } from '../../src/shared/permissions'

function read(defaults: object, exceptions: object) {
  return profilePreferences(
    {
      profile: { default_content_setting_values: defaults, content_settings: { exceptions } },
    },
    {},
  )
}
test('device guards, sensors, fonts, mouse lock and durable storage bring over blocks without grants', () => {
  const keys = new Map([
    ['usb_guard', 'usb'],
    ['hid_guard', 'hid'],
    ['serial_guard', 'serial'],
    ['bluetooth_guard', 'bluetooth'],
    ['sensors', 'sensors'],
    ['pointer_lock', 'pointerLock'],
    ['keyboard_lock', 'keyboardLock'],
    ['automatic_fullscreen', 'automatic-fullscreen'],
    ['local_fonts', 'local-fonts'],
    ['midi_sysex', 'midi'],
    ['window_placement', 'window-management'],
    ['idle_detection', 'idle-detection'],
    ['durable_storage', 'persistent-storage'],
  ])
  for (const [source, destination] of keys) {
    const { changes, skippedRestrictions } = read(
      { [source]: 2 },
      {
        [source]: {
          'https://work.example:443,*': { setting: 2, expiration: '0', model: 0 },
          'https://ask.example:443,*': { setting: 3 },
          'https://allow.example:443,*': { setting: 1 },
        },
        usb_chooser_data: {
          'https://other.example:443,*': { setting: { objects: [{ id: 'unused' }] } },
        },
      },
    )
    assert.deepEqual(changes.blockedPermissions, [destination])
    assert.deepEqual(changes.sites, {
      'https://work.example': { permissions: { [destination]: 'deny' } },
    })
    assert.equal(checkGrants(undefined, [destination], changes.blockedPermissions).denied, true)
    assert.equal(skippedRestrictions, 0)
    assert.deepEqual(read({ [source]: 1 }, {}).changes, {})
  }
})
test('modern network and apps rules stay independent, while a legacy block covers both', () => {
  const { changes } = read(
    { loopback_network: 2 },
    {
      local_network: { 'https://work.example:8443,*': { setting: 2 } },
      loopback_network: { 'http://[::1]:8000,*': { setting: 2 } },
      local_network_access: { 'https://older.example:443,*': { setting: 2 } },
    },
  )
  assert.deepEqual(changes.blockedPermissions, ['loopback-network'])
  assert.deepEqual(changes.sites, {
    'https://work.example:8443': { permissions: { 'local-network': 'deny' } },
    'http://[::1]:8000': { permissions: { 'loopback-network': 'deny' } },
    'https://older.example': { permissions: { 'local-network': 'deny', 'loopback-network': 'deny' } },
  })
})
test('combined location only imports a full block, preserving a warning for partial choices', () => {
  const both = { approximate: 2, precise: 2 }
  const { changes, skippedRestrictions } = read(
    { geolocation_with_options: both },
    {
      geolocation_with_options: {
        'https://full.example:443,*': { setting: both },
        'https://partial.example,*': { setting: { approximate: 1, precise: 2 } },
        'https://allowed.example,*': { setting: { approximate: 1, precise: 1 } },
        'https://empty.example,*': { setting: {} },
      },
    },
  )
  assert.deepEqual(changes.blockedPermissions, ['geolocation'])
  assert.deepEqual(changes.sites, { 'https://full.example': { permissions: { geolocation: 'deny' } } })
  assert.equal(skippedRestrictions, 1)
})
test('a session rule, time limit or scoped exception cannot become a permanent origin block', () => {
  const rows = {
    'https://ephemeral.example,*': { setting: 2, model: 1 },
    'https://once.example,*': { setting: 2, model: 2 },
    'https://past.example,*': { setting: 2, expiration: '12' },
    'https://limited.example,*': { setting: 2, lifetime: '12345' },
    'https://[*.]all.example,https://frame.example': { setting: 2 },
    'https://domain.example,https://frame.example': { setting: 2 },
    'https://part.example/path/..,*': { setting: 2 },
    'https://user@scope.example,*': { setting: 2 },
    'extension://scope,*': { setting: 2 },
  }
  const { changes, skippedRestrictions } = read(
    {},
    { sound: { ...rows, 'https://quiet.example:443,*': { setting: 2 } } },
  )
  assert.deepEqual(changes.sites, {
    'https://quiet.example': { permissions: { sound: 'deny' }, muted: true },
  })
  assert.equal(skippedRestrictions, Object.keys(rows).length)
})

test('Switch preserves Chromium patterns, implicit wildcard ports and limits on named schemes', () => {
  const { changes, count, skippedRestrictions } = read(
    {},
    {
      sound: {
        'https://quiet.example,*': { setting: 2 },
        'http://loud.example:80,*': { setting: 2 },
        'https://[*.]all.example,*': { setting: 2 },
        '[*.]both.example:8080,*': { setting: 2 },
        'http://[*.]once.example,*': { setting: 2, expiration: '77' },
        'https://[*.]grant.example,*': { setting: 1 },
      },
      notifications: {
        'https://[*.]all.example:*,*': { setting: 2 },
        'https://[*.]all.example:443,https://embed.example': { setting: 2 },
      },
      media_stream_camera: { '*://camera.example:443,*': { setting: 2 } },
      local_network_access: { 'network.example,*': { setting: 2 } },
      local_network: { 'network.example,*': { setting: 2 } },
    },
  )
  assert.equal(skippedRestrictions, 2)
  assert.equal(count, 6)
  assert.deepEqual(changes.sites, {
    'http://loud.example': { permissions: { sound: 'deny' }, muted: true },
  })
  assert.deepEqual(changes.blockedSitePatterns, {
    'https://quiet.example:*': ['sound'],
    'https://[*.]all.example:*': ['notifications', 'sound'],
    '*://[*.]both.example:8080': ['sound'],
    '*://camera.example:443': ['media:video'],
    '*://network.example:*': ['local-network', 'loopback-network'],
  })
})

test('Profile rendering restrictions block scripts and automatic images even in older preferences', () => {
  const read = (javascript: unknown, images: unknown, defaults: object = {}) =>
    profilePreferences(
      {
        webkit: {
          webprefs: {
            javascript_enabled: javascript,
            loads_images_automatically: images,
            javascript_can_access_clipboard: true,
            allow_running_insecure_content: true,
            web_security_enabled: false,
          },
        },
        profile: { default_content_setting_values: defaults },
      },
      {},
    )
  const scripts = read(false, true)
  assert.deepEqual(scripts.changes, { blockedPermissions: ['javascript'] })
  assert.equal(scripts.count, 1)
  assert.deepEqual(read(true, false).changes, { blockedPermissions: ['images'] })
  for (const settings of [
    read(false, false),
    read(false, false, { javascript: 2, images: 2 }),
    read(true, true, { javascript: 2, images: 2 }),
  ]) {
    assert.deepEqual(settings.changes, { blockedPermissions: ['javascript', 'images'] })
    assert.equal(settings.count, 2)
  }
  for (const value of [true, 'false', null, 0, 1, {}, [false]])
    assert.deepEqual(read(value, value).changes, {})
})

test('Switch reads the original microsecond deadline for a block, without extending it or activating a grant', () => {
  const ends = Date.now() + 3600_000
  const micros = (BigInt(ends) + 11_644_473_600_000n) * 1000n
  const expiration = String(micros)
  const { changes, count, skippedRestrictions } = read(
    {},
    {
      notifications: {
        'https://news.example:443,*': { setting: 2, expiration, lifetime: '604800000000', model: 0 },
        'https://unrelated.example:443,*': { setting: 1, expiration },
        'https://yesterday.example:443,*': {
          setting: 2,
          expiration: String(micros - 2n * 86_400_000_000n),
        },
        'https://session.example,*': { setting: 2, expiration, model: 1 },
        'https://embedded.example,https://top.example': { setting: 2, expiration },
        'https://bad.example,*': { setting: 2, expiration, lifetime: 'NaN' },
        'https://future.example,*': { setting: 2, expiration: '9223372036854775807' },
        'https://number.example,*': { setting: 2, expiration: Number(expiration) },
      },
      sound: { 'https://[*.]NEWS.example,*': { setting: 2, expiration: String(micros + 1n) } },
      local_network_access: { 'http://[*.]devices.example:8080,*': { setting: 2, expiration } },
      local_network: {
        'http://[*.]devices.example:8080,*': { setting: 2, expiration: String(micros - 1000n) },
      },
      loopback_network: { 'http://[*.]devices.example:8080,*': { setting: 2 } },
    },
  )
  assert.equal(count, 3)
  assert.equal(skippedRestrictions, 5)
  assert.equal(changes.sites, undefined)
  assert.deepEqual(changes.timedSiteBlocks, {
    'https://news.example': { notifications: ends },
    'https://[*.]news.example:*': { sound: ends + 1 },
    'http://[*.]devices.example:8080': { 'local-network': ends },
  })
  assert.deepEqual(changes.blockedSitePatterns, {
    'http://[*.]devices.example:8080': ['loopback-network'],
  })
})

test('permanent exact blocks supersede older timers for the same guard in either order', () => {
  const end = Date.now() + 60_000
  const expiration = String((BigInt(end) + 11_644_473_600_000n) * 1000n)
  const address = 'https://Studio.example:443,*'
  const origin = 'https://studio.example'
  const { count, changes } = read(
    {},
    {
      geolocation: { [address]: { setting: 2, expiration } },
      geolocation_with_options: { [address]: { setting: { precise: 2, approximate: 2 } } },
      local_network_access: { [address]: { setting: 2 } },
      local_network: { [address]: { setting: 2, expiration } },
    },
  )
  assert.equal(count, 1)
  assert.deepEqual(changes.sites, {
    [origin]: {
      permissions: { geolocation: 'deny', 'local-network': 'deny', 'loopback-network': 'deny' },
    },
  })
  assert.equal(changes.timedSiteBlocks, undefined)
  const mixed = read(
    {},
    {
      local_network_access: { [address]: { setting: 2, expiration } },
      local_network: { [address]: { setting: 2 } },
    },
  )
  assert.deepEqual(mixed.changes.timedSiteBlocks, { [origin]: { 'loopback-network': end } })
})

test('only imported origin blocks can keep a recent change time, with the newest matching key first', () => {
  const host = 'https://work.example:443,*'
  const stamp = (ms: number) => String((BigInt(ms) + 11644473600000n) * 1000n + 799n)
  const yesterday = Date.now() - 86400000
  const row = (ms: number) => ({ setting: 2, last_modified: stamp(ms) })
  const { changes } = read(
    {},
    {
      local_network_access: { [host]: row(yesterday) },
      local_network: { [host]: row(yesterday - 12000) },
      loopback_network: { [host]: row(yesterday + 17000) },
      images: { [host]: row(Date.now() + 86400000) },
      notifications: { [host]: { setting: 1, last_modified: stamp(yesterday) } },
      javascript: { [host]: { setting: 2, last_modified: 'unreadable' } },
      media_stream_camera: { [host]: row(0) },
      media_stream_mic: { [host]: { setting: 2, last_modified: 1234 } },
    },
  )
  const site = changes.sites!['https://work.example']
  assert.deepEqual(site.permissionChanges, {
    'local-network': yesterday,
    'loopback-network': yesterday + 17000,
  })
  assert.equal(site.permissions?.notifications, undefined)
  assert.equal(site.permissions?.javascript, 'deny')
  assert.equal(site.permissions?.images, 'deny')
})
