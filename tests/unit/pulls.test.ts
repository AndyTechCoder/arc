import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import {
  createWorkspace,
  closeItem,
  restore,
  makeFolder,
  tabById,
  openTab,
  selectTab,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  arcPullFilters,
  createdPull,
  adoptCreatedPull,
  toggleFeedFilter,
  feedKey,
  filterRepository,
  repositoryChoices,
  repositoryNames,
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

test('repository filters are per folder, work offline, and reapply to fresh reviews without extra search terms', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const id = makeFolder(data, { spaceId, zone: 'pinned' }, 'Open PRs')!
  const folder = data.items[id]
  if (folder.kind !== 'folder') throw Error()
  folder.github = { ...feed, repo: undefined }
  const config = feedKey(folder.github)
  const before = searches(folder.github)
  const results = uniquePulls(
    parseSearch(
      { items: [row(1), { ...row(2), html_url: 'https://github.com/me/Album/pull/2' }, row(3)] },
      false,
      folder.github,
    ),
  )
  assert.equal(syncPulls(data, id, config, results), true)
  const middle = folder.children[1]
  assert.deepEqual(repositoryChoices(data, folder), [
    { name: 'me/Album', visible: true },
    { name: 'Rome-Travel/Guides', visible: true },
  ])
  assert.equal(filterRepository(data, id, 'changed', 'repo:hide:me/Album'), false)
  assert.equal(filterRepository(data, id, config, 'repo:hide:not/in-list'), false)
  assert.equal(filterRepository(data, id, config, 'repo:hide:Rome-Travel/Guides'), true)
  assert.deepEqual(folder.children, [middle])
  assert.equal(filterRepository(data, id, config, 'repo:hide:Rome-Travel/Guides'), false)
  assert.equal(folder.filteredPulls?.length, 2)
  assert.deepEqual(before, searches(folder.github))
  assert.deepEqual(data.archive, [])
  const stable = produce(data, (d) => {
    syncPulls(d, id, config, results)
  })
  assert.equal(stable, data)
  const next = structuredClone(data)
  assert.equal(filterRepository(next, id, config, 'repo:show:Rome-Travel/Guides'), true)
  const group = next.items[id]
  if (group.kind !== 'folder') throw Error()
  assert.deepEqual(
    group.children.map((i) => tabById(next, i)?.pull?.number),
    [3, 2, 1],
  )
  assert.equal(group.filteredPulls, undefined)
  assert.equal(group.hiddenRepositories, undefined)
  assert.equal(group.children[1], middle)
  assert.equal(filterRepository(next, id, config, 'repo:hide:Rome-Travel/Guides'), true)
  const fresh = { ...results[2], title: 'New review', review: true }
  assert.equal(syncPulls(next, id, config, [fresh]), true)
  assert.deepEqual(group.children, [])
  assert.equal(filterRepository(next, id, config, 'repo:all'), true)
  assert.equal(group.children.length, 1)
  assert.equal(tabById(next, group.children[0])?.pull?.title, 'New review')
  assert.equal(tabById(next, group.children[0])?.pull?.review, true)
  validateWorkspace(next)
})

test('repository filters preserve the live page, a customized pin and manual children', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const id = makeFolder(data, { spaceId, zone: 'pinned' }, 'PRs')!
  const folder = data.items[id]
  if (folder.kind !== 'folder') throw Error()
  folder.github = feed
  syncPulls(data, id, key, list)
  const [reading, renamed, untouched] = folder.children
  const manual = openTab(data, 'https://example.com', { spaceId, zone: 'pinned', folderId: id })
  selectTab(data, reading, spaceId)
  tabById(data, reading)!.pages[0].url = 'https://example.com/form'
  tabById(data, renamed)!.name = 'On my list'
  assert.equal(filterRepository(data, id, key, 'repo:hide:Rome-Travel/Guides'), true)
  assert.deepEqual(folder.children, [reading, renamed, manual.id])
  assert.equal(tabById(data, reading)!.pages[0].url, 'https://example.com/form')
  assert.equal(tabById(data, renamed)!.name, 'On my list')
  assert.equal(tabById(data, untouched), undefined)
  assert.equal(filterRepository(data, id, key, 'repo:all'), true)
  assert.equal(folder.children.length, 4)
  assert.deepEqual(folder.children.slice(0, 2), [reading, renamed])
  assert.equal(data.spaces[0].activeId, reading)
  assert.deepEqual(
    repositoryNames([
      'Rome/repo',
      'rome/Repo',
      'https://github.com/owner/repo',
      'foo',
      'org/..',
      'owner/REPO?more',
      'me/Repo',
    ]),
    ['me/Repo', 'Rome/repo'],
  )
  validateWorkspace(data)
})

test('a single author query can populate the full hundred most recent Live Folder entries', () => {
  const query = searches({ ...feed, reviews: false })
  assert.equal(query.length, 1)
  assert.equal(new URL(query[0].url).searchParams.get('per_page'), '100')
  const rows = parseSearch(
    {
      items: Array.from({ length: 101 }, (_, i) => ({
        ...row(i + 1),
        updated_at: '2026-01-03T10:00:00Z',
      })),
    },
    false,
    feed,
  )
  assert.equal(rows.length, 100)
  assert.equal(uniquePulls(rows).at(-1)?.number, 100)
})

test('individual exclusions survive repository toggles, and restoring one filter leaves the other intact', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const id = makeFolder(data, { spaceId, zone: 'pinned' }, 'Code Review')!
  const folder = data.items[id]
  if (folder.kind !== 'folder') throw Error()
  folder.github = feed
  folder.hiddenPulls = [list[1].url.toLowerCase()]
  const numbers = () => folder.children.map((i) => tabById(data, i)?.pull?.number)
  assert.ok(syncPulls(data, id, key, list))
  assert.deepEqual(numbers(), [1, 3])
  assert.ok(filterRepository(data, id, key, 'repo:hide:Rome-Travel/Guides'))
  assert.deepEqual(numbers(), [])
  assert.ok(filterRepository(data, id, key, 'repo:all'))
  assert.deepEqual(numbers(), [1, 3])
  assert.ok(filterRepository(data, id, key, 'repo:hide:Rome-Travel/Guides'))
  assert.equal(filterRepository(data, id, 'other', 'repo:restore-pulls'), false)
  assert.ok(filterRepository(data, id, key, 'repo:restore-pulls'))
  assert.deepEqual(numbers(), [])
  assert.equal(filterRepository(data, id, key, 'repo:restore-pulls'), false)
  assert.ok(filterRepository(data, id, key, 'repo:all'))
  assert.deepEqual(numbers(), [1, 2, 3])
  assert.deepEqual(data.archive, [])
  assert.equal(folder.filteredPulls, undefined)
})

test('Live Folder filter choices are independent and team queries require a valid name', () => {
  for (const bad of [false, null, {}, 2.1, -1, 8, '7', Infinity, NaN])
    assert.equal(arcPullFilters(bad), undefined)
  for (let n = 0; n < 8; n++) {
    const modes = arcPullFilters(n)!
    const config = { ...feed, ...modes }
    assert.equal(validFeed(config), n > 0)
    const queries = searches(config).map((q) => new URL(q.url).searchParams.get('q')!)
    assert.equal(
      queries.some((q) => q.includes(' author:')),
      !!(n & 1),
    )
    assert.equal(
      queries.some((q) => q.includes(' review-requested:')),
      !!(n & 2),
    )
    assert.equal(
      queries.some((q) => q.includes(' team-review-requested:')),
      !!(n & 4),
    )
  }
  for (const team of [undefined, 'reviews', 'a/..', 'bad/space here'])
    assert.equal(validFeed({ ...feed, team, teamReviews: true }), false)
  assert.equal(feedKey(feed), feedKey({ ...feed, teamReviews: true }))
  assert.notEqual(feedKey(feed), feedKey({ ...feed, teamReviews: false }))
})

test('native filters leave at least one source and preserve existing team scopes', () => {
  const legacy = { ...feed }
  const reviews = toggleFeedFilter(legacy, 'reviews')
  assert.ok(reviews && reviews !== 'team')
  assert.equal(reviews.reviews, false)
  assert.equal(reviews.teamReviews, true)
  assert.equal(searches(reviews).length, 2)
  const team = toggleFeedFilter(reviews, 'authors')
  assert.ok(team && team !== 'team')
  assert.equal(searches(team).length, 1)
  assert.equal(toggleFeedFilter(team, 'teamReviews'), undefined)
  assert.equal(toggleFeedFilter(team, 'unknown'), undefined)
  assert.equal(toggleFeedFilter({ ...feed, team: undefined }, 'teamReviews'), 'team')
  assert.equal(toggleFeedFilter({ ...feed, team: undefined, authors: false }, 'reviews'), undefined)
  assert.deepEqual(legacy, feed)
})

test('unread pull requests stay hidden after removal and reappear on restore without a fetch', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Reviews')!
  const group = data.items[folderId]
  assert.ok(group.kind === 'folder')
  group.github = feed
  assert.ok(syncPulls(data, folderId, key, list))
  const [first, second, third] = group.children
  assert.equal(tabById(data, second)?.unread, true)
  selectTab(data, second, spaceId)
  assert.equal(tabById(data, second)?.unread, undefined)
  closeItem(data, second, spaceId)
  assert.equal(group.hiddenPulls, undefined)
  closeItem(data, second, spaceId, 'removed')
  assert.deepEqual(group.hiddenPulls, [list[1].url.toLowerCase()])
  assert.deepEqual(group.filteredPulls, [{ index: 1, pull: list[1] }])
  assert.ok(syncPulls(data, folderId, key, list))
  assert.deepEqual(group.children, [first, third])
  assert.equal(restore(data, data.archive[0].id), second)
  assert.equal(group.hiddenPulls, undefined)
  assert.equal(group.filteredPulls, undefined)
  assert.deepEqual(group.children, [first, second, third])
  closeItem(data, second, spaceId, 'removed')
  closeItem(data, first, spaceId, 'removed')
  const archive = structuredClone(data.archive)
  assert.ok(filterRepository(data, folderId, key, 'repo:restore-pulls'))
  assert.deepEqual(
    group.children.map((id) => tabById(data, id)?.pull?.url),
    list.map((t) => t.url),
  )
  assert.deepEqual(data.archive, archive)
  assert.equal(restore(data, archive[0].id), first)
  assert.equal(tabById(data, first)?.pull, undefined)
  assert.equal(group.children.length, 4)
  validateWorkspace(data)
})

test('only same-repo GitHub form redirects can suggest a new Live Folder', () => {
  const root = 'https://github.com/rome-travel/guides'
  const source = root + '/compare/jan...feb?expand=1'
  const redirect = {
    resourceType: 'mainFrame',
    method: 'POST',
    initiatorOrigin: 'https://github.com',
    url: root + '/pull/create',
    statusCode: 303,
    redirectURL: row(1).html_url + '?from=post#top',
  }
  assert.equal(createdPull(source, redirect), row(1).html_url)
  assert.equal(
    createdPull(root + '/pull/new/march', { ...redirect, statusCode: 302, resourceType: 'xhr' }),
    row(1).html_url,
  )
  for (const previous of [
    root,
    root + '/issues/1',
    root + '/compare-more',
    root + '/pull/newer',
    root + '/pull/10',
    'https://github.com/rome-travel/other/compare',
    source.replace('https', 'http'),
    source.replace('github.com', 'github.com.example'),
    source.replace('//', '//name@'),
  ]) {
    assert.equal(createdPull(previous, redirect), undefined)
  }
  for (const diff of [
    { method: 'GET' },
    { resourceType: 'subFrame' },
    { resourceType: 'image' },
    { statusCode: 307 },
    { initiatorOrigin: undefined },
    { initiatorOrigin: 'https://other.example' },
    { url: root + '/issues' },
    { url: root + '/pull/create/more' },
    { url: redirect.url.replace('guides', 'maps') },
    { url: redirect.url.replace('https://', 'https://user@') },
    ...[
      root + '/pull/0',
      root + '/pull/1/files',
      root + '/pull/1/commits',
      root + '/pull/new',
      root + '/pull/#1',
      row(1).html_url.replace('Guides', 'Maps'),
      row(1).html_url.replace('github.com', 'github.example'),
    ].map((redirectURL) => ({ redirectURL })),
  ])
    assert.equal(createdPull(source, { ...redirect, ...diff }), undefined)
})

function newPullTab() {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Open PRs')!
  const folder = data.items[folderId]
  if (folder.kind !== 'folder') throw Error()
  folder.github = { ...feed }
  const tab = openTab(data, row(1).html_url + '?created=1', { spaceId, zone: 'today' }, 'My first PR')
  return { data, folder, folderId, tab, spaceId }
}

test('a matching public author result adopts only the original Today tab and leaves the page intact', () => {
  const { data, folder, folderId, tab } = newPullTab()
  const page = tab.pages[0]
  assert.equal(adoptCreatedPull(data, folderId, list, tab.id), true)
  syncPulls(data, folderId, key, list)
  assert.equal(tab.pages[0], page)
  assert.equal(page.url, row(1).html_url + '?created=1')
  assert.equal(page.home?.url, row(1).html_url)
  assert.equal(page.home?.title, list[0].title)
  assert.equal(tab.sleeping, undefined)
  assert.deepEqual(folder.children.slice(0, 1), [tab.id])
  assert.equal(folder.children.length, list.length)
  assert.equal(data.spaces[0].activeId, tab.id)
  assert.equal(data.spaces[0].today.includes(tab.id), false)
  assert.equal(adoptCreatedPull(data, folderId, list, tab.id), false)
  validateWorkspace(data)
})

test('automatic pull placement respects hidden rows, identity, manual pins, and edits during refresh', () => {
  for (const change of [
    ({ folder }) => {
      folder.github!.authors = false
    },
    ({ folder }) => {
      folder.github!.repo = 'rome-travel/maps'
    },
    ({ folder }) => {
      folder.github!.login = 'someone-else'
    },
    ({ folder }) => {
      folder.hiddenRepositories = ['ROME-Travel/Guides']
    },
    ({ folder }) => {
      folder.hiddenPulls = [row(1).html_url.toLowerCase()]
    },
    ({ tab }) => {
      tab.todayGroup = { id: 'a', title: 'Review' }
    },
    ({ tab }) => {
      tab.name = 'Revisit'
    },
    ({ tab }) => {
      tab.icon = '✈️'
    },
    ({ tab }) => {
      tab.sleeping = true
    },
    ({ tab }) => {
      tab.pages[0].url = row(4).html_url
    },
    ({ tab }) => {
      tab.pages[0].url = row(1).html_url + '/files'
    },
    ({ tab }) => {
      tab.pages.push({ ...tab.pages[0], id: 'copy' })
    },
    ({ data, folderId, spaceId }) => {
      openTab(data, row(1).html_url, { spaceId, zone: 'pinned', folderId })
    },
  ] as ((values: ReturnType<typeof newPullTab>) => void)[]) {
    const values = newPullTab()
    change(values)
    const { data, folderId, tab } = values
    const before = structuredClone(data)
    assert.equal(adoptCreatedPull(data, folderId, list, tab.id), false)
    assert.deepEqual(data, before)
  }
})
