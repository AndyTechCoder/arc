import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, linkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Lists, readRules } from '../../src/main/netRules/lists'
import { declarations, changeLists, skipRules } from '../../src/main/netRules/config'
import assert from 'node:assert/strict'
import { RequestRules, requestFacts, type RequestFacts } from '../../src/main/netRules/match'

const base = {
  url: 'https://news.site.test/ads/house.js?path=foo',
  type: 'script',
  method: 'GET',
  tab: 42,
  initiator: 'https://read.site.test',
  top: 'https://front.other.test',
}
const rule = (condition: unknown, action = 'block', priority = 1) => ({
  id: 1,
  action: { type: action },
  condition,
  priority,
})
function matches(condition: unknown, request: Partial<RequestFacts> = {}, session = false) {
  const rules = new RequestRules()
  rules.add(rule(condition), session)
  return rules.decide(requestFacts({ ...base, ...request })!)?.action === 'block'
}

test('declarative URL filters use hostname labels, separator boundaries, anchors and case', () => {
  for (const urlFilter of [
    '||site.test^',
    '||news.site.test/ads/*js^',
    '||site.test/ads',
    '|https://news.',
    'path=foo|',
    '*.JS^path=foo|',
    '/ads/^*',
    '*house*path',
    '||site.test^ads^house.js^path',
    '?path=foo^',
  ]) {
    const expected = urlFilter !== '/ads/^*'
    assert.equal(matches({ urlFilter }), expected, urlFilter)
  }
  assert.equal(
    matches({ urlFilter: '||site.test^' }, { url: 'https://somesite.test/?q=site.test' }),
    false,
  )
  assert.equal(matches({ urlFilter: '||site.test^' }, { url: 'https://site.test.other/' }), false)
  assert.equal(matches({ urlFilter: '||site.test^' }, { url: 'https://site.test:4040/' }), true)
  assert.equal(
    matches({ urlFilter: '||site.test/ads' }, { url: 'https://other.invalid/site.test/ads' }),
    false,
  )
  assert.equal(matches({ urlFilter: '*.JS^', isUrlFilterCaseSensitive: true }), false)
  for (const token of ['-', '.', '_', '%', 'a', '7'])
    assert.equal(matches({ urlFilter: 'abc^' }, { url: 'https://site.test/abc' + token + 'xy' }), false)
  for (const token of ['/', '?', '=', ':', '&', '@'])
    assert.equal(matches({ urlFilter: 'abc^xy' }, { url: 'https://site.test/abc' + token + 'xy' }), true)
  assert.equal(matches({ urlFilter: 'path=foo|' }, { url: base.url + '#fragment' }), true)
  assert.equal(matches({ urlFilter: '|site.test' }), false)
  assert.equal(matches({ urlFilter: '|https://news.site.test/ads/house.js?path=foo|' }), true)
  assert.equal(matches({ regexFilter: '^https://(news|forum)\\.site\\.test/ADS/' }), true)
  assert.equal(matches({ regexFilter: '[invalid' }), false)
})

test('request, initiator and top-level domains stay distinct and private suffixes separate sites', () => {
  assert.equal(
    matches({
      requestDomains: ['site.test'],
      initiatorDomains: ['read.site.test'],
      topDomains: ['other.test'],
    }),
    true,
  )
  assert.equal(
    matches({ requestDomains: ['site.test'], excludedRequestDomains: ['news.site.test'] }),
    false,
  )
  assert.equal(matches({ initiatorDomains: ['news.site.test'] }), false)
  assert.equal(matches({ domains: ['site.test'], excludedDomains: ['read.site.test'] }), false)
  assert.equal(matches({ excludedTopDomains: ['other.test'] }), false)
  assert.equal(matches({ domainType: 'firstParty' }), true)
  assert.equal(matches({ domainType: 'thirdParty' }), false)
  assert.equal(
    matches(
      { domainType: 'thirdParty' },
      { url: 'https://a.github.io/', initiator: 'https://b.github.io/' },
    ),
    true,
  )
  assert.equal(
    matches(
      { domainType: 'firstParty' },
      { url: 'https://a.example.com/', initiator: 'http://example.com/' },
    ),
    true,
  )
  assert.equal(matches({ initiatorDomains: ['example.com'] }, { initiator: undefined }), false)
})

test('tab filters are session only and unobserved, invalid or unsupported predicates never broaden matches', () => {
  assert.equal(matches({ tabIds: [42] }), false)
  assert.equal(matches({ tabIds: [42] }, {}, true), true)
  assert.equal(matches({ excludedTabIds: [42] }, {}, true), false)
  assert.equal(matches({ requestMethods: ['get'], excludedResourceTypes: ['stylesheet'] }), true)
  assert.equal(matches({ excludedRequestMethods: ['get'] }), false)
  assert.equal(matches({ resourceTypes: ['image'] }), false)
  assert.equal(matches({}, { type: 'main_frame' }), false)
  assert.equal(matches({ resourceTypes: ['main_frame'] }, { type: 'main_frame' }), true)
  assert.equal(matches({ excludedResourceTypes: ['script'] }, { type: 'main_frame' }), true)
  for (const c of [
    { urlFilter: '' },
    { urlFilter: 'test', regexFilter: 'test' },
    { requestDomains: [] },
    { requestDomains: [1] },
    { resourceTypes: ['unknown'] },
    { isUrlFilterCaseSensitive: 'false' },
    { responseHeaders: [] },
    { requestHeaders: [] },
    { ignored: 'x' },
  ])
    assert.equal(matches(c), false, JSON.stringify(c))
  assert.equal(requestFacts({ ...base, url: 'chrome-extension://abc/' }), undefined)
  const rules = new RequestRules()
  for (const action of ['redirect', 'modifyHeaders', 'upgradeScheme', 'allowAllRequests'])
    rules.add(rule({}, action))
  assert.equal(rules.size, 0)
})

test('allow wins ties in its own extension and an allowAllRequests frame yields to a higher priority block', () => {
  const request = requestFacts(base)!
  const first = new RequestRules()
  first.add(rule({ urlFilter: '*' }))
  first.add(rule({ initiatorDomains: ['site.test'] }, 'allow'))
  assert.equal(first.decide(request)?.action, 'allow')
  first.add(rule({ resourceTypes: ['main_frame'] }, 'allowAllRequests', 2))
  const frame = requestFacts({ ...base, type: 'main_frame' })!
  const inherited = first.decide(frame, undefined, true)
  assert.equal(inherited?.action, 'allowAllRequests')
  const dynamic = new RequestRules()
  dynamic.add(rule({ urlFilter: '||site.test^' }, 'block', 2))
  assert.equal(dynamic.decide(request, inherited)?.action, 'allowAllRequests')
  dynamic.add(rule({ urlFilter: '||site.test^' }, 'block', 3))
  assert.equal(dynamic.decide(request, inherited)?.action, 'block')
  assert.equal(dynamic.decide(request, undefined, true), undefined)
})

test('host and literal indexes keep disjoint lists separate at subscription scale', () => {
  const list = new RequestRules()
  for (let i = 0; i < 30000; i++) list.add(rule({ urlFilter: '||n' + i + '.rules.test^' }))
  list.add(rule({ urlFilter: '*public/allowed*' }))
  assert.equal(list.size, 30001)
  for (const url of [
    'https://x.n29999.rules.test/path',
    'http://n105.rules.test/',
    'http://site.test/puBLic/allowed?a=3',
  ])
    assert.equal(list.decide(requestFacts({ ...base, url })!)?.action, 'block')
  for (const url of [
    'http://n30000.rules.test/',
    'https://xn0.rules.test/',
    'https://site.test/allowed',
  ])
    assert.equal(list.decide(requestFacts({ ...base, url })!), undefined)
})

test('response selectors use any included header, no excluded match and never select confidential fields', () => {
  const header = { header: 'Server', values: ['open?/v*'], excludedValues: ['*public'] }
  const c = {
    responseHeaders: [header, { header: 'x-quiet' }],
    excludedResponseHeaders: [{ header: 'x-allow' }],
  }
  assert.equal(matches(c), false)
  assert.equal(matches(c, { headers: { server: ['OPEN1/V2'] } }), true)
  assert.equal(matches(c, { headers: { server: ['open/v2'] } }), true)
  assert.equal(matches(c, { headers: { server: ['open/v2', 'open/v-public'] } }), false)
  assert.equal(matches(c, { headers: { 'x-quiet': [] } }), true)
  assert.equal(matches(c, { headers: { 'x-quiet': [], 'x-allow': [] } }), false)
  for (const name of ['set-cookie', 'Authorization', 'X-App-Secret', 'x-chrome-info', 'session-id']) {
    assert.equal(matches({ excludedResponseHeaders: [{ header: name }] }, { headers: {} }), false)
  }
  assert.equal(
    matches({ excludedResponseHeaders: [{ header: 'x-custom', values: ['*'] }] }, { headers: {} }),
    false,
  )
  assert.equal(matches({ urlFilter: 'house.js' }, { headers: {} }), false)
  assert.equal(matches({ urlFilter: 'ads|*|here;' }, { url: 'https://test.site/ads|2|here;' }), true)
  assert.equal(matches({ urlFilter: '||*test^' }), false)
})

test('static lists use installed paths only and scope a disabled rule number to its own list', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'arc-registry-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, 'Package')
  mkdirSync(folder)
  const manifest = {
    manifest_version: 3,
    permissions: ['declarativeNetRequest'],
    declarative_net_request: {
      rule_resources: [
        { id: 'base', path: '/base.json', enabled: true },
        { id: 'another', path: 'more.json', enabled: false },
        { id: 'base', path: '../arbitrary', enabled: true },
        { id: '_session', path: 'arbitrary', enabled: true },
      ],
    },
  }
  const settings = declarations(manifest)!
  assert.equal(settings.sets.length, 2)
  assert.equal(declarations({ ...manifest, permissions: ['tabs'] }), undefined)
  assert.equal(declarations({ ...manifest, manifest_version: 2 }), undefined)
  const data = (filter: string) => JSON.stringify([rule({ urlFilter: filter })])
  writeFileSync(join(folder, 'base.json'), data('house.js'))
  writeFileSync(join(folder, 'more.json'), data('news.site'))
  writeFileSync(join(root, 'other'), data('house.js'))
  symlinkSync(join(root, 'other'), join(folder, 'pointer'))
  symlinkSync(root, join(folder, 'external'))
  linkSync(join(root, 'other'), join(folder, 'copy'))
  for (const path of [
    '../other',
    '/other',
    './pointer',
    'pointer',
    'external/other',
    'copy',
    '..\\other',
    'base.json\0',
  ]) {
    assert.equal(readRules(folder, path), undefined, path)
  }
  const lists = new Lists({ id: 'c'.repeat(32), root: folder, storage: root, ...settings })
  const r = requestFacts(base)!
  assert.equal(lists.blocks(r, []), true)
  skipRules(settings.sets, { id: 'base', disabled: [1] })
  lists.configure(settings.sets)
  assert.equal(lists.blocks(r, []), false)
  changeLists(settings.sets, { enableRulesetIds: ['another'], disableRulesetIds: ['base', 'unknown'] })
  lists.configure(settings.sets)
  assert.equal(lists.blocks(r, []), true)
  changeLists(settings.sets, { disableRulesetIds: ['another'] })
  lists.configure(settings.sets)
  assert.equal(lists.size, 0)
})

test('host-limited rules need permission for the destination and initiator, and header rules always need host access', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'arc-policy-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const hosts = ['https://*.site.test/*']
  const info = { id: 'a'.repeat(32), root, storage: root, sets: [] }
  const scoped = new Lists({ ...info, hosts, headerHosts: hosts })
  const anywhere = new Lists(info)
  const headers = { server: ['test'] }
  const response = rule({ responseHeaders: [{ header: 'server', values: ['test'] }] })
  const facts = requestFacts({ ...base, headers })!
  for (const list of [scoped, anywhere]) {
    list.temporary([rule({})])
    assert.equal(list.blocks(requestFacts(base)!, []), true)
    list.temporary([response])
    assert.equal(list.blocks(facts, []), list === scoped)
    list.temporary([rule({})])
    assert.equal(
      list.blocks(requestFacts({ ...base, initiator: 'http://read.site.test' })!, []),
      list === anywhere,
    )
    assert.equal(
      list.blocks(requestFacts({ ...base, url: 'https://outside.test' })!, []),
      list === anywhere,
    )
  }
  anywhere.temporary([
    rule({ resourceTypes: ['main_frame'] }, 'allowAllRequests', 2),
    { ...rule({}), id: 2 },
  ])
  assert.equal(
    anywhere.blocks(requestFacts(base)!, [requestFacts({ ...base, type: 'main_frame' })!]),
    false,
  )
})
