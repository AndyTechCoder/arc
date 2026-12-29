import test from 'node:test'
import assert from 'node:assert/strict'
import { LibraryDB } from '../../src/main/storage'
import { siteCompletion, siteVisits, type SiteVisit } from '../../src/shared/siteHistory'
import { createWorkspace } from '../../src/shared/workspace'
import { matches, resultPreview } from '../../src/shared/ranking'
import { chatSite } from '../../src/shared/search'
import { searchURL } from '../../src/shared/urls'

test('search terms are read from the exact URL slot of each built-in and custom shortcut', () => {
  const profile = createWorkspace().profiles[0]
  const term = 'storia del caffè + é/🍵?a=b&x#1'
  for (const site of [
    ...profile.searches,
    {
      id: 'garden',
      keyword: 'garden',
      name: 'Garden',
      template: 'https://garden.example:8443/find?sort=new&q=%s&view=table',
    },
  ]) {
    const url = searchURL(term, profile, site)!
    const row = { url, title: 'Matches', lastVisit: 10, visits: 2 }
    assert.deepEqual(
      siteVisits(site.template, [row]),
      [{ term, title: 'Matches', last: 10, count: 2 }],
      site.keyword,
    )
  }
  const link = 'https://garden.example/find?q='
  const visit = (url: string) => ({ url, title: 'Matches', lastVisit: 1234, visits: 1 })
  const wrong = [
    'https://garden.example/?q=garden',
    'https://garden.example:9999/find?q=port',
    'https://garden.example.org/find?q=domain',
    'http://garden.example/find?q=plain',
    link + 'word#fragment',
    link + 'term&x=ignore',
    link + 'one&' + 'q=two',
    link + 'bad%FF',
    link + 'bad%0Atitle',
    link + 'bad%E2%80%AEtitle',
    link + 'a'.repeat(513),
  ]
  assert.deepEqual(siteVisits(link + '%s', wrong.map(visit)), [])
  assert.deepEqual(siteVisits('https://%s.example/find?q=word', [visit(link + 'word')]), [])
  assert.deepEqual(siteVisits(link + '%s', [visit(link + 'hot+cocoa'), visit(link + 'hot%20cocoa')]), [
    { term: 'hot cocoa', title: 'Matches', last: 1234, count: 2 },
  ])
})

test('only keyword visits participate, in this Profile, until their own visits are deleted', async () => {
  const db = new LibraryDB()
  const origin = 'https://garden.example'
  const template = origin + '/find?q=%s'
  const search = async () =>
    siteVisits(template, await db.search(1, { profileId: 'a', keywordOrigin: origin }))
  const page = (term: string) => ({ url: template.replace('%s', term), title: 'Plants' })
  try {
    db.visit('a', page('lavender'), true, 1, 'keyword_generated')
    db.visit('a', page('lilac'), true, 5, 'keyword')
    db.visit('a', page('lavender'), true, 7, 'keyword')
    db.visit('a', page('lemon'), true, 8, 'link')
    db.visit('a', page('other'), true, 9, 'form_submit')
    db.visit('b', page('leek'), true, 10, 'keyword')
    db.visit('a', { url: 'https://other.example/find?q=away', title: 'Outside' }, true, 11, 'keyword')
    assert.deepEqual(await search(), [
      { term: 'lavender', title: 'Plants', last: 7, count: 2 },
      { term: 'lilac', title: 'Plants', last: 5, count: 1 },
    ])
    db.removeHistory('a', undefined, 5)
    assert.deepEqual(await search(), [{ term: 'lavender', title: 'Plants', last: 1, count: 1 }])
    db.removeHistory('a', page('lavender').url)
    assert.deepEqual(await search(), [])
  } finally {
    db.close()
  }
})

test('scoped rows match both Arc recordings, retain the literal on deletion and never cross into ChatGPT or Incognito', () => {
  const data = createWorkspace()
  const site = data.profiles[0].searches.find((s) => s.name === 'GitHub')!
  const siteVisits: SiteVisit[] = [
    { term: 'swift', title: 'Repository search results · GitHub', last: 100, count: 1 },
    { term: 'swi', title: 'Earlier', last: 90, count: 3 },
    { term: 'not a prefix', title: 'Other', last: 80, count: 5 },
  ]
  const base = {
    data,
    space: data.spaces[0],
    mode: 'new' as const,
    site,
    siteVisits,
    actionsOnly: false,
    recent: [],
    suggestions: [],
    history: [],
  }
  const list = (input: string, complete = true) =>
    matches({ ...base, input, complete }).map((row) => row.title)
  assert.deepEqual(list(''), ['Repository search results · GitHub'])
  assert.equal(resultPreview(matches({ ...base, input: '' })[0]), 'swift')
  assert.deepEqual(list('s'), ['swi', 'swift', 's'])
  assert.deepEqual(list('sw'), ['swift', 'swi', 'sw'])
  assert.deepEqual(list('swi'), ['swi', 'swift'])
  assert.deepEqual(list('swif'), ['swift', 'swif'])
  assert.deepEqual(list('swift'), ['swift'])
  assert.deepEqual(list('Swi'), ['Swi', 'swift'])
  assert.deepEqual(list('s', false), ['s', 'swi', 'swift'])
  assert.deepEqual(list('ft'), ['ft'])
  assert.deepEqual(
    matches({ ...base, input: 's', windowMode: 'incognito' }).map((r) => r.title),
    ['s'],
  )
  assert.deepEqual(
    matches({ ...base, input: 's', site: chatSite }).map((r) => r.title),
    ['s'],
  )
})

test('only successful default searches under the current template and Profile supply past search terms', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const template = 'https://index.example/f?q=%s'
  const page = (term: string) => ({ title: 'Catalog', url: template.replace('%s', term) })
  const find = async (query: string, provider = template) =>
    (await db.commandPages(1, 'me', query, provider)).searches?.visits
  db.visit('me', page('violet+hill'), true, 1, 'generated')
  db.visit('me', page('Violet%20Hill'), true, 7, 'generated')
  db.visit('me', page('violet+flame'), true, 8, 'generated')
  db.visit('me', page('violet+garden'), true, 9, 'typed')
  db.visit('me', page('violet+lane'), true, 10, 'keyword')
  db.visit('me', page('violet+leaf'), true, 11, 'link')
  db.visit('me', page('violet+lilies'), true, 12, 'generated', true)
  db.visit('me', page('violet+fields'), true, 13, 'form_submit')
  db.visit('other', page('violet+letter'), true, 14, 'generated')
  db.visit('me', page('violet+extra&token=sample'), true, 15, 'generated')
  db.visit('me', page('b%C3%BCcher'), true, 16, 'generated')
  for (const q of ['', 'hill', 'violin', 'violet garden']) assert.equal(await find(q), undefined)
  assert.deepEqual(
    (await find('bu\u0308c'))?.map((r) => r.term),
    ['bücher'],
  )
  assert.deepEqual(
    (await find('ViOlEt'))?.map((r) => r.term),
    ['violet flame', 'Violet Hill'],
  )
  assert.equal(await find('vio', 'https://index.example/g?q=%s'), undefined)
  assert.equal(await find('vio', 'https://other.example/f?q=%s'), undefined)
  assert.equal(await find('vio', 'https://%s.example/'), undefined)
  db.removeHistory('me', page('violet+flame').url)
  assert.deepEqual(
    (await find('vio'))?.map((r) => r.term),
    ['Violet Hill'],
  )
  db.removeHistory('me')
  assert.equal(await find('vio'), undefined)
})

test('prior searches are local suggestions below the literal, deduplicated and scoped to the current engine', () => {
  const data = createWorkspace()
  data.profiles[0].engine = 'Google'
  const template = 'https://www.google.com/search?q=%s'
  const term = 'bonsai pots'
  const url = template.replace('%s', 'bonsai+pots')
  const base = {
    data,
    space: data.spaces[0],
    mode: 'new' as const,
    input: 'bonsai',
    actionsOnly: false,
    recent: [],
    searches: { template, visits: [{ term, urls: [url] }] },
    suggestions: ['Bonsai pots', 'bonsai trees'],
    history: [{ title: 'Other name', url, visits: 20, lastVisit: 10 }],
  }
  const compact = matches(base)
  assert.deepEqual(
    compact.slice(0, 3).map((row) => row.title),
    ['bonsai', term, 'bonsai trees'],
  )
  assert.equal(
    compact.filter((row) => row.kind === 'search' && row.title.toLowerCase() === term).length,
    1,
  )
  assert.equal(
    compact.some((r) => r.kind === 'history' && r.url === url),
    false,
  )
  const past = compact[1]
  assert.ok(past.kind === 'search')
  assert.equal(past.previousURLs?.[0], url)
  assert.equal(past.url, template.replace('%s', 'bonsai%20pots'))
  assert.equal(resultPreview(past), term)
  const exact = matches({ ...base, input: term, suggestions: [] })
  assert.equal(exact.filter((row) => row.title === term).length, 1)
  assert.ok(exact[0].kind === 'search' && exact[0].previousURLs?.[0] === url)
  for (const windowMode of ['incognito', 'little'] as const) {
    const rows = matches({ ...base, windowMode, suggestions: [] })
    assert.equal(
      rows.some((r) => r.kind === 'search' && r.previousURLs?.[0]),
      false,
    )
  }
  data.profiles[0].engine = 'DuckDuckGo'
  assert.equal(
    matches({ ...base, suggestions: [] }).some((r) => r.kind === 'search' && r.previousURLs?.[0]),
    false,
  )
})

test('deleting a previous search removes equivalent queries together and preserves other ways of visiting the same URL', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const template = 'https://catalog.test/?q=%s'
  const pages = ['first+edition', 'first%20edition'].map((term) => ({
    title: 'Catalog',
    url: template.replace('%s', term),
  }))
  db.visit('a', pages[0], true, 8, 'link')
  db.visit('a', pages[1], true, 9, 'generated')
  db.visit('a', pages[0], true, 10, 'generated')
  db.visit('a', pages[0], true, 11, 'generated')
  db.visit('b', pages[1], true, 12, 'generated')
  const recent = async (p: string) => (await db.commandPages(1, p, 'first', template)).searches
  const rows = (await recent('a'))!.visits
  assert.deepEqual(rows, [{ term: 'first edition', urls: pages.map((h) => h.url) }])
  db.visits.forget(
    'a',
    rows[0].urls.map((url) => ({ url, firstVisit: 0, lastVisit: Number.MAX_SAFE_INTEGER })),
    true,
  )
  assert.equal(await recent('a'), undefined)
  assert.equal((await recent('b'))!.visits[0].term, 'first edition')
  assert.deepEqual(
    db.history('a').map(({ url, lastVisit, visits }) => [url, lastVisit, visits]),
    [[pages[0].url, 8, 1]],
  )
})

test('Google recalls only the submitted term in a Chromium default-engine address', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const template = 'https://www.google.com/search?q=%s'
  const page = (suffix: string) => ({ title: 'Search', url: template.replace('%s', suffix) })
  const find = async (engine = template) =>
    (await db.commandPages(1, 'me', 'lyre', engine)).searches?.visits
  const source = '&sourceid=chrome&ie=UTF-8'
  const old = page('lyre+birds&oq=lyreb&gs_lcrp=AB-cd_123%3D' + source)
  const plain = page('lyre%20birds')
  db.visit('me', old, true, 1, 'generated')
  db.visit('me', plain, true, 2, 'generated')
  db.visit('me', page('lyre+link' + source), true, 3, 'link')
  db.visit('me', page('lyre+keyboard' + source), true, 4, 'keyword')
  db.visit('me', page('lyre+failed' + source), true, 5, 'generated', true)
  let stamp = 10
  for (const suffix of [
    '&oq=other',
    '&sourceid=unknown&ie=UTF-8',
    '&private=yes' + source,
    '&q=other' + source,
    '&hl=fr&hl=de' + source,
    '&oq=cat#' + source,
    '&gs_lcrp=bird?' + source,
    '&gs_lcrp=bird%0D' + source,
    '&hl=xx%AG' + source,
    source + '&original=extra',
    source + '#different',
    '&sourceid=chrome&ie=Shift_JIS',
    '&sourceid=chrome&ie=UTF-8&ie=UTF-8',
  ])
    db.visit('me', page('lyre+' + stamp + suffix), true, stamp++, 'generated')
  assert.deepEqual(await find(), [{ term: 'lyre birds', urls: [plain.url, old.url] }])
  assert.equal(await find('https://www.bing.com/search?q=%s'), undefined)
  assert.equal((await db.commandPages(1, 'me', 'lyreb', template)).searches, undefined)
  assert.deepEqual(siteVisits(template, [{ ...old, lastVisit: 1, visits: 1 }]), [])
})

test('equivalent searches share counts and exact matches keep the spelling in the field', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  const site = profile.searches.find((s) => s.name === 'GitHub')!
  const visits = siteVisits(
    site.template,
    ['cafe\u0301 garden', 'CAFÉ GARDEN', 'cafe garden', 'κόσμος', 'κόσμοσ', 'İstanbul'].map(
      (term, i) => ({
        url: searchURL(term, profile, site)!,
        title: term,
        lastVisit: 10 - i,
        visits: 1,
      }),
    ),
  )
  assert.deepEqual(
    visits.map((v) => [v.term, v.count]),
    [
      ['cafe\u0301 garden', 2],
      ['cafe garden', 1],
      ['κόσμος', 2],
      ['İstanbul', 1],
    ],
  )
  const list = (input: string) =>
    matches({
      data,
      space: data.spaces[0],
      mode: 'new',
      site,
      input,
      siteVisits: visits,
      actionsOnly: false,
      recent: [],
      suggestions: [],
      history: [],
    })
  assert.deepEqual(
    list('CAFÉ').map((r) => r.title),
    ['cafe\u0301 garden', 'CAFÉ'],
  )
  assert.deepEqual(
    list('cafe').map((r) => r.title),
    ['cafe garden', 'cafe'],
  )
  const exact = list('Café garden')
  assert.deepEqual(
    exact.map((r) => r.title),
    ['Café garden'],
  )
  assert.ok(exact[0].kind === 'search' && exact[0].url === searchURL('Café garden', profile, site))
  // Lowercasing the first character produces two code points. Matching
  // only the first must not silently run a search the field cannot show.
  assert.equal(list('i')[0].title, 'i')
})

test('the selected suffix starts after the same spelling in either Unicode encoding', () => {
  for (const word of ['Café', 'Ứng', '서울', 'Ångström', '🏡 Ἀθήνα']) {
    for (const form of ['NFD', 'NFC']) {
      const prefix = word.normalize(form)
      const stored = word.toLowerCase().normalize(form === 'NFC' ? 'NFD' : 'NFC')
      assert.equal(siteCompletion(prefix, stored + ' Perú'), ' Perú')
      assert.equal(siteCompletion(prefix, stored), '')
    }
  }
  assert.equal(siteCompletion('κόσμος', 'ΚΌΣΜΟΣ!'), '!')
  assert.equal(siteCompletion('i', 'İstanbul'), '')
  assert.equal(siteCompletion('i\u0307', 'İstanbul'), 'stanbul')
  assert.equal(siteCompletion('Cafe', 'Café lounge'), '')
})
