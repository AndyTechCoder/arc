import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { developerMode } from '../../src/shared/developerMode'

test('Developer Mode defaults to local servers with separate choices for each hostname', () => {
  const profile = { sites: {} }
  for (const host of ['localhost', 'shop.localhost', 'localhost.', 'Shop.Localhost.', '127.0.0.1']) {
    assert.equal(developerMode(profile, { url: 'http://' + host + ':8080' }, true), true)
    assert.equal(developerMode(profile, { url: 'http://' + host + ':8080' }, false), false)
  }
  for (const url of [
    'http://[::1]:4000',
    'http://localhost.example',
    'https://notlocalhost/',
    'arc://settings',
  ]) {
    assert.equal(developerMode(profile, { url }, true), false)
  }
})

test('host overrides survive port and protocol changes while older per-origin choices keep precedence within a legacy Profile', () => {
  const profile = {
    sites: {
      'https://site.test': { developer: true },
      'http://site.test:4100': { developer: false },
      'https://localhost': { developer: false },
    },
  }
  assert.equal(developerMode(profile, { url: 'http://site.test:4100' }, true), false)
  assert.equal(developerMode(profile, { url: 'http://site.test:4000' }, true), true)
  assert.equal(developerMode(profile, { url: 'http://localhost:3000' }, true), false)
  const updated = { ...profile, developerHosts: { 'site.test': true, localhost: false } }
  for (const url of ['http://SITE.TEST:4100/file', 'https://site.test:8443/path'])
    assert.equal(developerMode(updated, { url }, false), true)
  for (const url of [
    'http://localhost:8080',
    'http://sub.site.test',
    'https://site.test.evil',
    'http://constructor/',
  ])
    assert.equal(developerMode(updated, { url }, true), false)
  assert.equal(developerMode({ sites: {} }, { url: 'https://site.test' }, true), false)
})
