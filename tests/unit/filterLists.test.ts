import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FiltersEngine, Request as NetworkRequest } from '@ghostery/adblocker'
import { defaults } from '../../src/shared/workspace'
import { filterSources, optionalSources, availableSources } from '../../src/shared/filterSources'
import {
  applies,
  activeBlockLists,
  restoreBlockLists,
  setBlocking,
  setList,
  chosen,
  knownBlocker,
  blockerCombination,
} from '../../src/shared/contentBlocking'
import { bannerScrollStyles } from '../../src/main/bannerScroll'
import { compileFilters } from '../../src/main/filterCompiler'
import { downloadRules } from '../../src/main/filterDownload'

test('the catalog has distinct file names, fixed HTTPS hosts and no vendor proxy', () => {
  assert.equal(new Set(filterSources.map((f) => f.id.toLowerCase())).size, filterSources.length)
  assert.equal(availableSources.size, 41)
  for (const { id, urls } of optionalSources) {
    assert.match(id, /^[a-z0-9]+$/i)
    assert.ok(urls.length > 0)
    assert.equal(new Set(urls.map((url) => new URL(url).host)).size, 1)
    for (const url of urls) {
      const parsed = new URL(url)
      assert.equal(parsed.protocol, 'https:')
      assert.equal(parsed.username + parsed.password, '')
      assert.doesNotMatch(parsed.host, /diabrowser|arc\.net$/)
    }
  }
})

test('pausing a group keeps its selected rules and per-site exceptions never affect cookie notices', () => {
  const p = defaults()
  const active = (allowed = true) =>
    filterSources.filter((source) => applies(p, source, allowed)).map((x) => x.id)
  assert.deepEqual(active(), ['ads', 'trackers'])
  const germany = availableSources.get('de')!
  setList(p, germany, true)
  setBlocking(p, 'blockCookieBanners', true)
  assert.deepEqual(active(), ['ads', 'trackers', 'fanboy', 'adguard', 'de'])
  assert.deepEqual(active(false), ['fanboy', 'adguard'])
  setBlocking(p, 'blockAds', false)
  assert.equal(chosen(p, germany), true)
  assert.deepEqual(active(), ['trackers', 'fanboy', 'adguard'])
  setBlocking(p, 'blockAds', true)
  assert.ok(active().includes('de'))
  setList(p, filterSources[0], false)
  setList(p, germany, false)
  assert.equal(p.blockAds, false)
  setBlocking(p, 'blockAds', true)
  assert.ok(active().includes('ads'))
  assert.ok(!active().includes('de'))
})

test('scroll restoration follows an actual hidden notice and respects filter exceptions', () => {
  const engine = FiltersEngine.deserialize(
    compileFilters([
      [
        '###didomi-notice',
        '##.didomi-notice-banner',
        '###onetrust-banner-sdk',
        'keep.example.org#@##didomi-notice',
      ].join('\n'),
    ]),
  )
  const rules = (hostname: string, ids: string[], classes: string[] = []) =>
    engine.getCosmeticsFilters({
      url: 'https://' + hostname + '/',
      hostname,
      domain: 'example.org',
      ids,
      classes,
      hrefs: [],
      getBaseRules: false,
      getRulesFromHostname: false,
      getRulesFromDOM: true,
      getExtendedRules: false,
      getInjectionRules: false,
    }).styles
  const matched = bannerScrollStyles(rules('news.example.org', ['didomi-notice', 'onetrust-banner-sdk']))
  assert.match(matched, /didomi-popup-open:has\(#didomi-notice\)/)
  assert.match(matched, /ot-overflow-hidden:has\(#onetrust-banner-sdk\)/)
  assert.match(
    bannerScrollStyles(rules('news.example.org', [], ['didomi-notice-banner'])),
    /didomi-popup-open/,
  )
  assert.doesNotMatch(bannerScrollStyles(rules('keep.example.org', ['didomi-notice'])), /overflow-y/)
  for (const css of [
    '#didomi-notice button { display: none !important; }',
    '#onetrust-banner-sdk-extra { display: none !important; }',
    '.cookie-signup { display: none !important; }',
  ]) {
    assert.equal(bannerScrollStyles(css), css)
  }
})

test('downloaded rules ignore scriptlets, remote includes and response rewrites', () => {
  const engine = FiltersEngine.deserialize(
    compileFilters([
      [
        '!#include elsewhere.txt',
        '||tracking.example^',
        '##.ordinary-sponsor',
        'example.org##+js(set, bad, 1)',
        '##.other:style(color:blue)',
        '||site.example^$redirect=dummy',
      ].join('\n'),
    ]),
  )
  const rules = engine.getFilters()
  assert.equal(rules.cosmeticFilters.length, 1)
  assert.equal(rules.networkFilters.length, 1)
  const request = NetworkRequest.fromRawDetails({
    url: 'https://tracking.example/collect',
    sourceUrl: 'https://site.example',
    type: 'script',
  })
  assert.equal(engine.match(request).match, true)
  for (const bad of [
    '',
    '! No compatible rules',
    '<html>Not a list</html>',
    '\0invalid',
    '##+js(pause)',
  ])
    assert.throws(() => compileFilters([bad]))
})

test('storage never fetches an arbitrary address or follows a redirect from a publisher', async () => {
  let contacted = 0
  await assert.rejects(
    downloadRules('https://lists.example', async () => {
      contacted++
      return new Response('no')
    }),
  )
  assert.equal(contacted, 0)
  await assert.rejects(
    downloadRules('de', async (url, init) => {
      assert.equal(url, 'https://easylist.to/easylistgermany/easylistgermany.txt')
      assert.equal(init.redirect, 'error')
      assert.equal(init.credentials, 'omit')
      return new Response('No list', { status: 302 })
    }),
  )
  await assert.rejects(
    downloadRules('de', async () => new Response('oops', { headers: { 'Content-Type': 'text/html' } })),
  )
  await assert.rejects(
    downloadRules(
      'de',
      async () => new Response('oversize', { headers: { 'Content-Length': String(33 * 1024 * 1024) } }),
    ),
  )
})

test('Developer Mode’s JSON Formatter never competes with the content blocker', () => {
  assert.equal(knownBlocker({ id: 'bcjindcccaagfpapjjmafapmmgkkhgoa', name: 'JSON Formatter' }), false)
  assert.equal(knownBlocker({ id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', name: 'Localized title' }), true)
  assert.equal(knownBlocker({ id: 'local', name: 'uBlock Origin Lite' }), true)
})

test('ad blocker suggestions reflect the active combination independent of load order and banner filters', () => {
  const builtIn = { blockAds: true, blockTrackers: false }
  const cookieOnly = { blockAds: false, blockTrackers: false, blockCookieBanners: true }
  const one = { id: 'one' }
  const two = { id: 'two' }
  assert.equal(blockerCombination(builtIn, undefined, []), undefined)
  assert.equal(blockerCombination(cookieOnly, undefined, [one, one]), undefined)
  assert.equal(blockerCombination(builtIn, one.id, [one]), undefined)
  assert.equal(blockerCombination(builtIn, one.id, [two, one]), 'one/two')
  assert.equal(blockerCombination(cookieOnly, undefined, [one, two]), 'one/two')
  assert.equal(blockerCombination(builtIn, undefined, [one, two]), 'built-in/one/two')
  assert.equal(
    blockerCombination({ ...cookieOnly, blockTrackers: true }, undefined, [one]),
    'built-in/one',
  )
})

test('restoring the filter selection exactly replaces paused, regional and active list choices', () => {
  const prefs = defaults()
  assert.deepEqual(activeBlockLists(prefs), ['ads', 'trackers'])
  for (const ids of [
    ['ads', 'trackers', 'adguard', 'de'],
    [],
    ['fanboy'],
    ['pl', 'de'],
    ['AdGuardSpyware'],
    ['ads', 'trackers'],
  ]) {
    restoreBlockLists(prefs, ids)
    assert.deepEqual(activeBlockLists(prefs), ids)
    assert.equal(
      prefs.blockAds,
      ids.some((id) => ['ads', 'de', 'pl'].includes(id)),
    )
    assert.equal(prefs.blockTrackers, ids.includes('AdGuardSpyware') || ids.includes('trackers'))
    assert.equal(prefs.blockCookieBanners, ids.includes('fanboy') || ids.includes('adguard'))
    setBlocking(prefs, 'blockAds', false)
  }
  const before = structuredClone(prefs)
  assert.throws(() => restoreBlockLists(prefs, ['de', 'de']))
  assert.throws(() => restoreBlockLists(prefs, ['unknown']))
  assert.deepEqual(prefs, before)
})
