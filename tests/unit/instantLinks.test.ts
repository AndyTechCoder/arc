import assert from 'node:assert/strict'
import test from 'node:test'
import { instantPlan, insertResults } from '../../src/shared/instantLinks'
import { organicResults } from '../../src/main/searchResults'
import { createWorkspace, openTab, tabById, MAX_PANES } from '../../src/shared/workspace'

test('layout and explicit counts survive the absence of a local model', () => {
  for (const query of [
    '1984 by George Orwell',
    '10 minute meals',
    'how to split a PDF',
    'ps5 vs xbox series x',
    '2 days in Lisbon',
    'where are Safari folders saved',
  ]) {
    const plan = instantPlan(query)
    assert.equal(plan.format, 'tab', query)
    assert.deepEqual(plan.searches, [{ query, count: 1 }])
  }
  assert.deepEqual(instantPlan('a folder of pasta recipes').searches, [
    { query: 'pasta recipes', count: 5 },
  ])
  assert.deepEqual(instantPlan('open a folder with 3 documentaries on YouTube').searches, [
    { query: 'documentaries site:youtube.com', count: 3 },
  ])
  assert.equal(instantPlan('top 10 musicals').searches[0].count, 10)
  assert.deepEqual(instantPlan('open the first two results for Eurostar tickets').searches, [
    { query: 'Eurostar tickets', count: 2 },
  ])
  assert.deepEqual(instantPlan('split view of five city maps').searches, [
    { query: 'city maps', count: MAX_PANES },
  ])
  assert.equal(instantPlan('a few short novels').searches[0].count, 3)
  assert.equal(instantPlan('come creare una cartella').format, 'tab')
  assert.equal(instantPlan('ricette di pasta, apri le prime tre').searches[0].count, 3)
  assert.equal(instantPlan('Paris hotels on the left and flights on the right').format, 'split')
})
test('search scope, shared subjects and local suggestions produce ordinary searches only', () => {
  const queries = (s: string) => instantPlan(s).searches.map((x) => x.query)
  assert.deepEqual(queries('search Google, Reddit, and YouTube for espresso machines'), [
    'espresso machines',
    'espresso machines site:reddit.com',
    'espresso machines site:youtube.com',
  ])
  assert.deepEqual(queries('split view with Indian and Japanese restaurants in Gowanus'), [
    'Indian restaurants in Gowanus',
    'Japanese restaurants in Gowanus',
  ])
  assert.deepEqual(queries('pictures and wiki of the Colosseum'), [
    'the Colosseum pictures',
    'the Colosseum site:wikipedia.org',
  ])
  assert.deepEqual(queries('Amazon camera and case'), ['camera site:amazon.com', 'case site:amazon.com'])
  assert.deepEqual(queries('map of Montréal'), ['Montréal map'])
  assert.deepEqual(instantPlan('museum hours', { queries: ['javascript:alert(1)'] }).searches, [
    { query: 'museum hours', count: 1 },
  ])
  assert.deepEqual(instantPlan('3 museums in Milan', { queries: ['museums near Milan'] }).searches, [
    { query: 'museums near Milan', count: 3 },
  ])
  assert.equal(
    instantPlan('weather in Tokyo', { queries: ['Tokyo', 'weather', 'forecasts'] }).searches.length,
    1,
  )
})

test('only safe organic result links count, regardless of result page length', () => {
  const page =
    '<div id="main"><div id="tads"><a href="https://ad.example.org"><h3>Ad</h3></a></div>' +
    '<a href="https://example.org/">not ranked</a>' +
    '<a href="https://example.org/"><h3 aria-hidden="true">Hidden</h3></a>' +
    '<a href="javascript:alert(1)"><h3>Script link</h3></a>' +
    '<a href="https://example.org/App.dmg"><h3>Download</h3></a>' +
    '<a href="https://127.0.0.1/"><h3>Internal</h3></a>' +
    '<a href="/url?q=https%3A%2F%2Fexample.org%2Farticle%3Futm_source%3Dgoogle"><cite>name</cite><h3>First <b>result</b></h3>description</a>' +
    '<a href="https://example.org/article"><h3>Duplicate</h3></a>' +
    '<a href="https://example.org/second"><h3>Second</h3></a>' +
    '<div id="botstuff"><a href="https://example.org/third"><h3>Related</h3></a></div></div>'
  const list = organicResults('Google', 'https://www.google.com/search', page, 5)
  assert.deepEqual(list, [
    { title: 'First result', url: 'https://example.org/article' },
    { title: 'Second', url: 'https://example.org/second' },
  ])
  assert.deepEqual(organicResults('Google', 'https://www.google.com/search', page, 1), list.slice(0, 1))
  const encoded = Buffer.from('https://example.org/check').toString('base64url')
  const bing =
    '<li class="b_ad"><h2><a href="https://ads.example.org/">Ad</a></h2></li><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=a1' +
    encoded +
    '">My article</a></h2></li>'
  assert.deepEqual(organicResults('Bing', 'https://www.bing.com/search', bing, 3), [
    { url: 'https://example.org/check', title: 'My article' },
  ])
  assert.deepEqual(
    organicResults(
      'DuckDuckGo',
      'https://html.duckduckgo.com/html/',
      '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2F">Madrid</a>',
      1,
    ),
    [{ url: 'https://example.org/', title: 'Madrid' }],
  )
})

test('new results precede existing Today groups, leaving original tab and group IDs unchanged', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const previous = openTab(data, 'https://example.org/', { spaceId: space.id, zone: 'today' })
  previous.todayGroup = { id: 't', title: 'Original' }
  const created = insertResults(data, space.id, {
    title: 'New',
    format: 'tab',
    links: [
      { title: 'A', url: 'https://example.org/a' },
      { title: 'B', url: 'https://example.org/b' },
    ],
  })!
  assert.deepEqual(space.today.slice(0, 3), [...created.rows.map((r) => r.id), previous.id])
  assert.equal(tabById(data, space.today[0])?.todayGroup, undefined)
  assert.equal(tabById(data, space.today[2])?.todayGroup?.id, 't')
})
