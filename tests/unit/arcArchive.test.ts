import test from 'node:test'
import { localShare } from '../arcShared'
import { linksIn, readCollection } from '../../src/shared/sharing'
import assert from 'node:assert/strict'
import { archivedFolderToReopen, restoreArchivedFolder } from '../../src/shared/closedFolders'
import { archiveSourceSummary, readArchivedTabs, mergeArchive } from '../../src/main/arcArchive'
import {
  MAX_ARCHIVE,
  archiveTab,
  archiveSize,
  changeProfile,
  createWorkspace,
  newProfile,
  pageFor,
  tabById,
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
  const plan = readArchivedTabs(JSON.stringify({ items: [right, split, left] }), later, (_tab, _, id) =>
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

const folderRow = (id: string, childrenIds: string[], archivedAt = 525) => ({
  archivedAt,
  reason: 'manual',
  source,
  sidebarItem: {
    id,
    title: 'Postcards',
    childrenIds,
    isCollapsed: true,
    customInfo: { iconType: { emoji_v2: { _0: '🌇' } } },
    data: { list: { _0: { feed: { url: 'https://private.example/' } } } },
  },
})
function childRow(id: string, time: number) {
  const row = tab('https://gallery.example/' + id, time)
  return { ...row, sidebarItem: { ...row.sidebarItem, id, title: id } }
}
function importTree() {
  const data = createWorkspace()
  const original = [
    right,
    split,
    left,
    childRow('sunset', 540),
    folderRow('nested-id', ['pair'], 528),
    childRow('dawn', 534),
    folderRow('outer-id', ['missing-id', 'dawn', 'noon', 'nested-id', 'sunset']),
    childRow('noon', 539),
  ]
  const plan = read(...original)
  const [space] = data.spaces
  const result = mergeArchive(data, plan, [space.id])
  data.archive = result.archive
  data.archiveFolders = result.archiveFolders
  const [nested, root] = result.archiveFolders!
  validateWorkspace(data)
  return { data, space, root, nested, plan, original, result }
}

test('archived lists use local keys and restore pinned pages and splits in child order without waking sites', () => {
  const { data, space, root, nested, plan, original, result } = importTree()
  assert.equal(archiveSourceSummary(plan.sources[0]).folders, 2)
  assert.equal(result.folders, 2)
  assert.equal(result.added, 6)
  assert.equal(result.duplicate, 0)
  assert.equal(plan.skipped, 0)
  assert.equal(archiveSize(data), 6)
  assert.ok(
    !/outer-id|nested-id|missing-id|private.example|first-pane|next-pane/.test(
      JSON.stringify([data.archive, data.archiveFolders]),
    ),
  )
  assert.equal(mergeArchive(data, read(...original), [space.id]).duplicate, 6)
  const active = space.activeId
  assert.equal(restoreArchivedFolder(data, root.id, space.profileId, true), space.id)
  assert.equal(space.pinned.at(-1), root.id)
  assert.equal(space.activeId, active)
  assert.equal(data.archiveFolders, undefined)
  assert.equal(data.archive.length, 0)
  const list = data.items[root.id]
  assert.equal(list.kind, 'folder')
  assert.equal(list.icon, '🌇')
  assert.equal(list.open, false)
  assert.deepEqual(
    list.children.map((id) => data.items[id].name),
    ['dawn', 'noon', 'Postcards', 'sunset'],
  )
  const sub = data.items[nested.id]
  assert.equal(sub.kind, 'folder')
  const pair = data.items[sub.children[0]]
  assert.equal(pair.kind, 'tab')
  assert.equal(pair.axis, 'vertical')
  assert.equal(pair.pages.length, 2)
  assert.equal(pair.activePage, pair.pages[1].id)
  for (const entry of result.archive) {
    const pin = data.items[entry.tab.id]
    assert.equal(pin.kind, 'tab')
    assert.equal(pin.sleeping, true)
    assert.ok(pin.pages.every((page) => page.home?.url === page.url))
    assert.ok(entry.tab.pages.every((page) => !page.home))
  }
  validateWorkspace(data)
})

test('reopening an imported list brings back its skeleton before its children, including after relaunch', () => {
  const { data, space, root, nested } = importTree()
  const candidate = archivedFolderToReopen(data, space.profileId, data.archive[0])
  assert.equal(candidate?.id, root.id)
  assert.equal(candidate?.when, data.archive[0].when)
  const active = space.activeId
  restoreArchivedFolder(data, root.id, space.profileId, false)
  assert.equal(space.activeId, active)
  const list = data.items[root.id]
  assert.equal(list.kind, 'folder')
  assert.deepEqual(list.children, [nested.id])
  const sub = data.items[nested.id]
  assert.equal(sub.kind, 'folder')
  assert.deepEqual(sub.children, [])
  assert.equal(data.archive.length, 4)
  assert.equal(data.archive[0].tab.name, 'sunset')
  const next = validateWorkspace(JSON.parse(JSON.stringify(data)))
  for (const entry of next.archive) {
    assert.equal(restore(next, entry.id), entry.tab.id)
    assert.equal(next.spaces[0].activeId, entry.tab.id)
  }
  const done = next.items[root.id]
  assert.equal(done.kind, 'folder')
  assert.deepEqual(
    done.children.map((id) => next.items[id].name),
    ['dawn', 'noon', 'Postcards', 'sunset'],
  )
  assert.equal(archiveSize(next), 0)
  validateWorkspace(next)
})

test('list restore respects prior deletion, changed Profiles, capacity and shared or cyclic references', () => {
  const { data, space, root, plan } = importTree()
  const other = newProfile('Garden')
  data.profiles.push(other)
  assert.equal(restoreArchivedFolder(data, root.id, other.id, true), undefined)
  data.archive = data.archive.filter((entry) => entry.tab.name !== 'noon')
  changeProfile(data, space.id, other.id)
  assert.equal(restoreArchivedFolder(data, root.id, root.profileId, true), data.spaces[1].id)
  assert.ok(!space.pinned.includes(root.id))
  assert.ok(!Object.values(data.items).some((item) => item.name === 'noon'))
  validateWorkspace(data)

  const empty = createWorkspace()
  const target = [empty.lastSpaceId]
  const cut = mergeArchive(empty, plan, target, 2)
  assert.equal(cut.added, 2)
  assert.equal(cut.overflow, 4)
  assert.ok(cut.archive.every((row) => !row.from.folderId && row.from.zone === 'today'))
  const broken = read(
    folderRow('first-list', ['second-list', 'shared']),
    folderRow('second-list', ['first-list', 'shared']),
    childRow('shared', 900),
    { ...folderRow('third-list', ['lost']), source: { space: 'other' } },
    childRow('lost', 901),
  )
  const rows = mergeArchive(empty, broken, [...target, ...target])
  assert.equal(rows.archiveFolders?.length, 3)
  assert.ok(rows.archiveFolders?.every((f) => !f.from.folderId))
  assert.ok(rows.archive.every((t) => !t.from.folderId))
  const before = structuredClone(rows)
  empty.archiveFolders = rows.archiveFolders
  empty.archive = rows.archive
  empty.archiveFolders![0].from.folderId = empty.archiveFolders![0].id
  assert.equal(
    restoreArchivedFolder(empty, empty.archiveFolders![0].id, empty.profiles[0].id, true),
    undefined,
  )
  assert.deepEqual(empty.archive, before.archive)
  assert.equal(empty.archiveFolders?.length, 3)
})

test('the closing limit counts empty lists and only discards the oldest entry', () => {
  const { data, space, root } = importTree()
  data.archive = []
  data.archiveFolders = Array.from({ length: MAX_ARCHIVE }, (_, i) => ({
    ...root,
    id: 'folder-' + i,
    when: root.when - i,
  }))
  archiveTab(data, tabFor(pageFor(url)), { zone: 'today', spaceId: space.id }, 'closed', later)
  assert.equal(archiveSize(data), MAX_ARCHIVE)
  assert.equal(data.archiveFolders.at(-1)?.id, 'folder-' + (MAX_ARCHIVE - 2))
  assert.equal(data.archive[0].when, later)
  validateWorkspace(data)
})

test('two pins with the same address and timestamp remain distinct across repeated imports', () => {
  const data = createWorkspace()
  const pin = childRow('duplicate', 500)
  const next = { ...pin, sidebarItem: { ...pin.sidebarItem, id: 'other-pin', title: 'Later' } }
  const items = [next, folderRow('group', ['duplicate', 'other-pin']), pin]
  const target = [data.lastSpaceId]
  const result = mergeArchive(data, read(...items), target)
  assert.equal(result.added, 3)
  assert.equal(result.duplicate, 0)
  data.archive = result.archive
  data.archiveFolders = result.archiveFolders
  const repeat = mergeArchive(data, read(...items), target)
  assert.equal(repeat.added, 0)
  assert.equal(repeat.duplicate, 3)
  const root = data.archiveFolders![0]
  restoreArchivedFolder(data, root.id, root.profileId, true)
  const list = data.items[root.id]
  assert.equal(list.kind, 'folder')
  assert.deepEqual(
    list.children.map((id) => data.items[id].name),
    ['duplicate', 'Later'],
  )
  validateWorkspace(data)
})

test('Source reopens with its original scheme and rejects nested or local targets', () => {
  const source = 'view-source:' + url
  const plan = read(
    tab(source, 802000000),
    tab('view-source:' + source, 802000001),
    tab('view-source:file:///tmp/a', 802000002),
  )
  assert.equal(plan.skipped, 2)
  const data = createWorkspace()
  data.archive = mergeArchive(data, plan, [data.lastSpaceId]).archive
  assert.equal(data.archive.length, 1)
  const id = restore(data, data.archive[0].id)!
  assert.equal(data.items[id].kind, 'tab')
  assert.equal(tabById(data, id)?.pages[0].url, source)
  validateWorkspace(data)
})
test('Switch restores archived shared previews without importing the remote author or IDs', () => {
  const example = tab(url, 802000000)
  const shared = { ...example, sidebarItem: { ...localShare(), id: 'old-share' } }
  const mixed = {
    ...example,
    sidebarItem: { ...example.sidebarItem, data: { ...example.sidebarItem.data, ...localShare().data } },
  }
  const incognito = { ...shared, sidebarItem: { ...shared.sidebarItem, isIncognito: true } }
  const body = JSON.stringify({ items: [shared, mixed, incognito] })
  const plan = readArchivedTabs(body, later, undefined, true)
  assert.equal(plan.skipped, 2)
  const data = createWorkspace()
  const out = mergeArchive(data, plan, [data.lastSpaceId])
  assert.equal(out.archive.length, 1)
  const preview = out.archive[0].tab
  assert.equal(preview.name, 'Trip notes')
  const collection = readCollection(preview.pages[0].url)!
  assert.equal(collection.kind, 'Space')
  assert.equal(collection.icon, '🪲')
  assert.equal(linksIn(collection.items).length, 3)
  assert.throws(() => read(shared))
})
test('Switch restores the archived guide as a local page only for known tab types', () => {
  const example = tab(url, 802000000)
  const guide = {
    ...example,
    sidebarItem: {
      id: 'help',
      title: 'The basics',
      data: { welcomeToArc: { _0: { tabType: { modernGetStarted: {} } } } },
    },
  }
  const mixed = {
    ...example,
    sidebarItem: {
      ...example.sidebarItem,
      data: { ...example.sidebarItem.data, ...guide.sidebarItem.data },
    },
  }
  const hidden = { ...guide, sidebarItem: { ...guide.sidebarItem, isPrivate: true } }
  const plan = readArchivedTabs(
    JSON.stringify({ items: [guide, mixed, hidden] }),
    later,
    undefined,
    true,
  )
  assert.equal(plan.skipped, 2)
  const data = createWorkspace()
  const out = mergeArchive(data, plan, [data.lastSpaceId])
  assert.equal(out.archive.length, 1)
  const tabItem = out.archive[0].tab
  assert.equal(tabItem.name, 'The basics')
  assert.equal(tabItem.pages[0].url, 'arc://welcome')
  assert.equal(tabItem.pages[0].title, 'Getting Started')
  assert.throws(() => read(guide))
})

test('Private archive records never enter a preview or request a favicon', () => {
  const hidden = tab('https://private.example/closed', 802000000)
  const item = hidden.sidebarItem
  const masked = [
    { ...hidden, isPrivate: true },
    { ...hidden, source: { incognito: {} } },
    { ...hidden, source: { space: { id }, private: {} } },
    { ...hidden, source: { space: { _0: id, isIncognito: true } } },
    { ...hidden, sidebarItem: { ...item, isIncognito: true } },
    { ...hidden, sidebarItem: { _0: item, isPrivate: true } },
    {
      ...hidden,
      sidebarItem: { ...item, data: { tab: { _0: { ...item.data.tab, isPrivate: true } } } },
    },
    { ...hidden, sidebarItem: { ...item, data: { tab: { _0: item.data.tab, isIncognito: true } } } },
    { ...hidden, sidebarContext: { _0: { incognito: {} } } },
  ]
  const visible = { ...left, sidebarItem: { ...left.sidebarItem, parentID: undefined } }
  for (const guided of [false, true]) {
    const icons: string[] = []
    const find = (_tab: unknown, _archiveID: string, id: string) => {
      icons.push(id)
      return undefined
    }
    const plan = readArchivedTabs(JSON.stringify({ items: [visible, ...masked] }), later, find, guided)
    assert.equal(plan.skipped, masked.length)
    assert.deepEqual(icons, ['first-pane'])
    assert.equal(plan.sources.length, 1)
    assert.equal(plan.sources[0].rows.length, 1)
    assert.ok(!JSON.stringify(plan).includes('private.example'))
    assert.throws(() =>
      readArchivedTabs(JSON.stringify({ isPrivate: true, items: [visible] }), later, find, guided),
    )
    assert.deepEqual(icons, ['first-pane'])
  }
})

test('A private group protects nested archived panes in either order', () => {
  const privateGroup = { ...folderRow('nested', ['pair']), isPrivate: true }
  const group = { ...split, sidebarItem: { ...split.sidebarItem, parentID: 'nested' } }
  const hidden = [privateGroup, group, left, right]
  for (const records of [hidden, [...hidden].reverse()]) {
    const plan = read(...records, tab(url, 4))
    assert.equal(plan.skipped, 4)
    assert.equal(plan.sources[0].rows.length, 1)
    assert.ok(!JSON.stringify(plan).includes('orchard.example'))
  }
})

test('Ordered archive IDs reconnect their Space, folder and split geometry without counting keys as tabs', () => {
  const wrap = (rawValue: string) => ({ _0: { rawValue } })
  const folder = folderRow('nested', ['pair'])
  const rows = [folder, split, left, right].map((row) => {
    const item = row.sidebarItem
    const children = 'childrenIds' in item ? item.childrenIds.map(wrap) : undefined
    return {
      ...row,
      source: { space: wrap(id) },
      sidebarItem: {
        ...item,
        id: wrap(item.id),
        childrenIds: children,
        ...('parentID' in item && { parentID: wrap(item.parentID) }),
      },
    }
  })
  const entries = rows.flatMap((row) => [row.sidebarItem.id, row])
  const miskeyed = { ...tab(url, 4), sidebarItem: { ...left.sidebarItem, id: 'unrelated' } }
  for (const items of [
    entries,
    [...entries, wrap('mismatch'), miskeyed],
    Object.fromEntries(rows.map((row) => [row.sidebarItem.id._0.rawValue, row])),
  ]) {
    const plan = readArchivedTabs(JSON.stringify({ items }), later)
    assert.equal(plan.skipped, Array.isArray(items) && items.length > 8 ? 1 : 0)
    assert.deepEqual(
      plan.sources.map((s) => s.original),
      [id.toLowerCase()],
    )
    assert.equal(plan.sources[0].rows.length, 2)
    const page = plan.sources[0].rows.find((r) => r.split)
    assert.equal(page?.split?.focused, 1)
    assert.equal(page?.split?.vertical, true)
    assert.deepEqual(page?.split?.weights, [0.25, 0.75])
    assert.equal(page?.parent?.index, 0)
    assert.equal(page?.split?.panes.length, 2)
  }
})

test('Damaged paired keys reject their own payload and private IDs never serve as icon keys', () => {
  const clean = tab(url, 4)
  const hidden = tab('https://private.example/', 3)
  const invalid = tab('https://bad.example/', 5)
  const icons: string[][] = []
  const plan = readArchivedTabs(
    JSON.stringify({
      items: [
        { rawValue: 'old-id', isPrivate: true },
        invalid,
        { ...hidden, isPrivate: true },
        { ...clean, id: 'old-id' },
      ],
    }),
    later,
    (_tab, ...names) => {
      icons.push(names)
      return undefined
    },
  )
  assert.equal(plan.skipped, 2)
  assert.deepEqual(icons, [['', '']])
  assert.equal(plan.sources[0].rows.length, 1)
  const restored = plan.sources[0].rows[0]
  assert.ok(!('folder' in restored))
  assert.equal(restored.url, url)
})

test('the guided switch can restore a blank Archive tab as an empty document', () => {
  const items = [
    tab('about:blank', 802000000),
    tab('about:srcdoc', 802000001),
    tab('about:blank#hidden', 802000002),
  ]
  assert.throws(() => read(...items), /No archived web tabs/)
  const plan = readArchivedTabs({ items }, later, undefined, true)
  assert.equal(plan.skipped, 2)
  const data = createWorkspace()
  data.archive = mergeArchive(data, plan, [data.lastSpaceId]).archive
  assert.equal(data.archive.length, 1)
  const id = restore(data, data.archive[0].id)!
  assert.equal(tabById(data, id)?.pages[0].url, 'about:blank')
  validateWorkspace(data)
})
