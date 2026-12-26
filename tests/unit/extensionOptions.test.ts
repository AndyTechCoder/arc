import test from 'node:test'
import assert from 'node:assert/strict'
import { optionsId, optionsAddress } from '../../src/shared/extensionOptions'
import { documentURL, webURL } from '../../src/shared/urls'
import { webUIEntry } from '../../src/shared/webUI'
import { allowsPageCommand } from '../../src/shared/pageCommands'

const id = 'abcdefghijklmnop'.repeat(2)
test('a sidebar link can name the settings for an extension but cannot specify a package resource', () => {
  const link = optionsAddress(id)
  assert.equal(optionsId(link), id)
  assert.equal(documentURL(link)?.href, link)
  assert.ok(!webURL(link))
  assert.equal(webUIEntry(link), undefined)
  for (const other of [
    'chrome-extension://' + id + '/settings.html',
    link + '#fragment',
    link + '&path=options.html',
    link + '/path',
    link.slice(0, -1),
    link.replace(id, id.toUpperCase()),
    optionsAddress('1'.repeat(32)),
    link + '\n',
  ]) {
    assert.equal(optionsId(other), undefined)
    assert.ok(!documentURL(other))
  }
})

test('options support navigation, search and printing without exposing site-specific actions', () => {
  const page = {
    web: false,
    peek: false,
    pinned: false,
    extension: true,
    back: true,
    forward: false,
    loading: true,
  }
  for (const command of [
    'reload',
    'forceReload',
    'find',
    'findNext',
    'print',
    'stop',
    'back',
    'devtools',
  ])
    assert.ok(allowsPageCommand(command, page), command)
  for (const command of [
    'save',
    'clearSiteCookies',
    'clearSiteCache',
    'devMode',
    'source',
    'forward',
    'cast',
  ])
    assert.ok(!allowsPageCommand(command, page), command)
})
