import test from 'node:test'
import assert from 'node:assert/strict'
import { archiveSourceSummary, readArchivedTabs, mergeArchive } from '../../src/main/arcArchive'
import {
  MAX_ARCHIVE,
  changeProfile,
  createWorkspace,
  newProfile,
  pageFor,
  tabFor,
  validateWorkspace,
  restore,
} from '../../src/shared/workspace'

const id = 'E8B5894B-A397-4343-9C62-E755DE4301BE'
const later = (978307200 + 803_500_000) * 1000
const source = { space: { _0: id } }
const tab = (savedURL: string, archivedAt: number, place: unknown = source) => ({
  reason: 'manual',
  source: place,
  archivedAt,
  sidebarItem: {
    id: 'old-id',
    title: 'A\nnew title',
    customInfo: { iconType: { emoji_v2: { _0: '📙' } } },
    data: {
      tab: {
        savedURL,
        savedTitle: 'Study',
        savedMuteStatus: 'muted',
        javascript: 'bad idea',
        home: { url: 'file:///private/old' },
        favicon: 'https://tracking.invalid/favicon',
      },
    },
  },
})
const read = (...items: unknown[]) => readArchivedTabs(JSON.stringify({ items }), later)
const url = 'https://example.org/illustration'

test('Foundation timestamps, Tab names, symbols and mute state survive without trusting item IDs', () => {
  const plan = read({ ...tab(url, 802000000.125), reason: { auto: {} } }, tab(url, 802000001))
  assert.equal(plan.sources.length, 1)
  assert.equal(plan.skipped, 0)
  assert.deepEqual(archiveSourceSummary(plan.sources[0]), {
    name: 'Space e8b5894b',
    original: id.toLowerCase(),
    count: 2,
    example: 'A new title',
    auto: 1,
    oldest: 1780307200125,
    newest: 1780307201000,
  })
  const data = createWorkspace()
  const first = data.lastSpaceId
  const out = mergeArchive(data, plan, [first])
  assert.equal(out.archive.length, 2)
  assert.deepEqual(
    out.archive.map((t) => t.reason),
    ['closed', 'auto'],
  )
  const { tab: restored } = out.archive[0]
  assert.notEqual(restored.id, 'old-id')
  assert.notEqual(restored.id, out.archive[1].tab.id)
  assert.equal(restored.name, 'A new title')
  assert.equal(restored.icon, '📙')
  const [page] = restored.pages
  assert.equal(page.title, 'Study')
  assert.equal(page.url, url)
  assert.equal(page.muted, true)
  assert.ok(!/bad idea|tracking|private|old-id/.test(JSON.stringify(out.archive)))
  data.archive = out.archive
  assert.equal(restore(data, out.archive[0].id), restored.id)
  validateWorkspace(data)
})

test('only valid closed web pages survive the archive reader', () => {
  const bad = [
    ...[
      'about:blank',
      'blob:https://example.org/1',
      'javascript:close()',
      'file:///home/a',
      'arc://settings',
      'data:text/plain,Hello',
      'https://user:pw@example.org/',
      'https://example.org/\nclear',
    ].map((bad) => tab(bad, 1)),
    tab(url, -1),
    tab(url, 840000000),
    { ...tab(url, 1), archivedAt: '2026' },
    { ...tab(url, 1), reason: 'unrecognized' },
    { ...tab(url, 1), sidebarItem: { data: { list: {} } } },
  ]
  const plan = read(...bad, tab(url, 2))
  assert.equal(plan.skipped, bad.length)
  assert.equal(plan.sources[0].rows.length, 1)
  assert.throws(() => read(...bad))
  assert.throws(() => readArchivedTabs('{"items":[', later))
})

test('same URL at different times stays distinct and repeated imports preserve local rows', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const personal = newProfile('Outdoor')
  data.profiles.push(personal)
  changeProfile(data, b.id, personal.id)
  const plan = read(
    tab(url, 800),
    tab(url, 900),
    tab(url, 900),
    tab(url, 900, { space: { id: 'garden' } }),
    tab(url, 1200, { littleArc: {} }),
    tab(url, 1700, { unknown: {} }),
  )
  const targets = [a.id, b.id, b.id, null]
  assert.throws(() => mergeArchive(data, plan, [a.id]))
  assert.throws(() => mergeArchive(data, plan, [null, null, null, null]))
  assert.throws(() => mergeArchive(data, plan, [a.id, 'disappeared', null, null]))
  const result = mergeArchive(data, plan, targets)
  assert.equal(result.added, 4)
  assert.equal(result.duplicate, 1)
  assert.equal(result.archive[0].reason, 'little')
  assert.deepEqual(
    result.archive.map((item) => item.profileId),
    [personal.id, a.profileId, personal.id, a.profileId],
  )
  data.archive = result.archive
  const repeated = mergeArchive(data, plan, targets)
  assert.equal(repeated.added, 0)
  assert.equal(repeated.duplicate, 5)
  assert.deepEqual(repeated.archive, data.archive)
  assert.equal(repeated.archive[0], data.archive[0])
})

test('when nearly full, import fills only the free places, starting with the newest eligible tabs', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const old = tabFor(pageFor('https://old.example/'))
  data.archive = Array.from({ length: MAX_ARCHIVE - 2 }, (_, i) => ({
    id: 'local-' + i,
    when: later - i,
    profileId: space.profileId,
    tab: old,
    from: { zone: 'today', spaceId: space.id },
    reason: 'closed',
  }))
  const added = mergeArchive(data, read(tab(url, 1), tab(url, 5), tab(url, 3), tab(url, 2)), [space.id])
  assert.equal(added.archive.length, MAX_ARCHIVE)
  assert.equal(added.added, 2)
  assert.equal(added.overflow, 2)
  assert.equal(added.archive[MAX_ARCHIVE - 3], data.archive.at(-1))
  assert.deepEqual(
    added.archive.slice(-2).map((a) => a.when),
    [978307205000, 978307203000],
  )
})

const left = {
  ...tab('https://orchard.example/pears', 510),
  sidebarItem: {
    ...tab('https://orchard.example/pears', 510).sidebarItem,
    id: 'first-pane',
    parentID: 'pair',
  },
}
const right = {
  ...tab('https://garden.example/', 515),
  sidebarItem: {
    id: 'next-pane',
    data: { tab: { _0: { url: 'https://garden.example/', title: 'Garden' } } },
  },
}
const split = {
  reason: { clearTabGroup: {} },
  source,
  archivedAt: 520,
  sidebarItem: {
    id: 'pair',
    title: 'Plants',
    childrenIds: ['first-pane', 'next-pane'],
    data: {
      splitView: {
        _0: {
          layoutOrientation: { vertical: {} },
          focusItemID: 'next-pane',
          itemWidthFactors: ['next-pane', 0.75],
        },
      },
    },
  },
}

test('complete archive splits keep pane order, focus, dates, per-pane icons and geometry as one tab', () => {
  const plan = readArchivedTabs(JSON.stringify({ items: [right, split, left] }), later, (_, id) =>
    id === 'first-pane' ? 'one' : 'two',
  )
  const s = plan.sources[0]
  assert.equal(plan.skipped, 0)
  assert.equal(s.rows.length, 1)
  assert.equal(archiveSourceSummary(s).splits, 1)
  assert.equal(archiveSourceSummary(s).example, 'Plants')
  const data = createWorkspace()
  const target = [data.lastSpaceId]
  const plain = mergeArchive(data, plan, target)
  assert.deepEqual(
    plain.archive[0].tab.pages.map((p) => p.favicon),
    [undefined, undefined],
  )
  data.archive = mergeArchive(data, plan, target, 10, true).archive
  const row = data.archive[0]
  assert.equal(row.reason, 'cleared')
  assert.equal(row.when, (978307200 + 520) * 1000)
  assert.equal(row.tab.axis, 'vertical')
  assert.deepEqual(row.tab.weights, [0.25, 0.75])
  assert.equal(row.tab.activePage, row.tab.pages[1].id)
  assert.deepEqual(
    row.tab.pages.map((p) => p.url),
    ['https://orchard.example/pears', 'https://garden.example/'],
  )
  assert.deepEqual(
    row.tab.pages.map((p) => p.favicon),
    ['one', 'two'],
  )
  assert.deepEqual(
    row.tab.pages.map((p) => p.muted),
    [true, undefined],
  )
  assert.ok(!/first-pane|next-pane|pair|bad idea|tracking|private/.test(JSON.stringify(data.archive)))
  assert.equal(mergeArchive(data, plan, target).duplicate, 1)
  const id = restore(data, row.id)!
  assert.equal(data.items[id].kind, 'tab')
  validateWorkspace(data)
})

test('incomplete or conflicting archive relationships never take away an otherwise valid page', () => {
  for (const bad of [
    [split, left],
    [split, left, right, { ...right, archivedAt: 123 }],
    [split, left, { ...right, source: { space: { id: 'other' } } }],
    [split, right, { ...left, sidebarItem: { ...left.sidebarItem, parentID: 'unrelated' } }],
    [split, left, right, { ...split, sidebarItem: { ...split.sidebarItem, id: 'other' } }],
    [
      left,
      right,
      { ...split, sidebarItem: { ...split.sidebarItem, childrenIds: ['next-pane', 'next-pane'] } },
    ],
    [
      left,
      right,
      { ...split, sidebarItem: { ...split.sidebarItem, childrenIds: ['next-pane', 'pair'] } },
    ],
  ]) {
    const plan = read(...bad)
    const rows = plan.sources.flatMap((s) => s.rows)
    assert.ok(rows.every((page) => !page.split))
    assert.equal(rows.length, bad.filter((row) => Object.hasOwn(row.sidebarItem.data, 'tab')).length)
    assert.equal(rows.length + plan.skipped, bad.length)
  }
})

test('clear reasons and older Space identifiers work without overriding a recorded source', () => {
  const plan = read(
    { ...tab(url, 4), reason: 'clearButton', source: undefined, spaceID_legacy: id },
    { ...tab(url, 3), reason: 'clearTabGroup', source: { space: { spaceID: id } } },
    { ...tab(url, 2), spaceID_legacy: id, source: 'littleArc' },
  )
  assert.deepEqual(
    plan.sources.map((s) => s.rows.length),
    [2, 1],
  )
  assert.equal(plan.sources[0].original, id.toLowerCase())
  const data = createWorkspace()
  const rows = mergeArchive(data, plan, [data.lastSpaceId, data.lastSpaceId]).archive
  assert.deepEqual(
    rows.map((row) => row.reason),
    ['cleared', 'cleared', 'little'],
  )
})

test('an archive in a former Profile cannot suppress an import after the Space changes Profile', () => {
  const data = createWorkspace()
  const selected = newProfile('Changing')
  const target = [data.lastSpaceId]
  data.profiles.push(selected)
  const original = read(tab(url, 500))
  data.archive = mergeArchive(data, original, target).archive
  changeProfile(data, target[0], selected.id)
  const next = mergeArchive(data, original, target)
  assert.equal(next.added, 1)
  assert.equal(next.archive.length, 2)
  assert.notEqual(next.archive[0].profileId, next.archive[1].profileId)
})
