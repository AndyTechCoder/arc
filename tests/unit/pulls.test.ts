import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import {
  createWorkspace,
  makeFolder,
  tabById,
  openTab,
  selectTab,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  feedKey,
  parsePull,
  parseSearch,
  readChecks,
  readDetails,
  readReviews,
  incompleteChecks,
  searches,
  syncPulls,
  uniquePulls,
  validFeed,
} from '../../src/shared/pulls'
const feed = {
  login: 'Rome-Travel',
  repo: 'rome-travel/guides',
  authors: true,
  reviews: true,
  team: 'rome-travel/design',
}
const key = feedKey(feed)
const row = (n: number) => ({
  html_url: 'https://github.com/Rome-Travel/Guides/pull/' + n,
  title: 'Travel guide ' + n,
  updated_at: '2026-01-0' + n + 'T10:00:00Z',
  user: { login: 'rome-travel' },
  state: 'open',
  comments: n,
  pull_request: {},
})
const list = parseSearch({ items: [row(1), row(2), row(3)] }, false, feed)

test('live folders can only query GitHub public pull request searches with plain account and scope fields', () => {
  assert.ok(validFeed(feed))
  assert.deepEqual(
    searches(feed).map((s) => new URL(s.url).searchParams.get('q')),
    [
      'is:pr is:open author:Rome-Travel repo:rome-travel/guides',
      'is:pr is:open review-requested:Rome-Travel repo:rome-travel/guides',
      'is:pr is:open team-review-requested:rome-travel/design repo:rome-travel/guides',
    ],
  )
  for (const repo of ['../a', 'org/repo is:closed', 'app/x///', 'a/../b', 'org/..', 'not valid/x'])
    assert.equal(searches({ ...feed, repo }).length, 0)
  for (const login of ['', '-user', 'a--b', 'alice OR is:private', 'bob/ada'])
    assert.equal(searches({ ...feed, login }).length, 0)
  assert.equal(parsePull('https://github.com.test/u/r/pull/1'), undefined)
  assert.equal(parsePull('https://github.com@evil.example/u/r/pull/1'), undefined)
  assert.equal(parsePull('https://evil@github.com/u/r/pull/1'), undefined)
  assert.equal(parsePull('https://github.com/u/r/pull/1/files?x')?.url, 'https://github.com/u/r/pull/1')
  assert.throws(() => parseSearch({ incomplete_results: true, items: [] }, false, feed))
  assert.deepEqual(
    parseSearch(
      {
        items: [
          { ...row(1), html_url: 'https://other.example/a/b/pull/1' },
          { ...row(2), state: 'closed' },
        ],
      },
      true,
      feed,
    ),
    [],
  )
})

test('review requests merge into one ordered live list with safe check identifiers', () => {
  const combined = uniquePulls([...list, ...parseSearch({ items: [row(2)] }, true, feed)])
  assert.deepEqual(
    combined.map((i) => [i.number, i.review]),
    [
      [3, false],
      [2, true],
      [1, false],
    ],
  )
  assert.deepEqual(
    readChecks({
      check_runs: [
        { name: 'Unit', status: 'completed', conclusion: 'failure', id: '../path' },
        { name: 'Style', status: 'completed', conclusion: 'skipped', id: 432 },
      ],
    }),
    [
      { name: 'Unit', result: 'failure', run: undefined },
      { name: 'Style', result: 'success', run: 432 },
    ],
  )
})

test('refreshes protect live forms, renamed pins, and manual children, and reject stale results', () => {
  const initial = createWorkspace()
  const spaceId = initial.lastSpaceId
  const folderId = makeFolder(initial, { spaceId, zone: 'pinned' }, 'Pull Requests')!
  const group = initial.items[folderId]
  if (group.kind !== 'folder') throw Error()
  group.github = feed
  const manual = openTab(initial, 'https://example.org/', { spaceId, folderId, zone: 'pinned' })
  const data = produce(initial, (d) => {
    syncPulls(d, folderId, key, list)
  })
  const folder = data.items[folderId]
  if (folder.kind !== 'folder') throw Error()
  const [first, second, third, other] = folder.children
  assert.equal(other, manual.id)
  assert.ok(tabById(data, first)?.sleeping)
  const repeat = produce(data, (d) => {
    syncPulls(d, folderId, key, list)
  })
  assert.equal(repeat, data)
  const next = produce(data, (d) => {
    selectTab(d, first, spaceId)
    const tab = tabById(d, first)!
    tab.pages[0].url = 'https://example.com/form'
    tabById(d, second)!.name = 'Custom label'
    assert.equal(syncPulls(d, folderId, 'other key', []), false)
    assert.equal(syncPulls(d, folderId, key, []), true)
  })
  assert.equal(next.items[third], undefined)
  assert.equal(tabById(next, second)?.name, 'Custom label')
  assert.equal(tabById(next, first)?.pages[0].url, 'https://example.com/form')
  assert.equal(tabById(next, first)?.pull, undefined)
  assert.ok(next.items[manual.id])
  validateWorkspace(next)
})

test('pull previews preserve the latest decision through comments, new requests and dismissals', () => {
  const base = {
    state: 'open',
    head: { sha: 'a'.repeat(40) },
    comments: 2,
    review_comments: 7,
    mergeable: false,
    requested_reviewers: [{ login: 'Ada' }, { login: 'bad/name' }],
    requested_teams: [{ slug: 'maps' }],
  }
  const current = readDetails(base)!.details
  assert.equal(current.comments, 9)
  assert.equal(current.conflicts, true)
  assert.deepEqual(current.reviews, [
    { name: 'Ada', state: 'requested' },
    { name: 'team/maps', state: 'requested' },
  ])
  const review = (login: string, state: string, id: number | string) => ({
    user: { login },
    state,
    id,
    body: 'not part of the summary',
    html_url: 'https://example.com/',
  })
  const records = [
    review('alex', 'COMMENTED', 1),
    review('Ada', 'APPROVED', 2),
    review('Alex', 'APPROVED', 3),
    review('ALEX', 'COMMENTED', 4),
    review('Sylvia', 'CHANGES_REQUESTED', 5),
    review('Sylvia', 'DISMISSED', 6),
    review('Mo', 'APPROVED', 7),
    review('Mo', 'CHANGES_REQUESTED', 8),
    review('rob[bot]', 'COMMENTED', '/other'),
    review('unknown', 'PENDING', 9),
    review('../', 'APPROVED', 10),
  ]
  assert.deepEqual(readReviews(records, current.reviews), [
    { name: 'Mo', state: 'changes', id: 8 },
    ...current.reviews,
    { name: 'Alex', state: 'approved', id: 3 },
    { name: 'rob[bot]', state: 'commented', id: undefined },
  ])
  assert.deepEqual(readReviews(undefined, current.reviews), current.reviews)
  assert.deepEqual(readReviews(Array(101).fill(records[1])), [])
  const merged = readDetails({ ...base, state: 'closed', merged: true })!.details
  assert.equal(merged.state, 'merged')
  assert.equal(merged.conflicts, false)
  assert.deepEqual(merged.reviews, [])
})

test('a partial checks response cannot show an all-passed status', () => {
  assert.equal(incompleteChecks({ check_runs: [], total_count: 1 }), true)
  assert.equal(incompleteChecks({ check_runs: Array(100).fill({}), total_count: 106 }), true)
  assert.equal(incompleteChecks({ check_runs: Array(101).fill({}) }), true)
  assert.equal(incompleteChecks({ check_runs: [{}], total_count: 1 }), false)
  assert.equal(incompleteChecks(undefined), false)
  assert.deepEqual(readChecks({ check_runs: [{ status: 'queued' }] }), [
    { name: 'Unnamed check', run: undefined, result: 'waiting' },
  ])
})
