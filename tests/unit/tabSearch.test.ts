import test from 'node:test'
import assert from 'node:assert/strict'
import { freeze, produce } from 'immer'
import { prepareTabSearch, tabIndex } from '../../src/shared/tabSearch'
import { recordSwitch, switchWeights, type TabActivity } from '../../src/shared/tabActivity'
import { matches, resultKey, TabScores } from '../../src/shared/ranking'
import {
  createWorkspace,
  makeFolder,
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

test('late suggestions reuse text comparisons without losing a choice, pane or changed title', () => {
  let data = createWorkspace()
  const space = data.spaces[0]
  for (let i = 0; i < 500; i++) {
    const tab = tabFor(pageFor('https://example.test/reading/' + i, 'Notes ' + i))
    if (i % 3 === 0) tab.name = 'Notebook ' + i
    if (i % 5 === 0) {
      tab.pages.push(pageFor('https://example.test/pane/' + i, 'Secondary ' + i))
      tab.weights = [0.5, 0.5]
    }
    space.today.push(tab.id)
    data.items[tab.id] = tab
  }
  freeze(data, true)
  const comparisons = new TabScores()
  for (const input of ['Note', 'Secondary', 'notebook', 'Notes 490', 'Sec 95', '1', 'Notes', '']) {
    for (const mode of ['new', 'split', 'location'] as const) {
      for (const loaded of [false, true]) {
        const choice = loaded ? 'https://example.test/reading/490' : undefined
        const options = {
          data,
          space: data.spaces[0],
          currentId: space.today[loaded ? 1 : 0],
          input,
          mode,
          actionsOnly: false,
          recent: space.today.slice(280, 300),
          history: loaded
            ? [{ url: 'https://example.test/pane/95', title: 'Secondary 95', visits: 2, lastVisit: 200 }]
            : [],
          memory: { choice, usage: {} },
          suggestions: loaded ? ['Notebook 123', 'More ' + input] : [],
        }
        assert.deepEqual(matches({ ...options, comparisons }), matches(options))
      }
    }
    data = produce(data, (d) => {
      const tab = d.items[space.today[1]]
      if (tab.kind === 'tab') tab.name = input + ' just edited'
    })
  }
})

test('recently selected tabs break text ties without changing the order for an empty field or a previous choice', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const [a, b] = ['a', 'b'].map((key) => {
    const tab = tabFor(pageFor('https://tour.test/' + key, 'Travel map ' + key))
    data.items[tab.id] = tab
    space.today.push(tab.id)
    return tab
  })
  const activity: TabActivity[] = []
  recordSwitch(activity, space.profileId, a.id, 1)
  recordSwitch(activity, space.profileId, b.id, 180_000)
  const find = (input: string, weights: Map<string, number>, choice?: string) =>
    matches({
      data,
      space,
      input,
      mode: 'new',
      history: [],
      actionsOnly: false,
      recent: [a.id, b.id],
      switchWeights: weights,
      suggestions: [],
      memory: { choice, usage: {} },
    })
      .filter((r) => r.kind === 'tab' && (r.id === a.id || r.id === b.id))
      .map(resultKey)
  const weights = switchWeights(activity, space.profileId, 180_000)
  const urls = [a.pages[0].url, b.pages[0].url]
  assert.deepEqual(find('Travel', weights), urls.toReversed())
  assert.deepEqual(find('Travel', switchWeights(activity, 'other', 180_000)), urls)
  assert.deepEqual(find('Travel', weights, urls[0]), urls)
  assert.deepEqual(find('', weights), urls)
  assert.deepEqual(find('invented', weights), [])
  for (let i = 0; i < 20; i++) recordSwitch(activity, space.profileId, a.id, 180_000 + i)
  assert.equal(activity.length, 2)
  assert.equal(activity[0].times.length, 10)
  assert.deepEqual(find('Travel', switchWeights(activity, space.profileId, 180_020)), urls)
  for (let i = 0; i < 80; i++) recordSwitch(activity, space.profileId, String(i), 200_001 + i)
  assert.equal(activity.length, 80)
  assert.equal(switchWeights(activity, space.profileId, 200_100).has(a.id), false)
})

test('the idle folder index follows renamed parents and preserves slash characters in the leaf name', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'pinned' } as const
  const parent = makeFolder(data, pos, 'Café')!
  const leaf = makeFolder(data, { ...pos, folderId: parent }, 'Plans / Events')!
  freeze(data, true)
  for (const _ of prepareTabSearch(data, space.profileId)) {
    /* idle slices */
  }
  const find = (next: Workspace, input: string) =>
    matches({
      data: next,
      space: next.spaces[0],
      currentId: space.activeId!,
      input,
      mode: 'new',
      history: [],
      recent: [],
      suggestions: [],
      actionsOnly: false,
    }).filter((r) => r.kind === 'folder' && r.pin)
  assert.equal(find(data, 'pin to cafe events')[0]?.title, 'Pin to Personal / Café / Plans / Events')
  const after = produce(data, (d) => {
    const folder = d.items[parent]
    if (folder.kind === 'folder') folder.name = 'Garden'
  })
  assert.equal(find(after, 'pin to cafe events').length, 0)
  assert.deepEqual(find(after, 'pin to garden events'), [
    {
      kind: 'folder',
      pin: true,
      id: leaf,
      spaceId: space.id,
      title: 'Pin to Personal / Garden / Plans / Events',
      folderName: 'Plans / Events',
      trailing: undefined,
    },
  ])
  assert.equal(find(data, 'pin to cafe events').length, 1)
})
