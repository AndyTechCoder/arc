import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { searchHomepage, descriptionURL, DESCRIPTION_LIMIT } from '../../src/shared/searchDiscovery'
import { newProfile } from '../../src/shared/workspace'
import { readDescription } from '../../src/main/searchDescription'
import { SearchOffers } from '../../src/main/searchOffers'

const origin = 'https://www.library.test'
const keyword = 'library.test'
const name = 'Library catalog'
const template = origin + '/find?q=%s'
const endpoint = origin + '/find?q={searchTerms}'
const result = (url = endpoint) => '<Url type="text/html" template="' + url + '"/>'
const xml = (body: string) =>
  '<?xml version="1.0"?><OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>' +
  name +
  '</ShortName>' +
  body +
  '</OpenSearchDescription>'

test('only HTTPS home pages can advertise a same-origin description', () => {
  assert.deepEqual(searchHomepage(origin + '/?view=recent#here'), { origin, keyword })
  assert.equal(searchHomepage('https://catalog.library.test/')?.keyword, 'catalog.library.test')
  for (const url of [
    'http://www.library.test',
    'https://me@library.test',
    'https://library.test:4432',
    'https://127.0.0.1',
    'https://[::1]',
    'https://papers.localhost',
    'https://localhost',
    'https://printer.local',
    'https://router.home.arpa',
    origin + '/find',
    'file:///tmp/site',
  ])
    assert.equal(searchHomepage(url), undefined, url)
  const href = origin + '/search/open.xml'
  assert.equal(descriptionURL(origin, href), href)
  for (const bad of [
    origin,
    href + '#section',
    href + '?q=1',
    'https://a@www.library.test/file.xml',
    'https://library.test/search.xml',
    'https://www.library.test.evil.test/file.xml',
    'data:text/xml,',
    '///www.library.test/file.xml',
  ])
    assert.equal(descriptionURL(origin, bad), undefined, bad)
})

test('an OpenSearch description keeps the results URL and resolves standard tokens and parameters', () => {
  const read = (body: string) => readDescription(xml(body), origin, 'en-GB')
  assert.deepEqual(read(result()), { name, template })
  assert.deepEqual(
    read(
      '<Url type="application/x-suggestions+json" template="https://elsewhere.test/"/>' +
        '<Url type="text/html" rel="self" template="https://elsewhere.test/"/>' +
        '<Url type="text/html" method="GET" template="' +
        origin +
        '/find?kind=books&amp;lang={language?}#top">' +
        '<Param name="q" value="{searchTerms}"/><Param name="encoding" value="{inputEncoding}"/></Url>',
    ),
    { name, template: origin + '/find?kind=books&lang=en-GB&q=%s&encoding=UTF-8#top' },
  )
  assert.deepEqual(
    readDescription(xml(result()).replace(name, '  Library &amp; <![CDATA[ Journals ]]>'), origin, 'en'),
    { name: 'Library & Journals', template },
  )
})

test('rejects invalid XML, expanded entities, unsupported encodings and ambiguous search destinations', () => {
  for (const bad of [
    '',
    undefined,
    {},
    xml(result()).slice(0, -1),
    xml(result()).replace(name, ' '),
    xml(result()).replace(name, 'a'.repeat(81)),
    xml(result()).replace(name, 'title&#x202e;mock'),
    xml(result()).replace('a9.com', 'third.test'),
    xml(result()).replace('?>', '?><!DOCTYPE OpenSearchDescription>'),
    xml(result()).replace('?>', ' encoding="ISO-8859-1"?>'),
    xml(result()).replace(name, '&external;'),
    xml(' '.repeat(DESCRIPTION_LIMIT) + result()),
    xml('<s>'.repeat(30) + result() + '</s>'.repeat(30)),
    xml('<Param/>'.repeat(300) + result()),
    xml('<InputEncoding>shift_jis</InputEncoding>' + result()),
    xml(result().replace('<Url ', '<Url method="POST" ')),
    xml(result().replace('/>', '><Param name="x" value="a&amp;z=1"/></Url>')),
    ...[
      'https://elsewhere.test/?q={searchTerms}',
      'https://{searchTerms}.library.test/',
      'https://login@www.library.test/?q={searchTerms}',
      origin + '/%s',
      origin + '/find',
      endpoint + '&amp;q={searchTerms}',
      endpoint + '{unrecognized?}',
      endpoint + '#%s',
    ].map((s) => xml(result(s))),
  ])
    assert.equal(
      readDescription(bad, origin, 'fr'),
      undefined,
      typeof bad === 'string' ? bad.slice(-140) : 'not XML',
    )
})

function library(t: test.TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return { db, offers: new SearchOffers(db), p: newProfile(), other: newProfile() }
}
test('website offers are Profile-local, inactive, bounded and never replace a saved shortcut', (t) => {
  const { offers, p, other } = library(t)
  const store = offers.begin(p, origin)!
  assert.ok(store)
  assert.equal(offers.begin(p, origin), undefined)
  assert.equal(store(other, { name, template }), false)
  assert.equal(store(p, { name, template: 'https://other.test/?q=%s' }), false)
  assert.equal(store(p, { name, template }), true)
  assert.equal(store(p, { name: 'Changed', template }), false)
  const [offer] = offers.list(p)
  assert.deepEqual(offer, { id: offer.id, name, template, keyword, inactive: true })
  assert.deepEqual(offers.list(other), [])
  assert.equal(p.searches.length, 19)
  assert.equal(offers.begin(p, 'https://github.com'), undefined)
  assert.equal(offers.begin(p, 'https://www.google.com'), undefined)
  assert.equal(offers.begin(p, 'https://en.wikipedia.org'), undefined)
  const pending = offers.begin(other, origin)!
  other.searches.push({ ...offer, id: 'mine', template: 'https://other.test/?q=%s' })
  assert.equal(pending(other, { name, template }), false)
  for (let i = 0; i < 300; i++) offers.begin(p, 'https://library' + i + '.test')
  assert.equal(offers.begin(p, 'https://one-more.test'), undefined)
})

test('deleting history removes discoveries and cancels pending offers, including across relaunch', (t) => {
  const { offers, db, p, other } = library(t)
  const pending = offers.begin(p, origin, 50)!
  offers.forget(p.id)
  assert.equal(pending(p, { name, template }), false)
  assert.ok(offers.begin(p, origin, 60)!(p, { name, template }))
  assert.ok(offers.begin(other, origin, 61)!(other, { name, template }))
  const next = new SearchOffers(db)
  const [prior] = next.list(p)
  assert.equal(next.dismiss(other.id, prior.id), false)
  next.forget(p.id, undefined, 61)
  assert.equal(next.list(p)[0].id, prior.id)
  next.forget(p.id, [origin + '/?a=b'])
  assert.deepEqual(next.list(p), [])
  assert.equal(next.list(other).length, 1)
  assert.ok(next.begin(p, origin, 70)!(p, { name, template }))
  assert.notEqual(next.list(p)[0].id, prior.id)
  assert.equal(next.dismiss(p.id, prior.id), false)
  assert.ok(next.dismiss(p.id, next.list(p)[0].id))
  const reopen = new SearchOffers(db)
  assert.deepEqual(reopen.list(p), [])
  assert.equal(reopen.begin(p, origin), undefined)
  reopen.forget(p.id)
  assert.ok(reopen.begin(p, origin))
})
test('a late response for a forgotten URL cannot claim a fresh attempt, or block an unrelated site', (t) => {
  const { offers, p } = library(t)
  const first = offers.begin(p, origin)!
  const other = offers.begin(p, 'https://second.test')!
  offers.forget(p.id, [origin])
  const replacement = offers.begin(p, origin)!
  assert.equal(first(p, { name, template }), false)
  assert.ok(other(p, { name, template: 'https://second.test/?q=%s' }))
  assert.ok(replacement(p, { name, template }))
  assert.equal(offers.list(p).length, 2)
})

test('the full discovery list respects the changed shortcuts and template hosts in a large Switch', (t) => {
  const { offers, p } = library(t)
  for (let i = 0; i < 256; i++) {
    const site = 'https://s' + i + '.test'
    assert.ok(offers.begin(p, site)!(p, { name, template: site + '/?q=%s' }))
  }
  p.searches = Array.from({ length: 2048 }, (_, index) => ({
    id: 'shortcut' + index,
    keyword: index === 18 ? 's0.test' : 'keyword' + index,
    name,
    template: 'https://site' + index + '.test/?q=%s',
  }))
  const items = offers.list(p)
  assert.equal(items.length, 255)
  p.searches[1].id = items[0].id
  p.searches[2].template = items[1].template
  assert.deepEqual(offers.list(p), items.slice(2))
})
