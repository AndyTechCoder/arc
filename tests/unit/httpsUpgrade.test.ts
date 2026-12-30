import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { secureDestination } from '../../src/main/httpsUpgrade'
import { watchSecureConnection, upgradeRequest, httpWarning } from '../../src/main/secureConnection'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { createWorkspace } from '../../src/shared/workspace'
import { separateWorkspace } from '../../src/shared/standalone'

test('HTTPS First preserves path, port and fragment, upgrades public addresses and skips local origins', () => {
  for (const host of [
    'example.com',
    'bücher.de',
    'news.example.co.uk.',
    '8.8.8.8',
    '[2606:4700:4700::1111]',
  ]) {
    const url = new URL('http://' + host + ':8844/a%20b/r?line=4#via')
    assert.equal(secureDestination('balanced', url.href, 'GET'), url.href.replace('http:', 'https:'))
  }
  assert.equal(
    secureDestination('strict', 'http://example.com:80/path', 'GET'),
    'https://example.com/path',
  )
  for (const addr of ['localhost', 'dev.localhost', 'app.localhost.', '[::1]', '127.0.0.1', '127.1']) {
    assert.equal(secureDestination('strict', 'http://' + addr + ':8000/a', 'GET'), undefined)
  }
  for (const addr of [
    'printer',
    'intranet.corp',
    'files.local',
    'coffee.lan:4500',
    'example.test',
    '10.5.0.1',
    '[fd00::a]',
  ]) {
    assert.equal(secureDestination('balanced', 'http://' + addr + '/a', 'GET'), undefined)
    assert.equal(secureDestination('strict', 'http://' + addr + '/a', 'GET'), 'https://' + addr + '/a')
  }
  for (const address of [
    'https://site.test/a',
    'http://user@site.test/a',
    'http://',
    'arc://history',
    'data:,x',
  ])
    assert.equal(secureDestination('strict', address, 'GET'), undefined)
  for (const method of ['POST', 'PUT', 'PATCH', 'HEAD', 'DELETE'])
    assert.equal(secureDestination('strict', 'http://example.com', method), undefined)
  assert.equal(secureDestination(undefined, 'http://example.com', 'GET'), undefined)
})

test('the switch keeps HTTPS choices per Profile and never imports a list of HTTP exceptions', () => {
  const read = (prefs: Record<string, unknown>) => profilePreferences(prefs, {}).changes
  assert.deepEqual(read({ https_only_mode_enabled: true, https_first_balanced_mode_enabled: true }), {
    httpsFirst: 'strict',
  })
  assert.deepEqual(read({ https_only_mode_enabled: false, https_first_balanced_mode_enabled: true }), {
    httpsFirst: 'balanced',
  })
  assert.deepEqual(
    read({
      https_only_mode_auto_enabled: true,
      https_only_mode_enabled: 'true',
      https_upgrades: { policy: { http_allowlist: ['example.com'] } },
    }),
    {},
  )
  const data = createWorkspace()
  Object.assign(data.profiles[0], read({ https_first_mode_incognito_enabled: true }))
  assert.equal(data.profiles[0].httpsFirst, undefined)
  assert.equal(separateWorkspace(data, 'incognito').profiles[0].httpsFirst, 'strict')
  assert.equal(separateWorkspace(data, 'blank').profiles[0].httpsFirst, undefined)
  data.profiles[0].httpsFirst = 'balanced'
  assert.equal(separateWorkspace(data, 'incognito').profiles[0].httpsFirst, 'balanced')
})

function fixture() {
  const requested: string[] = []
  const original = 'http://timetable.test/path?a=5'
  const upgraded = 'https://timetable.test/path?a=5'
  const events = new EventEmitter()
  const guest = Object.assign(events, {
    navigationHistory: { getActiveIndex: () => 1 },
    isDestroyed: () => false,
    getURL: () => upgraded,
    loadURL: async (url: string) => {
      requested.push(url)
    },
  }) as unknown as WebContents
  watchSecureConnection(guest)
  const start = (url: string) =>
    events.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url })
  const fail = (code = -107) => events.emit('did-fail-load', {}, code, '', upgraded, true)
  const attempt = () => {
    start(original + '#here')
    assert.equal(upgradeRequest(guest, 'strict', original, 'GET'), upgraded)
    assert.equal(upgradeRequest(guest, 'strict', upgraded, 'GET'), undefined)
  }
  return { guest, requested, original, upgraded, events, start, fail, attempt }
}

test('the error document can request its original HTTP address once, never an arbitrary destination', () => {
  const { attempt, guest, requested, upgraded, original, fail, start } = fixture()
  attempt()
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  fail()
  assert.equal(httpWarning(guest, upgraded, -107, false), 'timetable.test')
  assert.equal(httpWarning(guest, upgraded + 'more', -107, true), undefined)
  assert.equal(httpWarning(guest, upgraded, -100, true), undefined)
  assert.deepEqual(requested, [])
  assert.equal(httpWarning(guest, upgraded, -107, true), 'timetable.test')
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  assert.deepEqual(requested, [original + '#here'])
  start(original + '#here')
  assert.equal(upgradeRequest(guest, 'strict', original, 'GET'), undefined)
  assert.equal(upgradeRequest(guest, 'strict', original, 'GET'), upgraded)
})

test('no HTTP choice follows a certificate error, a new document or an unrelated HTTPS redirect', () => {
  const { attempt, guest, requested, events, fail, start, upgraded } = fixture()
  for (const code of [-200, -201, -202, -105, -106, -20]) {
    attempt()
    fail(code)
    assert.equal(httpWarning(guest, upgraded, code, true), undefined)
  }
  attempt()
  events.emit('certificate-error', {}, upgraded, 'ERR_CERT_AUTHORITY_INVALID', {}, undefined, true)
  fail()
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  attempt()
  upgradeRequest(guest, 'strict', 'https://other.example/', 'GET')
  fail()
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  attempt()
  fail()
  start(upgraded)
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  fail()
  assert.equal(httpWarning(guest, upgraded, -107, true), undefined)
  assert.deepEqual(requested, [])
})
