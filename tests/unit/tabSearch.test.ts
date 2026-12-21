import test from 'node:test'
import assert from 'node:assert/strict'
import { freeze, produce } from 'immer'
import { prepareTabSearch, tabIndex } from '../../src/shared/tabSearch'
import { matches, resultKey } from '../../src/shared/ranking'
import {
  createWorkspace,
  newProfile,
  newSpace,
  openTab,
  pageFor,
  tabFor,
} from '../../src/shared/workspace'
import type { HistoryEntry, Workspace } from '../../src/shared/types'

function run(data: Workspace, input: string, history: HistoryEntry[] = [], choice?: string) {
  return matches({
    data,
    space: data.spaces[0],
    mode: 'new',
    input,
    history,
    actionsOnly: false,
    recent: [],
    suggestions: [],
    memory: { choice, usage: {} },
  })
}
test('searching during a partial build finishes the selected Profile and refreshes edited rows', () => {
  const data = createWorkspace()
  const personal = data.spaces[0]
  const extra = newProfile('Other')
  data.profiles.push(extra)
  const privateSpace = newSpace('Personal 2', extra.id)
  data.spaces.push(privateSpace)
  const hidden = openTab(
    data,
    'https://private.example/',
    { spaceId: privateSpace.id, zone: 'today' },
    'Late edit',
  )
  for (let i = 0; i < 2000; i++) {
    const tab = tabFor(pageFor('https://reading.test/book/' + i, 'Cambridge ' + i))
    data.items[tab.id] = tab
    personal.today.push(tab.id)
  }
  freeze(data, true)
  const idle = prepareTabSearch(data, personal.profileId)
  assert.equal(idle.next().done, false)
  const id = personal.today.at(-1)!
  const query = run(data, 'cambridge 1999')
  assert.equal(resultKey(query[0]), 'https://reading.test/book/1999')
  while (!idle.next().done) {
    /* finish background preparation */
  }
  assert.deepEqual(run(data, 'cambridge 1999'), query)
  const next = produce(data, (s) => {
    const item = s.items[id]
    if (item.kind === 'tab') {
      item.pages[0].title = 'Late edit'
      item.pages[0].url = 'https://reading.test/new'
    }
  })
  const before = tabIndex(data, personal)
  const after = tabIndex(next, next.spaces[0])
  assert.equal(before.rows[1], after.rows[1])
  assert.notEqual(before.rows.at(-1), after.rows.at(-1))
  assert.equal(resultKey(run(next, 'Late edit')[0]), 'https://reading.test/new')
  assert.ok(!run(next, 'Late edit').some((row) => row.kind === 'tab' && row.id === hidden.id))
  assert.ok(!run(next, 'cambridge 1999').some((row) => row.kind === 'tab' && row.id === id))
})

test('the tab cutoff preserves equal-score order, remembered picks and history grouping below it', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const dest = { spaceId: space.id, zone: 'today' as const }
  const link = 'https://github.com/org/project/tree/main'
  const saved = openTab(data, link, dest, 'Some pages about Project Z')
  saved.sleeping = true
  const visit = {
    url: 'https://github.com/org/project/tree/other',
    title: 'Some pages about Project Z',
    lastVisit: 200,
    visits: 20,
  }
  for (let i = 0; i < 120; i++) openTab(data, 'https://example.test/' + i, dest, 'Project Z Overview')
  const rows = run(data, 'project z', [visit])
  assert.equal(rows.length, 15)
  assert.equal(resultKey(rows[0]), 'https://example.test/119')
  assert.equal(rows[1].kind, 'search')
  assert.equal(resultKey(rows[14]), 'https://example.test/106')
  assert.equal(resultKey(run(data, 'project z', [visit], link)[0]), link)
  assert.equal(resultKey(run(data, 'project z', [visit], visit.url)[0]), visit.url)
  assert.ok(!run(data, '', [visit]).some((row) => row.kind === 'history'))
  assert.ok(!run(data, '', [{ ...visit, url: link }]).some((row) => row.kind === 'history'))
})

test('a late match from a duplicate-title host can win without using up the other four slots', () => {
  const data = createWorkspace()
  const space = data.spaces[1]
  const pos = { spaceId: space.id, zone: 'today' as const }
  for (let i = 0; i < 36; i++) openTab(data, 'https://figma.com/file/' + i, pos, 'Study ' + (i % 6))
  const rows = run(data, '').filter((r) => r.kind === 'tab')
  assert.equal(rows.length, 5)
  assert.equal(new Set(rows.map((r) => r.title)).size, 5)
  const last = 'https://figma.com/file/0'
  assert.equal(resultKey(run(data, 'Study', [], last)[0]), last)
})
