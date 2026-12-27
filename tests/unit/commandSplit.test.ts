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
