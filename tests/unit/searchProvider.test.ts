import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { siteSearches } from '../../src/main/arcSwitch/chromium'
import { shortcutTemplate, customSearch } from '../../src/main/arcSwitch/engines'
import { searchTemplate } from '../../src/main/openSearch'
import { separateWorkspace } from '../../src/shared/standalone'
import { resetBrowserSettings } from '../../src/shared/browsingData'
import { editEngine, removeEngine, engineRow } from '../../src/shared/engines'
import { matches } from '../../src/shared/ranking'
import {
  chooseEngine,
  defaultChoice,
  availableSite,
  matchProfileSite,
  matchSite,
  offersSuggestions,
  removeSearch,
  setSearchActive,
  upsertSearch,
  validateSearch,
} from '../../src/shared/search'
import { navigateTo, searchOrigin, searchProvider, searchURL } from '../../src/shared/urls'
import { createWorkspace, newProfile } from '../../src/shared/workspace'

const site = {
  id: 'custom',
  name: 'Postcards',
  keyword: 'tour',
  template: 'https://search.example/results?q=%s&view=day#%s',
}
test('a custom engine is per Profile, preserves address routing and follows that Profile into Incognito', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  upsertSearch(profile, site)
  assert.ok(chooseEngine(profile, 'site:custom', site.template))
  assert.equal(offersSuggestions(profile), false)
  assert.equal(defaultChoice(profile), 'site:custom')
  const url = 'https://search.example/results?q=rome%20%26%20caf%C3%A9&view=day#rome%20%26%20caf%C3%A9'
  assert.equal(navigateTo('rome & café', profile), url)
  assert.equal(navigateTo('example.net', profile), 'https://example.net/')
  const row = matches({
    space: data.spaces[0],
    data,
    mode: 'new',
    input: 'rome & café',
    recent: [],
    actionsOnly: false,
    suggestions: [],
    history: [],
  }).find((r) => r.kind === 'search')
  assert.ok(row && row.kind === 'search')
  assert.equal(row.url, url)
  assert.equal(row?.trailing, site.name)
  const incognito = separateWorkspace(data, 'incognito', profile.id).profiles[0]
  assert.equal(navigateTo('rome & café', incognito), url)
  assert.ok(chooseEngine(incognito, 'DuckDuckGo'))
  assert.equal(defaultChoice(incognito), 'DuckDuckGo')
  assert.equal(defaultChoice(profile), 'site:custom')
  assert.equal(offersSuggestions(incognito), true)
  assert.ok(searchURL('lone \ud800', profile)?.includes('%EF%BF%BD'))
  assert.equal(navigateTo('///path', profile), null)
})

test('custom defaults require a stable recipient and fail closed until the user picks a valid engine', () => {
  const p = newProfile()
  for (const template of [
    'https://%s.example/',
    'https://foo:%s@example.com/',
    'https://example.test/',
    'file:///%s',
    'https://example.net/%s\\x',
    'https://example.net/%s\u202eabc',
    'https://example.test/%s\n',
  ]) {
    assert.equal(searchOrigin(template), undefined, template)
    p.searches = [{ ...site, template }]
    assert.equal(chooseEngine(p, 'site:custom'), false)
  }
  assert.equal(searchOrigin('http://127.0.0.1:8080/find/%s'), 'http://127.0.0.1:8080')
  assert.equal(chooseEngine(p, '__proto__'), false)
  assert.equal(chooseEngine(p, 'site:missing'), false)
  p.defaultSearchId = 'missing'
  assert.equal(searchProvider(p), undefined)
  assert.equal(navigateTo('where is Rome', p), null)
  assert.equal(offersSuggestions(p), false)
  assert.equal(navigateTo('example.net', p), 'https://example.net/')
  assert.ok(chooseEngine(p, 'Google'))
  assert.equal(p.defaultSearchId, undefined)
})

test('an active default cannot be disabled, deleted or redirected by a stale editor', () => {
  const p = newProfile()
  upsertSearch(p, site)
  const changed = { ...site, template: 'https://different.example/?q=%s' }
  assert.equal(chooseEngine(p, 'site:custom', changed.template), false)
  assert.ok(chooseEngine(p, 'site:custom'))
  setSearchActive(p, site.id, false)
  removeSearch(p, site.id)
  assert.equal(matchSite(p.searches, 'tour')?.name, site.name)
  assert.equal(typeof validateSearch(p, changed), 'string')
  upsertSearch(p, changed)
  assert.equal(searchProvider(p)?.template, site.template)
  upsertSearch(p, { ...site, template: 'https://search.example/%s' })
  assert.equal(searchURL('hello', p), 'https://search.example/hello')
  assert.ok(chooseEngine(p, 'Bing'))
  setSearchActive(p, site.id, false)
  assert.equal(matchSite(p.searches, 'tour'), undefined)
  assert.equal(matchSite(p.searches, 'tou'), undefined)
  assert.equal(chooseEngine(p, 'site:custom'), false)
  setSearchActive(p, site.id, true)
  assert.equal(matchSite(p.searches, 'tour')?.id, site.id)
  removeSearch(p, site.id)
  assert.equal(matchSite(p.searches, 'tour'), undefined)
})

test('Arc import honors inactive and auto-discovered Chromium keywords when is_active is present', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'arc-site-keywords-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'Web Data')
  const db = new DatabaseSync(file)
  try {
    db.exec(
      'CREATE TABLE keywords(short_name TEXT, keyword TEXT, url TEXT, prepopulate_id INTEGER, is_active INTEGER)',
    )
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,?,?)')
    for (const state of [0, 1, 2])
      add.run('City ' + state, 'city' + state, 'https://city.example/?q={searchTerms}', 0, state)
    add.run('Preinstalled', 'original', 'https://example.org/search?q={searchTerms}', 1, 1)
  } finally {
    db.close()
  }
  const update = new DatabaseSync(file)
  try {
    update.exec(
      "ALTER TABLE keywords ADD COLUMN search_url_post_params TEXT; INSERT INTO keywords VALUES ('Post','post','https://post.example/?q={searchTerms}',0,1,'q={searchTerms}')",
    )
  } finally {
    update.close()
  }
  const items = siteSearches(file)
  assert.deepEqual(
    items.map((s) => [s.keyword, !!s.inactive]),
    [
      ['city0', true],
      ['city1', false],
      ['city2', true],
    ],
  )
  assert.equal(matchSite(items, 'city')?.keyword, 'city1')
  assert.equal(matchSite(items, 'city2'), undefined)
})

test('a path shortcut keeps segments separate and its query and fragment slots encoded', () => {
  const profile = newProfile()
  const at = (template: string, value: string) => searchURL(value, profile, { ...site, template })
  assert.equal(at('https://github.com/%s', 'AndyTechCoder/arc'), 'https://github.com/AndyTechCoder/arc')
  assert.equal(
    at('https://garden.example/plants/%s?term=%s#%s', 'café/rose + tea'),
    'https://garden.example/plants/caf%C3%A9/rose%20+%20tea?term=caf%C3%A9%2Frose%20%2B%20tea#caf%C3%A9%2Frose%20%2B%20tea',
  )
  assert.equal(
    at('https://garden.example/find/%s?view=grid', 'one/two?x=3#four/%2F'),
    'https://garden.example/find/one/two%3Fx=3%23four/%252F?view=grid',
  )
  assert.equal(
    at('https://garden.example/#/find/%s', 'one/two'),
    'https://garden.example/#/find/one%2Ftwo',
  )
  assert.equal(at('https://%s.garden.example/', 'one/two'), null)
  assert.equal(at('https://%s.garden.example/', 'test'), 'https://test.garden.example/')
  assert.equal(
    at('https://garden.example/%s', '//another.example'),
    'https://garden.example///another.example',
  )
})

test('an exact fixed-address shortcut wins only on its own and never acts as a search provider', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  const direct = {
    ...site,
    name: 'Arc Project',
    keyword: 'arcproject',
    template: 'https://github.com/AndyTechCoder/arc',
  }
  upsertSearch(profile, direct)
  const find = (input: string) =>
    matches({
      data,
      space: data.spaces[0],
      mode: 'new',
      input,
      history: [],
      recent: [],
      actionsOnly: false,
      suggestions: [],
      memory: { choice: 'action:history', usage: {} },
    })
  assert.equal(matchSite(profile.searches, 'arcproj'), undefined)
  assert.equal(matchSite(profile.searches, 'arcproject'), undefined)
  assert.equal(chooseEngine(profile, 'site:' + direct.id), false)
  assert.equal(searchURL('new words', profile, direct), null)
  const results = find('ArcProject')
  assert.equal(results[0].kind, 'address')
  assert.equal(results[0].title, direct.name)
  assert.equal(results[0].url, direct.template)
  assert.equal(results[1].kind, 'search')
  assert.equal(results[1].title, 'ArcProject')
  for (const q of ['arcproj', 'arcproject now', 'now arcproject']) {
    assert.equal(
      find(q).some((r) => 'url' in r && r.url === direct.template),
      false,
    )
  }
  setSearchActive(profile, direct.id, false)
  assert.equal(find('arcproject')[0].kind, 'search')
  setSearchActive(profile, direct.id, true)
  assert.equal(find('arcproject')[0].kind, 'address')
  removeSearch(profile, direct.id)
  assert.equal(find('arcproject')[0].kind, 'search')
  for (const template of [
    'javascript:void(0)',
    'https://test:secret@site.example/',
    'file:///path',
    'https://example.test/\u202e',
    'https://example.test/{token}',
  ])
    assert.equal(typeof validateSearch(profile, { ...direct, template }), 'string')
})

test('an extension controls only its regular Profile and keeps the previous provider intact', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  upsertSearch(profile, site)
  chooseEngine(profile, 'site:custom')
  const extension = {
    id: 'a'.repeat(32),
    name: 'Garden',
    extensionName: 'Search Garden',
    template: 'https://find.example/?q=%s',
  }
  profile.extensionSearch = extension
  assert.equal(defaultChoice(profile), 'extension:' + extension.id)
  assert.equal(chooseEngine(profile, 'Bing'), false)
  assert.equal(offersSuggestions(profile), false)
  assert.equal(navigateTo('local café', profile), 'https://find.example/?q=local%20caf%C3%A9')
  assert.equal(
    searchURL('garden', profile, site),
    'https://search.example/results?q=garden&view=day#garden',
  )
  const privateProfile = separateWorkspace(data, 'incognito', profile.id).profiles[0]
  assert.equal(defaultChoice(privateProfile), 'site:custom')
  delete profile.extensionSearch
  assert.equal(defaultChoice(profile), 'site:custom')
  delete profile.defaultSearchId
  assert.equal(offersSuggestions(profile), true)
  profile.extensionSearch = extension
  assert.equal(offersSuggestions(profile), false)
  for (const template of ['https://%s.example/', 'http://find.example/?q=%s']) {
    assert.equal(searchURL('garden', { ...profile, extensionSearch: { ...extension, template } }), null)
  }
  resetBrowserSettings(profile)
  assert.equal(defaultChoice(profile), 'Google')
  assert.equal(profile.extensionSearch, undefined)
  assert.ok(profile.searches.some((s) => s.id === site.id))
})

test('Site Search accepts the full import range and rejects long edits without turning them into a fixed address', () => {
  const p = newProfile('Garden')
  const template = 'https://work.example/find?f='
  const draft = {
    ...site,
    name: 'a'.repeat(80),
    keyword: 'b'.repeat(80),
    template: template + 'c'.repeat(4096 - template.length - 5) + '&q=%s',
  }
  upsertSearch(p, draft)
  assert.deepEqual(p.searches.at(-1), draft)
  for (const key of ['name', 'keyword', 'template'] as const) {
    const next = { ...draft, [key]: draft[key] + 'x' }
    assert.equal(typeof validateSearch(p, next), 'string')
    upsertSearch(p, next)
    assert.deepEqual(p.searches.at(-1), draft)
  }
  const link = { ...draft, template: template + 'c'.repeat(4096 - template.length) }
  assert.deepEqual(validateSearch(p, link), link)
  assert.equal(typeof validateSearch(p, { ...link, template: link.template + 'q' }), 'string')
})

test('Switch resolves standard OpenSearch fields without changing the shortcut recipient', () => {
  const raw =
    'https://catalog.example/find/{searchTerms?}?n={count}&p={startPage}&i={startIndex}&in={inputEncoding?}&out={outputEncoding}&lang={language?}&q={searchTerms}'
  const template = 'https://catalog.example/find/%s?n=10&p=1&i=1&in=UTF-8&out=UTF-8&lang=fr-CA&q=%s'
  assert.deepEqual(searchTemplate(raw, 'fr-CA'), { origin: 'https://catalog.example', template })
  assert.equal(shortcutTemplate(raw, 'catalog', 'fr-CA'), template)
  assert.equal(customSearch({ url: raw, short_name: 'Catalog' }, 'fr-CA')?.template, template)
  assert.equal(
    searchURL('café/lait + crème', newProfile(), { ...site, template }),
    'https://catalog.example/find/caf%C3%A9/lait%20+%20cr%C3%A8me?n=10&p=1&i=1&in=UTF-8&out=UTF-8&lang=fr-CA&q=caf%C3%A9%2Flait%20%2B%20cr%C3%A8me',
  )
  const optional =
    'https://books.example/?q=%s&a={count?}&b={startPage?}&c={startIndex?}&d={outputEncoding?}&e={inputEncoding}&f={language}'
  assert.equal(
    searchTemplate(optional, 'en-US')?.template,
    'https://books.example/?q=%s&a=&b=&c=&d=&e=UTF-8&f=en-US',
  )
  assert.equal(customSearch({ url: raw, search_url_post_params: 'q={searchTerms}' }, 'fr-CA'), undefined)
  assert.equal(searchTemplate(raw, 'de&send=outside'), undefined)
  for (const entry of [
    'https://{language}.example/find?q={searchTerms}',
    'https://books.example:{count}00/?q=%s',
    'https://bo{count?}oks.example/?q=%s',
    'https://books.example/?q=%{count?}s',
    'https://books.example/?q={searchTerms}&other=%{startPage?}s',
    'https://books.example/?q={searchTerms}&dynamic={vendor:tracking?}',
    'https://books.example/?q={searchTerms?}&lang={{language}}',
    'https://books.example/{inputEncoding}',
    'https://@books.example/?q={searchTerms}',
    'https:///books.example/?q={searchTerms}',
  ]) {
    assert.equal(searchTemplate(entry, 'en'), undefined, entry)
    assert.equal(shortcutTemplate(entry, 'b', 'en'), undefined, entry)
  }
})
test('a renamed engine keeps its original endpoint and an independent shortcut in each Profile', () => {
  const data = createWorkspace()
  const p = data.profiles[0]
  const google = engineRow(p, 'Google')!
  assert.equal(matchProfileSite(p, 'goog'), undefined)
  assert.equal(matchProfileSite(p, 'google.com')?.id, google.id)
  assert.ok(
    editEngine(p, google, {
      ...google,
      name: 'Mountain',
      keyword: 'MTN',
      template: 'https://somewhere.test/?q=%s',
    }),
  )
  assert.equal(matchProfileSite(p, 'mt')?.name, 'Mountain')
  assert.equal(matchProfileSite(p, 'google.com'), undefined)
  assert.equal(searchProvider(p)?.name, 'Mountain')
  assert.equal(navigateTo('a tree', p), 'https://www.google.com/search?q=a%20tree')
  assert.equal(matchProfileSite(p, 'mtn')?.template, google.template)
  assert.equal(editEngine(p, google, { ...google, name: 'stale' }), false)
  const chosen = engineRow(p, 'Google')!
  assert.equal(editEngine(p, chosen, { ...chosen, keyword: 'github.com' }), false)
  assert.equal(editEngine(p, chosen, { ...chosen, keyword: 'bing.com' }), false)
  assert.equal(typeof validateSearch(p, { ...site, keyword: 'mtn' }), 'string')
  assert.equal(removeEngine(p, chosen), false)
  assert.ok(chooseEngine(p, 'Bing'))
  const privateCopy = separateWorkspace(data, 'incognito', p.id).profiles[0]
  assert.equal(matchProfileSite(privateCopy, 'mt')?.name, 'Mountain')
  assert.ok(removeEngine(p, chosen))
  assert.equal(matchProfileSite(p, 'mtn'), undefined)
  assert.equal(chooseEngine(p, 'Google'), false)
  assert.equal(availableSite(p, chosen.id, chosen.template), false)
  resetBrowserSettings(p)
  assert.equal(p.engineAliases, undefined)
  assert.equal(searchProvider(p)?.name, 'Google')
  assert.equal(matchProfileSite(privateCopy, 'mt')?.name, 'Mountain')
})
