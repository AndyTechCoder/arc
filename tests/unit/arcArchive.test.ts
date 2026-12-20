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
