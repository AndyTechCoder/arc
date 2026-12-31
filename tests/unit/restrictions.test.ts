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
test('desktop location keeps precise blocks without importing approximate grants', () => {
  const both = { approximate: 2, precise: 2 }
  const { changes, skippedRestrictions, preciseLocationBlocked } = read(
    { geolocation_with_options: both },
    {
      geolocation_with_options: {
        'https://full.example:443,*': { setting: both },
        'https://partial.example:443,*': { setting: { approximate: 1, precise: 2 } },
        'https://ask.example,*': { setting: { approximate: 3, precise: 2 } },
        'https://default.example,*': { setting: { approximate: 1, precise: 3 } },
        'https://allowed.example,*': { setting: { approximate: 1, precise: 1 } },
        'https://empty.example,*': { setting: {} },
      },
    },
  )
  assert.deepEqual(changes.blockedPermissions, ['geolocation'])
  assert.deepEqual(changes.sites, {
    'https://full.example': { permissions: { geolocation: 'deny' } },
    'https://partial.example': { permissions: { geolocation: 'deny' } },
  })
  assert.deepEqual(changes.blockedSitePatterns, { 'https://ask.example:*': ['geolocation'] })
  assert.equal(skippedRestrictions, 0)
  assert.equal(preciseLocationBlocked, true)
})

test('precise location exceptions retain scope and expiry and never become Profile defaults', () => {
  const now = Date.now()
  const until = now + 120_000
  const stamp = (date: number) => String((BigInt(date) + 11_644_473_600_000n) * 1000n)
  const rule = { setting: { approximate: 1, precise: 2 } }
  const limited = read(
    {},
    {
      geolocation_with_options: {
        'https://[*.]trail.example:8443,*': { ...rule, expiration: stamp(until) },
        'https://city.example:443,*': { ...rule, expiration: stamp(now - 1) },
      },
    },
  )
  assert.equal(limited.preciseLocationBlocked, true)
  assert.deepEqual(limited.changes.timedSiteBlocks, {
    'https://[*.]trail.example:8443': { geolocation: until },
  })
  assert.equal(limited.changes.sites, undefined)
  const invalid = read(
    { geolocation_with_options: rule.setting },
    {
      geolocation_with_options: {
        'https://[*.]news.example,https://frame.example': rule,
        'https://closed.example,*': { ...rule, model: 1 },
        'https://missing.example,*': { setting: { precise: 2 } },
        'https://wrong.example,*': { setting: { approximate: '1', precise: 2 } },
        'https://reverse.example,*': { setting: { approximate: 2, precise: 1 } },
        'https://expired.example,*': { ...rule, expiration: stamp(now - 1) },
      },
    },
  )
  assert.equal(invalid.preciseLocationBlocked, false)
  assert.equal(invalid.skippedRestrictions, 6)
  assert.equal(invalid.changes.sites, undefined)
  assert.equal(invalid.changes.blockedPermissions, undefined)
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

test('only permanent exact content exceptions are offered for review, never applied on scan', () => {
  const grant = { setting: 1 }
  const exact = 'https://work.example:443,*'
  const { changes, count, contentRules } = read(
    { javascript: 2, popups: 1 },
    {
      images: { [exact]: grant },
      javascript: { [exact]: { ...grant, last_modified: '13443173344240316' } },
      sound: { 'http://[::1]:8000,*': { ...grant, model: 0, expiration: '0' } },
      popups: { 'https://work.example:8443,*': grant },
      background_sync: { 'http://read.example:80,*': grant },
      automatic_downloads: { [exact]: grant },
      geolocation: { [exact]: grant },
      media_stream_camera: { [exact]: grant },
      media_stream_mic: { [exact]: grant },
      notifications: { [exact]: grant },
      clipboard: { [exact]: grant },
      cookies: { [exact]: grant },
    },
  )
  assert.deepEqual(changes, { blockedPermissions: ['javascript'] })
  assert.equal(count, 1)
  assert.deepEqual(contentRules, [
    { key: 'javascript', origin: 'https://work.example' },
    { key: 'images', origin: 'https://work.example' },
    { key: 'sound', origin: 'http://[::1]:8000' },
    { key: 'popups', origin: 'https://work.example:8443' },
    { key: 'background-sync', origin: 'http://read.example' },
  ])
})

test('broad, embedded, ambiguous and expiring grants never become lasting site choices', () => {
  const grant = { setting: 1 }
  const until = String((Date.now() + 11_644_473_600_000 + 86_400_000) * 1000)
  const { changes, contentRules } = read(
    {},
    {
      popups: {
        '*': grant,
        '[*.]other.example,*': grant,
        'https://[*.]other.example:443,*': grant,
        'https://noport.example,*': grant,
        'https://any.example:*,*': grant,
        '*://all.example:443,*': grant,
        'https://child.example:443,https://top.example:443': grant,
        'https://child.example:443': grant,
        'https://name@hidden.example:443,*': grant,
        'https://mistake.example:443/path,*': grant,
        'https://trailing.example.:443,*': grant,
        'https://fullwidth。example:443,*': grant,
        'chrome-extension://not-a-site:443,*': grant,
        'https://bad.example:443,*': { setting: '1' },
        'https://until.example:443,*': { ...grant, expiration: until },
        'https://lifetime.example:443,*': { ...grant, lifetime: '1500' },
        'https://session.example:443,*': { ...grant, model: 1 },
        'https://extra.example:443,*': { ...grant, model: '0' },
        'https://duplicate.example:443,*': grant,
        'https://DUPLICATE.example:443,*': grant,
        'https://TEMPORARY.example:443,*': { setting: 2, expiration: until },
        'https://temporary.example:443,*': grant,
        'https://blocked.example:443,*': grant,
        'https://BLOCKED.example:443,*': { setting: 2 },
        'https://valid.example:443,*': grant,
      },
    },
  )
  assert.deepEqual(contentRules, [{ key: 'popups', origin: 'https://valid.example' }])
  assert.equal(changes.sites?.['https://blocked.example'].permissions?.popups, 'deny')
  assert.ok(changes.timedSiteBlocks?.['https://temporary.example']?.popups)
})

test('an oversized review cannot lose a later conflicting decision or prevent a site block', () => {
  const images: Record<string, { setting: number }> = {}
  for (let i = 0; i <= 10_000; i++) images['https://site-' + i + '.example:443,*'] = { setting: 1 }
  images['https://SITE-0.example:443,*'] = { setting: 2 }
  const { contentRules, changes, tooManyRules } = read({}, { images })
  assert.equal(tooManyRules, true)
  assert.deepEqual(contentRules, [])
  assert.equal(changes.sites?.['https://site-0.example'].permissions?.images, 'deny')
})
