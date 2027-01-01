import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from 'electron'
import { readSuggestions, fetchSuggestions } from '../../src/main/searchSuggestions'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { matches } from '../../src/shared/ranking'
import { searchURL } from '../../src/shared/urls'

test('Google navigation suggestions keep the displayed host and description while plain suggestions always search', () => {
  const text = 'flowers.example.com'
  const destination = 'https://garden.example.com/catalog#plants'
  const body = [
    'flowers',
    [text, destination, 'flowers new', 'Flowers NEW'],
    ['', 'Catalog'],
    [],
    { 'google:suggesttype': ['QUERY', 'NAVIGATION', 'QUERY', 'QUERY'] },
  ]
  const suggestions = readSuggestions('Google', body)
  assert.deepEqual(suggestions, [text, { url: destination, title: 'Catalog' }, 'flowers new'])
  for (const provider of ['DuckDuckGo', 'Bing'] as const)
    assert.deepEqual(readSuggestions(provider, body), [text, destination, 'flowers new'])
  const data = createWorkspace()
  const profile = data.profiles[0]
  profile.engine = 'Google'
  const base = {
    data,
    space: data.spaces[0],
    input: 'flowers',
    history: [],
    suggestions,
    mode: 'new' as const,
    actionsOnly: false,
    recent: [],
  }
  const rows = matches(base)
  const term = rows.find((row) => row.title === text)
  assert.ok(term?.kind === 'search')
  assert.equal(term.url, searchURL(text, profile))
  const nav = rows.find((row) => row.kind === 'address' && row.url === destination)
  assert.equal(nav?.title, 'garden.example.com/catalog#plants')
  assert.equal(nav?.subtitle, 'Catalog')
  assert.equal(rows[0].kind, 'search')
  openTab(data, destination, { zone: 'today', spaceId: base.space.id }, 'Flowers')
  assert.deepEqual(
    matches(base)
      .filter((r) =>
        r.kind === 'tab' ? r.page.url === destination : r.kind === 'address' && r.url === destination,
      )
      .map((r) => r.kind),
    ['tab'],
  )
})

test('suggestions reject internal, local and malformed destinations and keep a bounded list of single-line results', () => {
  for (const value of [
    null,
    {},
    [],
    [1, 2],
    ['a', null],
    ['a', [{}, 1, null, false, '', ' \t', 'x\nz', 'a\u202eb', 'a'.repeat(513)]],
  ]) {
    assert.deepEqual(readSuggestions('Google', value), [])
  }
  const rejected = [
    'arc://settings',
    'file:///Users/file',
    'mailto:name@example.com',
    'localhost',
    'http://127.0.0.1/',
    'https://server.local/',
    'https://name@www.example.com/',
    'https://site.test/a',
    'data:text/plain,example',
  ]
  assert.deepEqual(
    readSuggestions('Google', [
      'a',
      rejected,
      [],
      [],
      { 'google:suggesttype': rejected.map(() => 'NAVIGATION') },
    ]),
    [],
  )
  const named = ['guide.example.com', 'https://guide.example.com/', 'https://tours.example.com/']
  assert.deepEqual(
    readSuggestions('Google', [
      'g',
      named,
      ['\nwrong', 'again', 'Tours'],
      [],
      { 'google:suggesttype': named.map(() => 'NAVIGATION') },
    ]),
    [{ url: 'https://guide.example.com/' }, { url: 'https://tours.example.com/', title: 'Tours' }],
  )
  assert.deepEqual(
    readSuggestions('DuckDuckGo', ['a', [' Alpha ', 'alpha', 'a2', 'a3', 'a4', 'a5', 'a6']]),
    ['Alpha', 'a2', 'a3', 'a4', 'a5'],
  )
})

test('an offline, expired or oversized provider response leaves local suggestions available', async () => {
  for (const response of [
    new Response('no'),
    Response.json(['test', ['value']], { status: 403 }),
    Response.json(['test', ['value', 'a'.repeat(131072)]]),
  ]) {
    const session = {
      async fetch(url: string, init: RequestInit) {
        assert.ok(url.startsWith('https://suggestqueries.google.com/'))
        assert.equal(init.redirect, 'error')
        assert.equal(init.cache, 'no-store')
        assert.equal(init.credentials, 'omit')
        return response
      },
    } as unknown as Session
    assert.deepEqual(await fetchSuggestions(session, 'Google', 'test', new AbortController().signal), [])
  }
  const ok = { fetch: async () => Response.json(['test', ['result']]) } as unknown as Session
  assert.deepEqual(await fetchSuggestions(ok, 'Google', 'test', AbortSignal.abort()), [])
  assert.deepEqual(await fetchSuggestions(ok, 'Google', 'test', new AbortController().signal), [
    'result',
  ])
})

test('only an explicit calculator answer for the requested query becomes a copyable result', async () => {
  const expression = '5 miles to km'
  const value = '8.04672 kilometers'
  const answer = { calculator: value }
  const reply = (terms: string[], input = expression) => [
    input,
    terms,
    [],
    [],
    { 'google:suggesttype': terms.map(() => 'CALCULATOR') },
  ]
  const body = reply(['= ' + value, '99.0 meters'])
  assert.deepEqual(readSuggestions('Google', body, expression), [answer])
  assert.deepEqual(readSuggestions('Google', body, expression + 'h'), [])
  assert.deepEqual(readSuggestions('Google', body), [])
  assert.deepEqual(readSuggestions('Bing', body, expression), body[1])
  assert.deepEqual(readSuggestions('Google', [expression, ['= ' + value]], expression), ['= ' + value])
  for (const valid of [
    '1.41421356',
    '204.444444 degrees Celsius',
    '−5.296 mi/h',
    '1.23e-6',
    '0,85 kg',
    '3.33333333 m / s',
  ]) {
    assert.deepEqual(readSuggestions('Google', reply([valid]), expression), [{ calculator: valid }])
  }
  for (const invalid of [
    '=',
    '',
    '= 1 + 1',
    '12\nmalformed',
    '9.5 http://example.com',
    '1\u202e2',
    '1\u200b2',
    '1 (hidden)',
    '1.2.3',
    '12 / example.com',
    '1 kg;',
    '4'.repeat(65),
  ]) {
    assert.deepEqual(readSuggestions('Google', reply([invalid]), expression), [], invalid)
  }
  const session = {
    async fetch(url: string) {
      const target = new URL(url)
      assert.equal(target.searchParams.get('client'), 'chrome')
      assert.equal(target.searchParams.get('q'), expression)
      return Response.json(body)
    },
  } as unknown as Session
  assert.deepEqual(await fetchSuggestions(session, 'Google', expression, new AbortController().signal), [
    answer,
  ])
})

test('a late calculator answer keeps Return on the search and yields to a local result', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  profile.engine = 'Google'
  const args = {
    data,
    space: data.spaces[0],
    input: '5 miles to km',
    recent: [],
    mode: 'new' as const,
    actionsOnly: false,
    history: [],
    suggestions: [{ calculator: '8.04672 kilometers' }, '5 miles to kmh'],
  }
  const rows = matches(args)
  const first = matches({ ...args, suggestions: [] })[0]
  assert.equal(first.kind, 'search')
  assert.deepEqual(rows[0], first)
  assert.deepEqual(rows[1], {
    kind: 'answer',
    value: '8.04672 kilometers',
    title: '8.04672 kilometers',
    subtitle: 'Google Calculator',
    trailing: 'Copy',
  })
  assert.equal(rows[2].title, '5 miles to kmh')
  const local = matches({ ...args, input: '3 * 3' })
  assert.equal(local[0].kind, 'answer')
  assert.deepEqual(
    local.filter((row) => row.kind === 'answer').map((row) => row.title),
    ['9'],
  )
  profile.engine = 'Bing'
  assert.equal(
    matches(args).some((row) => row.kind === 'answer'),
    false,
  )
})
