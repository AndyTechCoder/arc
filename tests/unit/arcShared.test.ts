import test from 'node:test'
import assert from 'node:assert/strict'
import { embeddedTab, localShare, sharedObject } from '../arcShared'
import { linksIn, readCollection } from '../../src/shared/sharing'
import { readSidebar } from '../../src/shared/transfer'
import { SHARE_PREFIX } from '../../src/shared/urls'

function sidebar(value: unknown) {
  return readSidebar(
    {
      spaces: [{ id: 'home', newContainerIDs: [{ pinned: {} }, 'pins'] }],
      items: {
        pins: { childrenIds: ['snapshot'] },
        snapshot: value,
        'local-only': embeddedTab('local-only', 'https://local-only.invalid/'),
      },
    },
    {
      spaceForFavorites: () => undefined,
      readIcon: () => {
        throw Error('Shared artwork must stay private')
      },
      excludeWindow: () => false,
    },
  )
}
function preview(value: unknown) {
  const result = sidebar(value)
  const row = result.spaces[0].pinned[0]
  assert.ok(row?.type === 'tab')
  assert.deepEqual(row.sourceIds, ['snapshot'])
  const page = row.pages[0]
  assert.ok(page.url.startsWith(SHARE_PREFIX))
  const decoded = JSON.parse(
    Buffer.from(page.url.slice(SHARE_PREFIX.length), 'base64url').toString('utf8'),
  )
  assert.doesNotMatch(
    JSON.stringify(decoded),
    /Remote Author|remote-share-id|private-art|local-only|Profile 99|ignored\.example|referrerID|sourceIds/,
  )
  const collection = readCollection(page.url)
  assert.ok(collection)
  return { result, collection, row }
}

test('a shared Space stays a preview with its theme, folder, split layout and Today section', () => {
  const { result, collection, row } = preview(localShare())
  assert.equal(result.skipped, 0)
  assert.equal(row.name, 'Trip notes')
  assert.equal(collection.kind, 'Space')
  assert.equal(collection.name, 'Field Guide')
  assert.equal(collection.pinnedCount, 1)
  assert.equal(collection.icon, '🪲')
  assert.equal(collection.theme?.colors[0], '#ff0033')
  assert.deepEqual(
    linksIn(collection.items).map((p) => p.url),
    ['https://one.example/path?keep=yes', 'https://two.example/visit', 'https://three.example/'],
  )
  const folder = collection.items[0]
  assert.ok(folder.type === 'group')
  assert.equal(folder.name, 'Observations')
  const split = folder.children[0]
  assert.ok(split.type === 'tab')
  assert.equal(split.vertical, true)
  assert.deepEqual(split.weights, [0.32, 0.68])
  assert.equal(split.focused, 1)
})

test('shared tabs stay within their own item list and omit unsafe or repeated rows', () => {
  const rows = [
    embeddedTab('first', 'https://one.example/'),
    embeddedTab('second', 'file:///Users/example/Documents/test'),
    embeddedTab('third', 'arc://settings'),
    { ...embeddedTab('secret', 'https://incognito.example/'), isIncognito: true },
    embeddedTab('conflict', 'https://duplicate.example/'),
    embeddedTab('conflict', 'https://other.example/'),
    embeddedTab('code', 'javascript:alert(1)'),
    { id: 'loop', childrenIds: ['loop'], data: { list: {} } },
    { id: 'remote', ...localShare() },
  ]
  const data = sharedObject(
    {
      tabs: {
        _0: {
          rootItems: [
            'first',
            'second',
            'third',
            'secret',
            'first',
            'local-only',
            'conflict',
            'code',
            'loop',
            'remote',
          ],
          items: rows,
        },
      },
    },
    'folder',
    'Café',
  )
  const { collection, result } = preview(data)
  assert.equal(collection.kind, 'Folder')
  assert.equal(collection.name, 'Café')
  assert.equal(collection.items[0].type, 'group')
  assert.deepEqual(
    linksIn(collection.items).map((p) => p.url),
    ['https://one.example/'],
  )
  assert.ok(result.skipped >= 8)
})
test('a shared split accepts its rootID only, never another window or a stale reference', () => {
  const items = [
    { id: 'both', childrenIds: ['r', 'l'], data: { splitView: {} } },
    {
      ...embeddedTab('r', 'https://right.example/'),
      title: 'Journey back',
      customInfo: { iconType: { emoji_v2: '🚆' } },
    },
    embeddedTab('l', 'https://left.example/'),
  ]
  const data = { tab: { _0: { rootID: 'both', items } } }
  const { collection } = preview(sharedObject(data, 'split'))
  assert.equal(collection.kind, 'Split View')
  const pair = collection.items[0]
  assert.ok(pair.type === 'tab')
  assert.deepEqual(pair.pages[0].pane, { name: 'Journey back', icon: '🚆' })
  assert.equal(pair.pages[0].title, 'r')
  assert.deepEqual(
    linksIn(collection.items).map((p) => p.url),
    ['https://right.example/', 'https://left.example/'],
  )
  for (const invalid of [
    { tab: { _0: { rootID: 'local-only', items } } },
    { ...data, space: {} },
    { tab: { ...data.tab, isIncognito: true } },
    {
      tab: {
        _0: {
          rootID: 'both',
          items: [{ ...items[0], parentID: { invalid: 'bad' } }, ...items.slice(1)],
        },
      },
    },
    {
      tab: {
        _0: {
          rootID: 'both',
          items: [
            items[0],
            ...items.slice(1).map((item) => ({
              ...item,
              data: { tab: { _0: { savedURL: 'https://private.example/' }, isPrivate: true } },
            })),
          ],
        },
      },
    },
    { tab: { _0: { ...data.tab._0, sidebarContext: { private: {} } } } },
  ]) {
    const result = sidebar(sharedObject(invalid, 'split'))
    assert.equal(result.spaces[0].pinned.length, 0)
    assert.ok(result.skipped > 0)
  }
})
test('oversized collections retain all links in a local folder', () => {
  const items = Array.from({ length: 220 }, (_, i) =>
    embeddedTab('row-' + i, 'https://archive.example/' + i + '?q=' + 'B'.repeat(256)),
  )
  for (const kind of ['tabs', 'folder']) {
    const value = sharedObject(
      { tabs: { rootItems: items.map((item) => item.id), items } },
      kind,
      'Large collection',
    )
    const plan = sidebar(value)
    assert.equal(plan.expandedShares, 1)
    const group = plan.spaces[0].pinned[0]
    assert.ok(group.type === 'group')
    assert.equal(group.name, 'Large collection')
    assert.equal(linksIn(group.children).length, 220)
    assert.equal(group.children.length, 220)
    assert.equal(plan.skipped, 0)
  }
})

test('incoming share links validate theme, symbol and split metadata before it reaches the sidebar', () => {
  const url =
    SHARE_PREFIX +
    Buffer.from(
      JSON.stringify({
        kind: 'Space',
        name: 'Reading',
        icon: 'file:///private',
        theme: { colors: ['url(example)'] },
        items: [
          {
            type: 'tab',
            icon: 'symbol:sf:../../file',
            focused: 2,
            weights: [2, -1],
            pages: [
              {
                url: 'https://one.example/',
                pane: { name: 'A\u202EB', icon: 'file:///private', token: 'not-a-title' },
              },
              { url: 'https://two.example/' },
            ],
          },
        ],
      }),
    ).toString('base64url')
  const collection = readCollection(url)!
  assert.equal(collection.theme, undefined)
  assert.equal(collection.icon, undefined)
  const row = collection.items[0]
  assert.ok(row.type === 'tab')
  assert.equal(row.focused, undefined)
  assert.deepEqual(row.pages[0].pane, { name: 'A B' })
  assert.equal(row.weights, undefined)
  assert.equal(row.icon, undefined)
})

test('a shared Space omits window-only, private and differently owned sections', () => {
  const source = {
    space: {
      id: 's',
      newContainerIDs: [
        { pinned: {} },
        'p',
        { unpinned: { _0: { desktop: { _0: { windowID: 'old' } } } } },
        't',
      ],
    },
    items: [
      { id: 'p', childrenIds: ['kept'] },
      { id: 't', childrenIds: ['afternoon'] },
      embeddedTab('kept', 'https://keep.example/'),
      embeddedTab('afternoon', 'https://afternoon.example/'),
    ],
  }
  const saved = () => sharedObject({ space: { _0: source } }, 'space')
  const { collection } = preview(saved())
  assert.deepEqual(
    linksIn(collection.items).map((p) => p.url),
    ['https://keep.example/'],
  )
  for (const guard of [
    { isPrivate: true },
    { data: { itemContainer: { _0: { containerType: { topApps: 'Default' } } } } },
    { data: { itemContainer: { _0: { containerType: { spaceItems: 'another' } } } } },
  ]) {
    const copy = structuredClone(source)
    Object.assign(copy.items[0], guard)
    assert.equal(sidebar(sharedObject({ space: { _0: copy } }, 'space')).spaces[0].pinned.length, 0)
  }
})
test('the legacy and modern Arc guide pins reopen the local tour only', () => {
  for (const tabType of ['legacy', { modernGetStarted: {} }, { rawValue: 'legacy' }]) {
    const plan = sidebar({
      title: 'Learn Arc',
      isUnread: true,
      data: { welcomeToArc: { _0: { tabType, url: 'https://ignored.example/' } } },
    })
    const [item] = plan.spaces[0].pinned
    assert.ok(item?.type === 'tab')
    assert.deepEqual(item.sourceIds, ['snapshot'])
    assert.equal(item.name, 'Learn Arc')
    assert.equal(item.unread, true)
    assert.deepEqual(item.pages, [{ url: 'arc://welcome', title: 'Getting Started' }])
  }
  for (const record of [
    { welcomeToArc: { tabType: 'future' } },
    { welcomeToArc: { tabType: { modernGetStarted: {}, legacy: {} } } },
    { welcomeToArc: { _0: { tabType: 'legacy' }, isPrivate: true } },
    { welcomeToArc: { tabType: 'legacy', isIncognito: true } },
    { welcomeToArc: { tabType: 'legacy' }, tab: { savedURL: 'https://ignored.example/' } },
    { tab: { savedURL: 'arc://welcome/?action=import' } },
  ])
    assert.equal(sidebar({ data: record }).spaces[0].pinned.length, 0)
  const pin = sidebar({ data: { tab: { savedURL: 'arc://welcome/', savedTitle: 'Not the title' } } })
    .spaces[0].pinned[0]
  assert.ok(pin?.type === 'tab')
  assert.deepEqual(pin.pages, [{ url: 'arc://welcome', title: 'Getting Started' }])
})

test('Wrapped collection references stay inside the snapshot and agree with row IDs', () => {
  const box = (rawValue: string) => ({ _0: { rawValue } })
  const items = [
    box('photo'),
    { ...embeddedTab('photo', 'https://gallery.example/image'), id: box('photo') },
    box('other'),
    embeddedTab('invalid', 'https://ignored.example/'),
    'private',
    embeddedTab('private', 'https://ignored.example/'),
  ]
  const rootItems = [box('photo'), box('invalid'), { _0: 'private', isPrivate: true }, box('local-only')]
  const { collection, result } = preview(sharedObject({ tabs: { _0: { items, rootItems } } }, 'tabs'))
  assert.deepEqual(
    linksIn(collection.items).map((p) => p.url),
    ['https://gallery.example/image'],
  )
  assert.equal(result.skipped, 3)
})
