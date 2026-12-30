import assert from 'node:assert/strict'
import test from 'node:test'
import { browsingRemoval, browsingSettings } from '../../src/main/extensionDataRequest'
import { permissionLabel } from '../../src/shared/extensionCompatibility'
import { optionalRights } from '../../src/shared/extensionRights'

test('extension browsing settings are Profile defaults and do not expose saved sites or vault entries', () => {
  const now = 1735123456000
  assert.equal(browsingSettings(6, now).options.since, now - 900_000)
  assert.equal(browsingSettings(undefined, now).options.since, now - 3_600_000)
  const result = browsingSettings(4, now)
  assert.equal(result.options.since, 0)
  assert.deepEqual(result.options.originTypes, {
    unprotectedWeb: true,
    protectedWeb: false,
    extension: false,
  })
  assert.deepEqual(
    Object.keys(result.dataToRemove).filter((k) => Reflect.get(result.dataToRemove, k)),
    ['history'],
  )
  assert.equal(result.dataRemovalPermitted.passwords, false)
  assert.equal(result.dataRemovalPermitted.formData, false)
  assert.equal(result.dataRemovalPermitted.cache, true)
  assert.equal(result.dataRemovalPermitted.downloads, true)
  assert.deepEqual(optionalRights({ optional_permissions: ['browsingData'] }), ['browsingData'])
  assert.match(permissionLabel('browsingData'), /ask before deleting/)
  assert.deepEqual(browsingRemoval(result.options, result.dataToRemove)?.web.dataTypes, [])
})

test('browsing removal never expands an empty, invalid or unsupported filter', () => {
  for (const input of [
    undefined,
    null,
    [],
    'all',
    { since: -1 },
    { since: null },
    { since: true },
    { since: NaN },
    { since: 1.5 },
    { since: 8640000000000001 },
    { originTypes: null },
    { originTypes: {} },
    { originTypes: { extension: true } },
    { originTypes: { protectedWeb: true, unprotectedWeb: true } },
    { originTypes: { unprotectedWeb: false } },
    { originTypes: { unprotectedWeb: 'yes' } },
    { origin: 'https://example.test' },
    { origins: [] },
    { excludeOrigins: [] },
    { origins: 4 },
    { origins: ['https://example.test'], excludeOrigins: ['https://example.net'] },
    { origins: Array(13).fill('https://example.test') },
    { origins: [null] },
    { origins: [1] },
    { origins: ['https://example.test', 'invalid'] },
    { origins: ['file:///etc'] },
    { origins: ['chrome-extension://example'] },
    { origins: ['https://example.test/a'] },
    { origins: ['https://a@example.test'] },
    { excludeOrigins: ['https://example.test/?q=1'] },
    { excludeOrigins: ['https://example.test/#q'] },
    { origins: ['https://exam\tple.test'] },
    { origins: ['https://example.test/..'] },
    { origins: ['https://example.test\n'] },
  ])
    assert.throws(() => browsingRemoval(input, { cookies: true }))
  for (const flags of [
    undefined,
    null,
    [],
    1,
    { passwords: true },
    { history: true, formData: true },
    { history: true, bogus: false },
    { cookies: 'true' },
    JSON.parse('{"history":true,"__proto__":{}}'),
  ])
    assert.throws(() => browsingRemoval({}, flags))
  assert.equal(browsingRemoval({}, {}), undefined)
  assert.equal(browsingRemoval({}, { cookies: false, history: false }), undefined)
})
test('library ranges and origin filters cannot leak into broader deletion calls', () => {
  const origins = ['https://news.example']
  const range = { since: 1700000000000 }
  const scoped = browsingRemoval(range, { history: true, downloads: true })!
  assert.equal(scoped.since, range.since)
  assert.match(scoped.detail, /including imported visits/)
  assert.match(scoped.detail, /Files stay on disk/)
  assert.deepEqual(scoped.web.dataTypes, [])
  for (const key of ['history', 'downloads']) {
    assert.throws(
      () => browsingRemoval({ origins }, { [key]: true, localStorage: true }),
      /origin filter/,
    )
    assert.throws(() => browsingRemoval({ excludeOrigins: origins }, { [key]: true }), /origin filter/)
  }
  for (const key of [
    'cookies',
    'cache',
    'cacheStorage',
    'localStorage',
    'serviceWorkers',
    'indexedDB',
    'fileSystems',
  ])
    assert.throws(() => browsingRemoval(range, { [key]: true, history: true }), /time range/)
  const all = browsingRemoval(
    { origins: [...origins, origins[0] + '/'] },
    { cookies: true, serviceWorkers: true, indexedDB: true, fileSystems: true, localStorage: true },
  )!
  assert.deepEqual(all.web, {
    origins,
    dataTypes: ['cookies', 'localStorage', 'indexedDB', 'fileSystems', 'serviceWorkers'],
    originMatchingMode: 'origin-in-all-contexts',
  })
  assert.match(all.detail, /Only these sites\nhttps:\/\/news.example/)
  assert.match(all.detail, /including its subdomains/)
  const excluded = browsingRemoval({ excludeOrigins: origins }, { localStorage: true })!
  assert.deepEqual(excluded.web.excludeOrigins, origins)
  assert.match(excluded.detail, /All sites except/)
  assert.doesNotMatch(excluded.detail, /Cookie/)
})

test('HTTP cache and offline cache use separate paths unless both were selected', () => {
  const origins = ['http://127.0.0.1:8080']
  const simple = browsingRemoval({}, { cache: true })!
  assert.equal(simple.cacheOnly, true)
  assert.deepEqual(simple.web.dataTypes, [])
  assert.equal(simple.offlineOnly, undefined)
  const offline = browsingRemoval({ origins }, { cacheStorage: true })!
  assert.deepEqual(offline.offlineOnly, origins)
  assert.equal(offline.cacheOnly, false)
  assert.deepEqual(offline.web.dataTypes, [])
  assert.throws(() => browsingRemoval({ origins }, { cache: true }))
  assert.throws(() => browsingRemoval({}, { cacheStorage: true }))
  assert.throws(() => browsingRemoval({ excludeOrigins: origins }, { cacheStorage: true }))
  const both = browsingRemoval({ excludeOrigins: origins }, { cache: true, cacheStorage: true })!
  assert.deepEqual(both.web.dataTypes, ['cache'])
  assert.deepEqual(both.web.excludeOrigins, origins)
  assert.equal(both.cacheOnly, false)
  assert.equal(both.offlineOnly, undefined)
})
