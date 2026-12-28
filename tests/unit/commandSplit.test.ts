import test from 'node:test'
import assert from 'node:assert/strict'
import { combine, createWorkspace, makeFolder, newProfile, openTab } from '../../src/shared/workspace'
import { matches, resultKey, resultPreview, type ResultMode } from '../../src/shared/ranking'

function example() {
  const data = createWorkspace()
  const [first, work] = data.spaces
  const root = { zone: 'pinned' as const, spaceId: work.id }
  const pos = { ...root, folderId: makeFolder(data, root, 'Reading')! }
  const tab = openTab(data, 'https://fern.example/old', pos, 'Library of Ferns')
  const other = openTab(data, 'https://oak.example/current', pos, 'Library of Oaks')
  const join = () => ({ surface: 'row' as const, kind: 'insert' as const, index: tab.pages.length })
  assert.ok(combine(data, tab.id, other.id, 'horizontal', false, work.id, join()))
  const row = tab.pages[0]
  const results = (input: string, space = first, mode: ResultMode = 'new', choice?: string) =>
    matches({
      data,
      space,
      input,
      mode,
      currentId: space.activeId ?? undefined,
      actionsOnly: false,
      history: [{ url: row.url, title: row.title, visits: 2, lastVisit: 10 }],
      suggestions: [],
      recent: [tab.id],
      memory: { usage: {}, choice },
    })
  return { data, first, work, pos, tab, join, row, results }
}

test('switch results identify each pane and its Space, even for a sleeping, renamed split', () => {
  const { tab, work, row, results } = example()
  tab.name = 'Botany'
  tab.sleeping = true
  tab.icon = '🍀'
  const first = results('Library of Ferns')
  assert.equal(first[0].kind, 'tab')
  assert.equal(first[0].page, row)
  assert.equal(first[0].title, row.title)
  assert.equal(first[0].subtitle, work.name)
  assert.equal(first[0].trailing, 'Switch to Split View')
  assert.equal(first[0].icon, undefined)
  assert.equal(first[0].spaceId, work.id)
  assert.equal(resultPreview(first[0]), 'fern.example/old')
  assert.equal(resultKey(first[0]), row.url)
  assert.ok(!first.some((r) => r.kind === 'history'))
  assert.equal(results(row.url)[0].kind, 'tab')
  const renamed = results('botany')[0]
  assert.equal(renamed.kind, 'tab')
  assert.equal(renamed.title, 'Botany')
  assert.equal(renamed.icon, '🍀')
  assert.equal(results('library of').filter((r) => r.kind === 'tab').length, 2)
  assert.equal(results('').filter((r) => r.kind === 'tab' && r.id === tab.id).length, 1)
  assert.equal(resultKey(results('library of', work)[0]), row.url)
  assert.ok(!results('oak', work).some((r) => r.kind === 'tab' && r.id === tab.id))
  assert.ok(!results('', work).some((r) => r.kind === 'tab' && r.id === tab.id))
})

test('split choices follow the exact pane and stay in the current Profile', () => {
  const { data, tab, work, first, results } = example()
  const preferred = tab.pages[1]
  assert.equal(resultKey(results('library of', first, 'new', preferred.url)[0]), preferred.url)
  const hidden = newProfile('Private')
  data.profiles.push(hidden)
  work.profileId = hidden.id
  assert.ok(
    !results('library of', first, 'new', preferred.url).some((r) => r.kind === 'tab' && r.id === tab.id),
  )
})

test('Add to Split excludes the active split and rows that cannot fit', () => {
  const { data, work, pos, tab, join, results } = example()
  const input = 'https://fern.example/old'
  const candidates = () =>
    results(input, work, 'vertical').filter((r) => r.kind === 'tab' && r.id === tab.id)
  assert.equal(candidates().length, 0)
  const target = openTab(data, 'https://pine.example/', pos, 'Pine')
  assert.equal(candidates()[0].trailing, 'Add to Split')
  const single = openTab(data, 'https://grass.example/', pos, 'Grass')
  work.activeId = target.id
  for (const mode of ['split', 'vertical'] as const) {
    for (const input of ['', 'grass']) {
      const row = results(input, work, mode).find((r) => r.kind === 'tab' && r.id === single.id)
      assert.equal(row?.trailing, 'Switch to Tab')
    }
  }
  for (const name of ['cedar', 'hazel']) {
    const next = openTab(data, 'https://' + name + '.example/', pos, name)
    assert.ok(combine(data, tab.id, next.id, 'horizontal', false, work.id, join()))
    work.activeId = target.id
    assert.equal(candidates().length, name === 'cedar' ? 1 : 0)
  }
  assert.equal(results(input, work, 'new')[0].kind, 'tab')
})

test('the opening address row uses the active pane but describes the full split in display order', () => {
  const { data, work: space, tab } = example()
  const [left, right] = tab.pages
  tab.activePage = right.id
  const visit = { url: 'https://elm.test/chapter', title: 'Elm', visits: 2, lastVisit: 2026 }
  const args = {
    data,
    space,
    input: '',
    mode: 'location' as const,
    openingPage: right.id,
    currentId: tab.id,
    actionsOnly: false,
    suggestions: [],
    recent: [tab.id],
    history: [{ ...visit, url: right.url }, { ...visit, url: left.url }, visit],
  }
  const rows = matches(args)
  const first = rows[0]
  assert.ok(first.kind === 'address')
  assert.deepEqual(first.currentTitles, ['Library of Ferns', 'Library of Oaks'])
  assert.equal(first.trailing, undefined)
  assert.equal(resultKey(first), right.url)
  assert.equal(resultPreview(first), right.url)
  assert.equal(rows.filter((row) => [left.url, right.url].includes(resultKey(row))).length, 1)
  const elm = rows.find((row) => resultKey(row) === visit.url)!
  assert.equal(elm.kind, 'history')
  assert.equal(elm.title, 'Elm')
  assert.equal(rows.length, 5)
  tab.name = 'Botany'
  const renamed = matches(args)[0]
  assert.equal(renamed.title, 'Botany')
  assert.equal(resultPreview(renamed), right.url)
  tab.activePage = left.id
  assert.ok(!matches(args).some((row) => row.kind === 'address' && row.currentTitles))
})

test('the starter list fills unused places after the current address, existing tabs and history', () => {
  const data = createWorkspace('blank')
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'today' as const }
  const args = {
    data,
    space,
    mode: 'new' as const,
    actionsOnly: false,
    input: '',
    suggestions: [],
    history: [],
    recent: [],
  }
  const defaults = matches(args)
  assert.deepEqual(
    defaults.map((row) => row.title),
    [
      'Contact the Team',
      'The Browser Company',
      'Air Traffic Control',
      'Tips for Organizing',
      'Help Center',
    ],
  )
  assert.equal(defaults[1].subtitle, 'youtube.com/c/thebrowsercompany')
  assert.equal(defaults[2].subtitle, 'resources.arc.net/…stinct-browsing-areas')
  assert.equal(defaults[3].subtitle, 'resources.arc.net/…5255982103-features')
  assert.ok(!defaults.some((row) => row.kind === 'history'))
  const youtube = openTab(data, resultKey(defaults[1]), pos, 'Video')
  const active = openTab(data, 'https://reader.example/?q=page#1', pos, 'Book')
  const args2 = {
    ...args,
    mode: 'location' as const,
    openingPage: active.pages[0].id,
    currentId: active.id,
    recent: [active.id, youtube.id],
    history: [{ url: 'https://elm.test/read', title: 'Elm', visits: 1, lastVisit: 100 }],
  }
  assert.deepEqual(
    matches(args2).map((row) => row.title),
    ['Book', 'Video', 'Elm', 'Contact the Team', 'Air Traffic Control'],
  )
  assert.deepEqual(
    matches({ ...args2, input: 'https://reader.example/?q=pag' }).map((row) => row.title),
    ['https://reader.example/?q=pag'],
  )
})
