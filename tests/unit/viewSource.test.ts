import test from 'node:test'
import assert from 'node:assert/strict'
import { allowsPageCommand } from '../../src/shared/pageCommands'
import { suggestionText } from '../../src/shared/search'
import { asAddress, documentURL, navigateTo, sourceURL, webURL } from '../../src/shared/urls'
import { newProfile } from '../../src/shared/workspace'

test('Source is an addressable browser document with no web origin or nested Source action', () => {
  const profile = newProfile()
  for (const [value, expected] of [
    ['view-source:HTTP://localhost:9000/', 'view-source:http://localhost:9000/'],
    ['VIEW-SOURCE:https://EXAMPLE.org:443/a b?q=2#1', 'view-source:https://example.org/a%20b?q=2#1'],
  ]) {
    assert.equal(sourceURL(value)?.href, expected)
    assert.equal(documentURL(value)?.origin, 'null')
    assert.equal(webURL(value), null)
    assert.equal(asAddress(value), expected)
    assert.equal(navigateTo(value, profile), expected)
    assert.equal(suggestionText(value), false)
  }
  const state = {
    web: false,
    source: true,
    pinned: false,
    peek: false,
    loading: true,
    back: true,
    forward: false,
  }
  for (const id of ['print', 'find', 'reload', 'devtools', 'stop', 'back', 'zoomIn'])
    assert.ok(allowsPageCommand(id, state), id)
  for (const id of [
    'forward',
    'source',
    'capture',
    'clearSiteCookies',
    'clearSiteCache',
    'save',
    'devMode',
  ])
    assert.ok(!allowsPageCommand(id, state), id)
})

test('A malformed or privileged source address never runs or becomes a search query', () => {
  const profile = newProfile()
  for (const nested of [
    '',
    'file:///tmp/report.html',
    'javascript:void(0)',
    'https://name:password@site.test',
    'http:///localhost',
    'https:example.org',
    'about:blank',
    'arc://history',
    'data:text/html,test',
    'view-source:https://example.org',
    'chrome-extension://' + 'a'.repeat(32) + '/options.html',
    'https://site.test\\other',
    'https://sit\ne.test',
    'https://site.test/\u202eabc',
  ]) {
    const value = 'view-source:' + nested
    assert.equal(documentURL(value), null, value)
    assert.equal(asAddress(value), null, value)
    assert.equal(navigateTo(value, profile), null, value)
    assert.equal(suggestionText(value), false, value)
  }
})
