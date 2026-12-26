import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ExtensionResources, packagePage } from '../../src/main/extensionResources'
import { extensionDocumentKey, optionsId, packageId } from '../../src/shared/extensionOptions'
import { displayURL, documentURL } from '../../src/shared/urls'
import { webUIEntry } from '../../src/shared/webUI'

const id = 'abcdefghijklmnop'.repeat(2)
const root = 'chrome-extension://' + id + '/'
function memory() {
  const data = new Map<string, unknown>()
  return {
    data,
    get<T>(key: string, fallback: T) {
      return data.has(key) ? (data.get(key) as T) : fallback
    },
    put(key: string, value: unknown) {
      data.set(key, structuredClone(value))
    },
  }
}

test('a bundled tab accepts HTML inside its own package and leaves the route intact', () => {
  for (const path of ['page.html', '/page.html', './page.html', root + 'page.html'])
    assert.equal(packagePage(id, path)?.href, root + 'page.html')
  const input = 'intro/welcome.htm?from=welcome#next'
  assert.equal(packagePage(id, input)?.href, root + input)
  for (const path of [
    'about:blank',
    'file:///tmp/index.html',
    'arc://extensions/?options=' + id,
    '//example.com/page.html',
    'chrome-extension://' + 'a'.repeat(32) + '/page.html',
    root + '../page.html',
    root + '%2e%2e/page.html',
    'a%2fb/index.html',
    'a/..\\index.html',
    '/test.html\n',
    'script.js?next=a.html',
    'data:text/html,test.html',
    '#page.html',
    'one\0.html',
    'manifest.json',
    null,
    {},
    'x'.repeat(4096) + '.html',
  ])
    assert.equal(packagePage(id, path), undefined, String(path))
})

test('package handles are Profile-specific and persist only the approved static resource', () => {
  const library = memory()
  const personal = new ExtensionResources(library, 'personal')
  const work = new ExtensionResources(library, 'work')
  const ticket = personal.request(id, 'welcome.html?private=notes#start')
  const other = personal.request(id, 'welcome.html?private=other')
  assert.equal(packageId(ticket), id)
  assert.equal(optionsId(ticket), undefined)
  assert.equal(documentURL(ticket)?.href, ticket)
  assert.equal(webUIEntry(ticket), undefined)
  assert.equal(displayURL(ticket), 'Extension page')
  assert.notEqual(extensionDocumentKey(other), extensionDocumentKey(ticket))
  assert.equal(personal.resolve(ticket)?.href, root + 'welcome.html?private=notes#start')
  assert.equal(work.resolve(ticket), undefined)
  assert.equal(library.data.size, 0)
  personal.opened(ticket)
  personal.release(other)
  assert.equal(personal.resolve(other), undefined)
  assert.doesNotMatch(JSON.stringify([...library.data]), /private|start|notes/)
  const reopened = new ExtensionResources(library, 'personal')
  assert.equal(reopened.resolve(ticket)?.href, root + 'welcome.html')
  assert.equal(work.resolve(ticket), undefined)
  for (const input of [
    ticket + '#hash',
    ticket + '/test.html',
    ticket.replace(id, 'b'.repeat(32)),
    ticket + '?path=start.html',
    ticket.slice(0, -1),
  ])
    assert.equal(personal.resolve(input), undefined)
  personal.forget(id)
  assert.equal(reopened.resolve(ticket), undefined)
})

test('unloading drops pending requests and restored records cannot supply a query or a new origin', () => {
  const library = memory()
  const pages = new ExtensionResources(library, 'office')
  const ticket = pages.request(id, 'test.html#one')
  pages.cancel(id)
  assert.equal(pages.requested(ticket), false)
  assert.equal(pages.resolve(ticket), undefined)
  for (const path of [
    root + 'a.html',
    '/test.html?view=2',
    '/test.html#path',
    '/test/../other.html',
    'javascript:other.html',
    'https://example.com/other.html',
    null,
  ]) {
    library.put('extension-pages-office', [{ address: ticket, path }])
    assert.equal(pages.resolve(ticket), undefined)
  }
  assert.throws(() => pages.request(id, ticket))
})
