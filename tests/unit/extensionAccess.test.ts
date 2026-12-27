import test from 'node:test'
import assert from 'node:assert/strict'
import { manifestAccess, additionalAccess, searchOverride } from '../../src/main/extensionAccess'

const site = 'https://*.example.org/*'
const another = 'https://*.example.net/*'
const restricted = { matches: [site], exclude_matches: ['https://support.example.org/*'], js: ['v1.js'] }
const current = { permissions: ['tabs', 'storage'], content_scripts: [restricted] }

test('permission summaries combine hosts but update consent distinguishes scripts, hosts and optional requests', () => {
  const after = {
    ...current,
    host_permissions: [site],
    optional_permissions: ['clipboardRead'],
    optional_host_permissions: [another],
  }
  assert.deepEqual(manifestAccess(after), { permissions: ['tabs', 'storage'], hosts: [site] })
  assert.deepEqual(additionalAccess(current, after), [
    'Site · ' + site,
    'Optional permission · clipboardRead',
    'Optional site · ' + another,
  ])
  assert.deepEqual(additionalAccess({ optional_permissions: ['tabs'] }, { permissions: ['tabs'] }), [
    'Permission · tabs',
  ])
  assert.deepEqual(additionalAccess(after, current), [])
})

test('expanding a script to more sites, frames, or the page world requires a review', () => {
  for (const change of [
    { exclude_matches: [] },
    { all_frames: true },
    { world: 'MAIN' },
    { match_about_blank: true },
    { match_origin_as_fallback: true },
  ]) {
    const next = { content_scripts: [{ ...restricted, ...change }] }
    assert.deepEqual(additionalAccess(current, next), ['Page script · ' + site])
  }
  assert.deepEqual(
    additionalAccess(current, { content_scripts: [{ ...restricted, matches: [site, another] }] }),
    ['Page script · ' + another],
  )
  const safe = {
    permissions: ['storage', 'tabs'],
    content_scripts: [{ ...restricted, js: ['v2.js'], all_frames: false, world: 'ISOLATED' }],
  }
  assert.deepEqual(additionalAccess(current, safe), [])
})

test('changes to external connections, overrides and account scopes require approval', () => {
  const after = {
    ...current,
    externally_connectable: { matches: [another] },
    chrome_settings_overrides: { homepage: 'https://example.net/' },
    chrome_url_overrides: { newtab: 'start.html' },
    oauth2: { scopes: ['profile'] },
  }
  assert.deepEqual(additionalAccess(current, after), [
    'Connections from websites or extensions',
    'Built-in browser page overrides',
    'Browser settings overrides',
    'Account permissions',
  ])
  assert.deepEqual(additionalAccess(after, after), [])
})

test('adding or changing a scoped keyword requires a review, dropping it does not', () => {
  const keyword = (keyword: string) => ({ omnibox: { keyword } })
  const notice = ['Command Bar searches after typing “go” and pressing Tab']
  assert.deepEqual(additionalAccess({}, keyword('GO')), notice)
  assert.deepEqual(additionalAccess(keyword('old'), keyword('go')), notice)
  assert.deepEqual(additionalAccess(keyword('go'), keyword('GO')), [])
  assert.deepEqual(additionalAccess(keyword('go'), {}), [])
})

test('native messaging warnings match only exact required or optional API declarations', () => {
  for (const field of ['permissions', 'optional_permissions']) {
    assert.equal(manifestAccess({ [field]: ['nativeMessaging'] }).nativeMessaging, true)
    for (const value of [
      'nativeMessaging',
      ['nativeMessagingProxy'],
      [null],
      ['https://nativeMessaging/*'],
    ])
      assert.equal(manifestAccess({ [field]: value }).nativeMessaging, undefined)
  }
  assert.equal(manifestAccess({ host_permissions: ['nativeMessaging'] }).nativeMessaging, undefined)
  assert.deepEqual(additionalAccess({}, { optional_permissions: ['nativeMessaging'] }), [
    'Optional permission · nativeMessaging',
  ])
})

test('only a fixed HTTPS GET can be offered as an extension search engine', () => {
  const read = (url: unknown, extra = {}) =>
    searchOverride({
      chrome_settings_overrides: {
        homepage: 'https://home.example/',
        search_provider: {
          name: 'Search\nGarden\u202e',
          search_url: url,
          is_default: true,
          suggest_url: 'https://other.example/?q={searchTerms}',
          ...extra,
        },
      },
    })
  const valid = 'https://find.example/web/{searchTerms}?q={searchTerms}&hl=en'
  assert.deepEqual(read(valid), {
    name: 'Search Garden',
    template: 'https://find.example/web/%s?q=%s&hl=en',
  })
  assert.equal(read(valid, { name: '__MSG_missing__' })?.name, 'find.example')
  assert.equal(read(valid, { encoding: 'utf-8' })?.name, 'Search Garden')
  for (const raw of [
    null,
    {},
    'https://find.example/',
    'https://find.example/%s',
    'https://{searchTerms}.example/',
    'https://@find.example/?q={searchTerms}',
    'https:find.example/?q={searchTerms}',
    'https:///find.example/?q={searchTerms}',
    'https://user:pass@find.example/?q={searchTerms}',
    'http://find.example/?q={searchTerms}',
    'javascript:{searchTerms}',
    'https://find.example/{searchTerms}/{locale}',
    valid + '\u202e',
    valid + '&other=%s',
    valid + 'a'.repeat(4096),
  ])
    assert.equal(read(raw), undefined, String(raw))
  assert.equal(read(valid, { encoding: 'Shift_JIS' }), undefined)
  assert.equal(read(valid, { encoding: ['utf-8'] }), undefined)
  assert.equal(read(valid, { search_url_post_params: 'q={searchTerms}' }), undefined)
})

test('reviewing added webNavigation access explains the live addresses visible in this Profile', () => {
  const manifest = { permissions: ['webNavigation'] }
  assert.deepEqual(manifestAccess(manifest).permissions, ['webNavigation'])
  assert.deepEqual(additionalAccess(manifest, manifest), [])
  assert.deepEqual(additionalAccess({ permissions: ['tabs'] }, manifest), [
    'Permission · webNavigation · See the addresses of pages and embedded frames as you browse in this Profile',
  ])
})

test('required and optional device activity permissions are explained separately from host names', () => {
  const warning = 'idle · Know when this device is active, idle or locked'
  assert.deepEqual(additionalAccess({}, { permissions: ['idle'] }), ['Permission · ' + warning])
  assert.deepEqual(additionalAccess({}, { optional_permissions: ['idle'] }), [
    'Optional permission · ' + warning,
  ])
  assert.deepEqual(additionalAccess({}, { host_permissions: ['https://idle.example/*'] }), [
    'Site · https://idle.example/*',
  ])
})
