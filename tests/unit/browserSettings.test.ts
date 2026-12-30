import test from 'node:test'
import assert from 'node:assert/strict'
import { asAddress, internalURL } from '../../src/shared/urls'
import {
  settingsPages,
  settingsRoute,
  settingsURL,
  settingsEntry,
  siteSettingsOrigin,
  siteSettingsEntry,
  type SettingsRoute,
} from '../../src/shared/browserSettings'
import { browserPages, visitWebUI, webUIEntry } from '../../src/shared/webUI'
import { dnsEndpoint, dnsProviders, resolverChoice, resolverOptions } from '../../src/shared/dns'

test('Settings only accepts named routes and preserves the canonical subpage spelling', () => {
  for (const key of Object.keys(settingsPages) as SettingsRoute[]) {
    const url = settingsURL(key)
    assert.equal(settingsRoute(url), key)
    assert.equal(asAddress(url.toUpperCase() + '/'), url)
    assert.equal(asAddress(url.replace(/^arc:/, 'chrome:')), url)
    assert.equal(internalURL(url), true)
    assert.equal(internalURL(url.replace(/^arc:/, 'chrome:')), false)
  }
  for (const path of ['people', 'account', 'syncSetup']) {
    assert.equal(settingsRoute('arc://settings/' + path), '')
    assert.equal(asAddress('chrome://settings/' + path + '/'), 'arc://settings')
  }
  assert.equal(asAddress('chrome://settings/GOOGLESERVICES'), 'arc://settings/googleServices')
  for (const url of [
    'arc://settings/people/googleServices',
    'arc://settings/syncSetup?enable=1',
    'arc://settings/googleServices#enable',
    'arc://settings/dead',
    'arc://settings/invalid',
    'arc://settings/security?dns=external',
    'arc://settings/security#x',
    'arc://settings//security',
    'arc://settings/../security',
    'arc://unknown/abc',
    'chrome://flags',
    'chrome://settings/123',
  ]) {
    assert.equal(settingsRoute(url), undefined)
    assert.equal(internalURL(url), false)
    assert.equal(asAddress(url), null)
  }
})

test('Settings history branches after going back and forgets entries on external replacement', () => {
  const visitSettings = (
    stack: Parameters<typeof visitWebUI>[0],
    from: SettingsRoute,
    to: SettingsRoute,
  ) => visitWebUI(stack, settingsEntry(from), settingsEntry(to))
  const s = visitSettings(undefined, '', 'privacy')
  const next = visitSettings(s, 'privacy', 'security')
  const branch = visitSettings({ ...next, index: 1 }, 'privacy', 'content')
  assert.deepEqual(
    next.entries.map((i) => i.url),
    ['arc://settings', 'arc://settings/privacy', 'arc://settings/security'],
  )
  assert.deepEqual(
    branch.entries.map((i) => i.url),
    ['arc://settings', 'arc://settings/privacy', 'arc://settings/content'],
  )
  assert.equal(branch.index, 2)
  assert.deepEqual(
    visitSettings(next, 'search', 'searchEngines').entries.map((i) => i.url),
    ['arc://settings/search', 'arc://settings/searchEngines'],
  )
})

test('Secure DNS defaults to Chromium automatic with no seeded provider', () => {
  assert.deepEqual(resolverOptions({ mode: 'automatic' }), {
    secureDnsMode: 'automatic',
    secureDnsServers: [],
  })
  assert.deepEqual(resolverChoice({ mode: 'off', endpoint: 'https://ignored.test' }), { mode: 'off' })
  for (const { endpoint } of dnsProviders) {
    assert.equal(dnsEndpoint(endpoint), endpoint)
    assert.deepEqual(resolverOptions({ mode: 'secure', endpoint }), {
      enableBuiltInResolver: true,
      secureDnsMode: 'secure',
      secureDnsServers: [endpoint],
    })
  }
  assert.equal(dnsEndpoint('https://EXAMPLE.test:443/doH{?dns}'), 'https://example.test/doH{?dns}')
  assert.equal(
    dnsEndpoint('https://[::1]:8143/dns-query?filter=1{&dns}'),
    'https://[::1]:8143/dns-query?filter=1{&dns}',
  )
  for (const endpoint of [
    false,
    '',
    '\t',
    'http://example.test',
    'https://host:123@other.test',
    'https://@foo',
    'https:///foo',
    'https://a..b',
    'https://a/dns#token',
    'https://a/a%zz',
    'https://a/\\foo',
    'https://example.test/dns\n',
    'https://a/dns?i=1{?dns}',
    'https://a/{&dns}',
    'https://a/{?wrong}',
    'https://a/{?dns}/foo',
    'https://a/a https://b/a',
    'https://a/' + 'b'.repeat(2048),
  ]) {
    assert.equal(resolverChoice({ mode: 'secure', endpoint }), undefined, String(endpoint))
  }
  assert.equal(resolverChoice({ mode: 'anything' }), undefined)
})

test('site settings identify one web origin in every navigation entry and never encode a page path', () => {
  const path = 'arc://settings/content/siteDetails?site='
  for (const site of ['https://news.example', 'http://127.0.0.1:8567', 'http://[::1]']) {
    const entry = siteSettingsEntry(site)
    assert.equal(siteSettingsOrigin(entry.url), site)
    assert.equal(asAddress('chrome' + entry.url.slice(3)), entry.url)
    assert.equal(internalURL(entry.url), true)
    assert.deepEqual(webUIEntry(entry.url), entry)
    assert.equal(settingsRoute(entry.url), 'content/all')
    assert.equal(asAddress(path + site), entry.url)
  }
  for (const value of [
    'file:///',
    'arc://settings',
    'javascript:void(0)',
    'https://bad@news.example',
    'https://news.example/page',
    'https://news.example?key=2',
    'https://news.example#id',
    'https://news.example\\other',
    'https://news.example:443',
    'https:////news.example',
    'https://news.example\n',
    '',
  ]) {
    assert.throws(() => siteSettingsEntry(value))
    assert.equal(internalURL(path + encodeURIComponent(value)), false)
  }
  for (const value of [
    '%a0%',
    'https://news.example&allow=1',
    'https://news.example#redirect',
    'https://news.example?site=https://other.example',
  ])
    assert.equal(webUIEntry(path + value), undefined)
})

test('the internal directory lists working roots only and never recognizes debugging commands', () => {
  for (const host of browserPages) {
    const url = 'arc://' + host
    assert.ok(internalURL(url), url)
    assert.ok(asAddress(url), url)
  }
  assert.equal(asAddress('chrome://about'), 'arc://chrome-urls')
  assert.equal(asAddress('chrome://version/'), 'arc://version')
  for (const address of [
    'arc://about/query',
    'arc://version?profile=test',
    'arc://chrome-urls#internal-debug-pages',
    'arc://crash',
    'arc://hang',
    'arc://restart',
    'arc://flags',
  ]) {
    assert.equal(webUIEntry(address), undefined)
    assert.equal(internalURL(address), false)
    assert.equal(asAddress(address), null)
  }
})
