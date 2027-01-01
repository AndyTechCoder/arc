import test from 'node:test'
import {
  reviewAccess,
  permissionLabel,
  limitedSitesNotice,
  siteLimitSummary,
} from '../../src/shared/extensionCompatibility'
import { disabledEntry, disabledListing } from '../../src/main/extensionListing'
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
    'Optional permission · clipboardRead · Read what you copy to the clipboard',
    'Optional site · ' + another,
  ])
  assert.deepEqual(additionalAccess({ optional_permissions: ['tabs'] }, { permissions: ['tabs'] }), [
    'Permission · tabs · See the titles, addresses and icons of open tabs in this Profile',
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
    searchOverride(
      {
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
      },
      'fr-CA',
    )
  const valid = 'https://find.example/web/{searchTerms}?q={searchTerms}&hl=en'
  assert.deepEqual(read(valid), {
    name: 'Search Garden',
    template: 'https://find.example/web/%s?q=%s&hl=en',
  })
  assert.deepEqual(
    read(
      'https://find.example/{searchTerms?}?hl={language?}&n={count}&p={startPage}&i={startIndex?}&c={inputEncoding}&o={outputEncoding}',
    ),
    {
      name: 'Search Garden',
      template: 'https://find.example/%s?hl=fr-CA&n=10&p=1&i=&c=UTF-8&o=UTF-8',
    },
  )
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
    'https://{language}.example/{searchTerms?}',
    'https://find.example/{count?}/%{startPage?}s?q={searchTerms}',
    'https://find.example/{searchTerms}?x=a b',
    'https://find.example/{installParameter}?q={searchTerms}',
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

const saved = {
  id: 'a'.repeat(32),
  name: 'Cards',
  version: '2.0',
  path: '/private/location',
  icon: 'data:image/png;base64,private',
  historyAccess: true,
  siteRuleCount: 7,
  shortcut: 'Cmd+J',
  hosts: [site, another],
  permissions: ['tabs', 'storage', 'tabs'],
}

test('management lists public package details and host permissions separately from local settings', () => {
  const entry = disabledEntry(saved, {
    manifest_version: 3,
    short_name: 'Pack',
    version_name: '2.0 beta',
    description: 'Collect pages',
    options_ui: { page: 'docs/options.html?tab=about' },
    homepage_url: 'https://pack.example',
    offline_enabled: true,
    host_permissions: ['https://*.EXAMPLE.org/docs/*', 'https://*.example.org/private/*', 'file:///*'],
    content_scripts: [{ matches: [another] }],
  })
  assert.equal(entry.path, saved.path)
  assert.deepEqual(disabledListing(entry), {
    id: saved.id,
    name: 'Cards',
    shortName: 'Pack',
    description: 'Collect pages',
    version: '2.0',
    versionName: '2.0 beta',
    homepageUrl: 'https://pack.example/',
    optionsUrl: 'chrome-extension://' + saved.id + '/docs/options.html?tab=about',
    permissions: ['storage', 'tabs'],
    hostPermissions: ['file:///*', site],
    enabled: false,
    disabledReason: 'unknown',
    mayEnable: true,
    mayDisable: true,
    isApp: false,
    offlineEnabled: true,
    type: 'extension',
    installType: 'development',
  })
  assert.deepEqual(additionalAccess({}, { permissions: ['declarativeContent'] }), [
    'Permission · declarativeContent · Change the toolbar button on matching pages',
  ])
  assert.deepEqual(additionalAccess({}, { permissions: ['management'] }), [
    'Permission · management · See installed extensions in this Profile, including disabled ones',
  ])
})

test('old disabled items omit unknown hosts and never return filesystem paths or private URLs', () => {
  const legacy = disabledListing({ ...saved, disabled: true })
  assert.deepEqual(legacy.hostPermissions, [])
  assert.equal(legacy.shortName, saved.name)
  const entry = disabledEntry(
    { ...saved, permissions: ['storage', 'alarms', site, 'file:///private/'] },
    {
      manifest_version: 2,
      permissions: ['storage', site, '<all_urls>', 'alarms', 'https://user@unsafe.invalid/*', null],
      homepage_url: 'https://user@unsafe.invalid',
      options_page: 'file:///private/options.html',
    },
  )
  const info = disabledListing(entry)
  assert.deepEqual(info.permissions, ['alarms', 'storage'])
  assert.deepEqual(info.hostPermissions, ['<all_urls>', site])
  assert.equal(info.optionsUrl, '')
  assert.equal(info.homepageUrl, '')
  assert.equal(info.versionName, '')
  assert.doesNotMatch(
    JSON.stringify([info, legacy]),
    /private|unsafe|siteRuleCount|historyAccess|shortcut/,
  )
})

test('scrolling extension reviews preserve complete lists and decline malformed or oversized entries', () => {
  const hosts = Array.from({ length: 500 }, (_, i) => 'https://domain-' + i + '.example/*')
  assert.deepEqual(reviewAccess(['activeTab', 'storage', hosts[0]], hosts), [
    'activeTab',
    'storage',
    ...hosts,
  ])
  assert.equal(permissionLabel('unknown'), 'unknown')
  assert.equal(permissionLabel('__proto__'), '__proto__')
  for (const entry of [
    site + ' ',
    'https://abc\u202e.example/*',
    site + '\n' + another,
    'a'.repeat(513),
    '',
  ])
    assert.equal(reviewAccess(['storage'], [...hosts, entry]), undefined)
  assert.equal(
    reviewAccess(
      [],
      Array.from({ length: 8193 }, (_, i) => 'https://s' + i + '.example/*'),
    ),
    undefined,
  )
  assert.equal(reviewAccess(Array(3000).fill('a'.repeat(500))), undefined)
})

test('native extension capabilities have the same explanation when updating or asking at runtime', () => {
  for (const [permission, description] of [
    ['activeTab', 'Read the current page or take a screenshot when you use the extension'],
    ['storage', 'Save extension data in this Profile'],
    ['scripting', 'Run scripts or change styles on pages the extension can access'],
    ['offscreen', 'Run a hidden extension page in the background'],
    ['power', 'Keep your computer or display awake'],
    ['system.display', 'See connected displays and their arrangement'],
    ['system.cpu', 'Read processor details and usage'],
    ['system.memory', 'Read installed and available memory'],
    ['system.storage', 'See attached storage devices and their capacity'],
  ]) {
    const text = permission + ' · ' + description
    assert.deepEqual(additionalAccess({}, { permissions: [permission] }), ['Permission · ' + text])
    assert.equal(permissionLabel(permission), text)
  }
})

test('site reviews retain the old warning and explain independent Arc access settings', () => {
  assert.equal(siteLimitSummary(), '')
  assert.match(limitedSitesNotice(), /Arc limited which sites/)
  assert.match(limitedSitesNotice(undefined, true), /stay off/)
  assert.equal(siteLimitSummary({ extension: 'click' }), 'Access on click')
  assert.match(limitedSitesNotice({ extension: 'click' }), /required a click/)
  assert.equal(siteLimitSummary({ profile: true }), 'Sites excluded by this Profile')
  const both = { extension: 'specific', profile: true } as const
  assert.equal(siteLimitSummary(both), 'Access on specific sites · Sites excluded by this Profile')
  assert.match(limitedSitesNotice(both, true), /on specific sites.*excluded sites.*stay off/)
  assert.match(limitedSitesNotice(both), /on specific sites.*excluded sites.*Turning it on/)
})
