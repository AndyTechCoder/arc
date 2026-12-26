import test from 'node:test'
import assert from 'node:assert/strict'
import { LibraryDB } from '../../src/main/storage'
import { siteVisits, type SiteVisit } from '../../src/shared/siteHistory'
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
