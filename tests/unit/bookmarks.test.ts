import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { BookmarkEvent } from '../../src/shared/bookmarks'
import { exportBookmarkTree, parseImport } from '../../src/shared/transfer'
import { asAddress } from '../../src/shared/urls'
import { bookmarkURL, bookmarkView } from '../../src/shared/webUI'
import { distinctBookmarks, indexBookmarks, shownBookmarks } from '../../src/shared/bookmarkTree'
import { DatabaseSync } from 'node:sqlite'
import { BookmarkStore } from '../../src/main/bookmarks'
import { BookmarkIndex, matchingBookmarks } from '../../src/main/commandBookmarks'
import { LibraryDB } from '../../src/main/storage'

function shelf(t: TestContext) {
  const db = new LibraryDB()
  t.after(() => db.close())
  const book = db.bookmarks.forProfile('a')
  const second = db.bookmarks.forProfile('b')
  const events: BookmarkEvent[] = []
  book.watch((changes) => events.push(...changes))
  const create = (title: string, parentId?: string, url?: string, index?: number) =>
    book.edit({ kind: 'create', entry: { title, url, parentId, index } })!
  return { db, book, second, create, events }
}

test('bookmarks start separate, keep order within the parent and emit committed changes with stable IDs', (t) => {
  const { book, second, create, events } = shelf(t)
  assert.deepEqual(
    book.read('getChildren', '0').map((node) => [node.id, node.folderType, node.syncing]),
    [
      ['1', 'bookmarks-bar', false],
      ['2', 'other', false],
      ['3', 'mobile', false],
    ],
  )
  const one = create('Uno', undefined, 'https://one.test')
  const two = create('Dos', '2', 'https://two.test/page')
  const three = create('Tres', '2', 'https://three.test', 1)
  assert.equal(one.parentId, '2')
  assert.deepEqual(
    book.read('getChildren', '2').map((item) => item.title),
    ['Uno', 'Tres', 'Dos'],
  )
  const move = (index: number, parentId?: string) =>
    book.edit({ kind: 'move', id: one.id, destination: { index, parentId } })
  move(1)
  assert.equal(events.length, 3)
  assert.equal(book.revision, 3)
  move(3)
  assert.deepEqual(
    book.read('getChildren', '2').map((i) => [i.title, i.index]),
    [
      ['Tres', 0],
      ['Dos', 1],
      ['Uno', 2],
    ],
  )
  assert.deepEqual(events.at(-1), {
    type: 'onMoved',
    args: [one.id, { oldIndex: 0, index: 2, oldParentId: '2', parentId: '2' }],
  })
  move(0, '1')
  const updated = book.edit({
    kind: 'update',
    id: two.id,
    changes: { title: 'Deux', url: 'https://second.test' },
  })
  assert.deepEqual(events.at(-1), {
    type: 'onChanged',
    args: [two.id, { title: 'Deux', url: 'https://second.test/' }],
  })
  assert.deepEqual(book.read('get', [two.id, three.id]), [updated, { ...three, index: 0 }])
  book.used(two.id, updated!.url!)
  assert.ok(book.read('get', two.id)[0].dateLastUsed)
  assert.equal(second.read('getChildren', '1').length, 0)
  assert.throws(() => second.read('get', one.id), /find bookmark/)
  assert.equal(second.revision, 0)
})

test('folders reject cycles, protected roots, invalid addresses and stale or partial batches', (t) => {
  const { db, book, create, events } = shelf(t)
  const folder = create('Articles')
  const nested = create('Travel', folder.id)
  const link = create('Article', nested.id, 'https://host.test/o')
  const before = book.snapshot()
  for (const url of [
    'javascript:1',
    'data:,test',
    'file:///tmp/link',
    'https://a:b@host.test/',
    'arc://history',
  ])
    assert.throws(() => create('Forbidden', '1', url))
  assert.throws(() => create('outside', '2', undefined, 5))
  assert.throws(() => create('not a folder', link.id))
  for (const id of ['0', '1', '2', '3']) {
    assert.throws(() => book.edit({ kind: 'removeTree', id }))
    assert.throws(() => book.edit({ kind: 'update', id, changes: { title: 'Changed' } }))
    assert.throws(() => book.edit({ kind: 'move', id, destination: { parentId: '1' } }))
  }
  assert.throws(
    () => book.edit({ kind: 'update', id: folder.id, changes: { url: 'https://web.test' } }),
    /folder/,
  )
  assert.throws(
    () => book.edit({ kind: 'move', id: folder.id, destination: { parentId: nested.id } }),
    /descendant/,
  )
  assert.throws(() => book.edit({ kind: 'remove', id: folder.id }), /not empty/)
  assert.throws(() =>
    book.batch(
      [
        { kind: 'removeTree', id: nested.id },
        { kind: 'remove', id: link.id },
      ],
      book.revision,
    ),
  )
  assert.throws(
    () => book.edit({ kind: 'removeTree', id: folder.id }, book.revision - 1),
    /Bookmarks changed/,
  )
  assert.deepEqual(book.snapshot(), before)
  assert.equal(events.length, 3)
  book.edit({ kind: 'removeTree', id: folder.id })
  const last = events.at(-1)!
  assert.equal(last.type, 'onRemoved')
  assert.equal(last.args[1].node.children![0].children![0].id, link.id)
  assert.equal(book.read('getChildren', '2').length, 0)
  assert.throws(() => book.read('get', link.id))
  const fresh = create('Other')
  assert.ok(Number(fresh.id) > Number(link.id))
  db.clearProfile('a')
  assert.throws(() => book.snapshot(), /Profile/)
  assert.deepEqual(db.bookmarks.forProfile('a').read('getChildren', '2'), [])
})

test('switch preserves root identity independently of language and strips private metadata before storage', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'arc-bookmarks-'))
  let db = new LibraryDB(dir)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const date = (n: number) => String((11644473600000n + BigInt(n)) * 1000n + 999n)
  const data = {
    roots: {
      synced: {
        name: 'Mobile',
        children: [{ title: 'Italien', url: 'https://guide.test/italy', date_added: date(300) }],
      },
      bookmark_bar: {
        name: 'Barre de favoris',
        children: [
          { name: 'Restaurant', children: [], date_added: date(100), date_modified: date(120) },
          {
            name: 'Rome on foot',
            url: 'https://guide.test/rome',
            guid: 'source-guid',
            meta_info: { memo: 'omitted' },
            date_added: date(130),
            date_last_used: date(210),
          },
          { name: 'private', url: 'file:///tmp/no' },
        ],
      },
      other: {
        name: 'Más',
        children: [
          {
            name: 'Plan',
            children: [{ name: '', url: 'https://guide.test/map', date_added: date(140) }],
          },
        ],
      },
    },
  }
  const input = parseImport(JSON.stringify(data))
  assert.equal(input.skipped, 1)
  const model = db.bookmarks.forProfile('mac')
  const rows = input.spaces[0].pinned
  assert.throws(() => model.import(rows, { expectedLinks: 4 }), /missing/)
  assert.equal(model.revision, 0)
  assert.equal(model.read('getChildren', '1').length, 0)
  assert.equal(model.import(rows, { expectedLinks: 3 }), 3)
  const [folder, page] = model.read('getChildren', '1')
  assert.equal(folder.dateGroupModified, 120)
  assert.equal(folder.dateAdded, 100)
  assert.equal(page.dateLastUsed, 210)
  assert.deepEqual(model.read('getSubTree', folder.id)[0].children, [])
  assert.deepEqual(model.read('search', 'GUIDE "on foot"'), [page])
  assert.deepEqual(model.read('search', { url: page.url, title: 'Rome' }), [])
  assert.deepEqual(model.read('search', { url: page.url, title: page.title }), [page])
  assert.deepEqual(
    model.read('getRecent', 2).map((i) => i.title),
    ['Italien', ''],
  )
  const snapshot = model.snapshot()
  assert.doesNotMatch(JSON.stringify(snapshot), /omitted|source-guid|private/)
  db.close()
  db = new LibraryDB(dir)
  const next = db.bookmarks.forProfile('mac')
  assert.deepEqual(next.snapshot(), snapshot)
  assert.equal(next.read('getChildren', '3')[0].title, 'Italien')
})

test('sort, multi-edit undo and HTML round trips keep stable links, empty folders and escaped text', (t) => {
  const { book, second, create, events } = shelf(t)
  const two = create('News 2 & <2>', '1', 'https://site.test/a?x=3&y=4')
  const one = create('News 1', '1', 'https://daily.test/')
  const folder = create('Weekend', '1')
  create('', '3', 'https://mobile.test/')
  const before = book.snapshot()
  book.sort('1', before.revision)
  assert.deepEqual(
    book.read('getChildren', '1').map((b) => b.id),
    [folder.id, one.id, two.id],
  )
  assert.equal(events.at(-1)?.type, 'onChildrenReordered')
  book.restore(before, book.revision)
  assert.deepEqual(book.snapshot().root, before.root)
  const next = book.snapshot()
  book.batch(
    [
      { kind: 'remove', id: two.id },
      { kind: 'move', id: one.id, destination: { parentId: folder.id } },
    ],
    next.revision,
  )
  book.restore(next, book.revision)
  assert.deepEqual(book.snapshot().root, before.root)
  assert.throws(() => book.restore(next, book.revision))
  const html = exportBookmarkTree(before.root)
  assert.match(html, /News 2 &amp; &lt;2&gt;/)
  assert.match(html, /x=3&amp;y=4/)
  const parsed = parseImport(html)
  assert.equal(second.import(parsed.spaces[0].pinned), 3)
  assert.equal(second.read('getChildren', '1')[0].url, two.url)
  assert.equal(second.read('getChildren', '3')[0].title, '')
  assert.deepEqual(second.read('getTree')[0].children![0].children![2].children, [])
})

test('bookmark routes normalize Chromium aliases and cannot escape to external destinations', () => {
  assert.equal(asAddress('chrome://bookmarks/'), 'arc://bookmarks')
  assert.equal(asAddress('chrome://bookmarks/?id=7824'), 'arc://bookmarks/?id=7824')
  assert.deepEqual(bookmarkView(bookmarkURL('1', 'food & drink? ☕️')), {
    folder: '1',
    query: 'food & drink? ☕️',
  })
  for (const path of [
    '?id=-1',
    '/?id=012',
    '/?id=3&history=1',
    '/https://a.test',
    '/??q=ok',
    '/?id=x',
    '@a.test',
  ]) {
    assert.equal(bookmarkView('arc://bookmarks' + path), undefined)
  }
})

test('dragging a noncontiguous selection into any gap preserves visual order, including across folders', (t) => {
  const { create, book } = shelf(t)
  const items = ['a', 'b', 'c', 'd', 'e', 'f'].map((s) => create(s, '1', 'https://' + s + '.test'))
  const extra = create('g', '2', 'https://g.test')
  const events: BookmarkEvent[] = []
  book.watch((changes) => events.push(...changes))
  for (const pattern of [1, 2, 7, 9, 15, 21, 31, 42, 63]) {
    const selected = items.filter((_, i) => pattern & (1 << i)).concat(extra)
    for (let i = 0; i <= items.length; i++) {
      const before = items.slice(0, i).filter((n) => !selected.includes(n))
      const after = items.slice(i).filter((n) => !selected.includes(n))
      const prior = book.snapshot()
      events.length = 0
      book.arrange(
        selected.map((n) => n.id),
        { parentId: '1', index: i },
        book.revision,
      )
      const observer: Record<string, string[]> = { '1': items.map((n) => n.id), '2': [extra.id] }
      for (const event of events) {
        if (event.type !== 'onMoved') throw Error('Missing detailed move event')
        const [id, { parentId, index, oldParentId, oldIndex }] = event.args
        assert.equal(observer[oldParentId].splice(oldIndex, 1)[0], id)
        observer[parentId].splice(index, 0, id)
      }
      assert.deepEqual(
        observer['1'],
        [...before, ...selected, ...after].map((n) => n.id),
      )
      assert.deepEqual(observer['2'], [])
      assert.deepEqual(
        book.read('getChildren', '1').map((n) => n.id),
        [...before, ...selected, ...after].map((n) => n.id),
      )
      book.restore(prior, book.revision)
    }
  }
})

test('search, move and copy handle overlapping selections, empty folders and local IDs without recursion', (t) => {
  const { create, book, second } = shelf(t)
  const root = create('Travel archive', '1')
  const sub = create('Travel journals', root.id)
  const link = create('New York', sub.id, 'https://travel.test/2026')
  create('Empty', root.id)
  const tree = indexBookmarks(book.snapshot().root)
  const search = shownBookmarks(tree, '1', 'travel')
  assert.deepEqual(
    search.map((n) => n.id),
    [root.id, sub.id, link.id],
  )
  assert.deepEqual(
    shownBookmarks(tree, '1', 'travel "new york"').map((n) => n.id),
    [link.id],
  )
  assert.deepEqual(
    distinctBookmarks(tree, search).map((n) => n.id),
    [root.id],
  )
  assert.throws(
    () =>
      book.arrange(
        search.map((n) => n.id),
        { parentId: sub.id },
        book.revision,
      ),
    /descendant/,
  )
  const revision = book.revision
  const destination = { parentId: sub.id, index: 0 }
  const [id] = book.copy([root.id, sub.id, link.id, root.id], destination, revision)
  assert.notEqual(id, root.id)
  const copied = book.read('getSubTree', id)[0]
  assert.deepEqual(
    copied.children?.map((n) => n.title),
    ['Travel journals', 'Empty'],
  )
  const rows = copied.children![0].children!
  assert.equal(rows.length, 1)
  assert.notEqual(rows[0].id, link.id)
  assert.equal(rows[0].url, link.url)
  assert.equal(book.read('getChildren', sub.id)[1].id, link.id)
  assert.throws(() => book.copy([link.id], destination, revision), /changed/)
  assert.throws(() => second.copy([id], { parentId: '2' }, second.revision))
  assert.throws(() => book.copy(['1'], destination, book.revision))
  assert.throws(() => book.copy([id], { parentId: '0' }, book.revision))
  assert.equal(book.revision, revision + 1)
})

test('folder-only imports keep empty nested folders through JSON, HTML, and the extension import bracket', (t) => {
  const { book, second, events } = shelf(t)
  const data = parseImport(
    JSON.stringify({
      roots: {
        other: {
          name: 'Autres favoris',
          children: [{ name: 'Dessins', children: [{ name: 'Vides', children: [] }] }],
        },
      },
    }),
  )
  const items = data.spaces[0].pinned
  assert.throws(() => book.import(items, { revision: 0, expectedItems: 3 }), /missing/)
  assert.equal(book.revision, 0)
  assert.equal(events.length, 0)
  assert.equal(book.import(items, { revision: 0, expectedItems: 2 }), 0)
  assert.deepEqual(
    events.map((event) => event.type),
    ['onImportBegan', 'onCreated', 'onCreated', 'onImportEnded'],
  )
  const html = exportBookmarkTree(book.snapshot().root)
  const plan = parseImport(html)
  second.import(plan.spaces[0].pinned, { revision: 0, expectedItems: 2 })
  assert.deepEqual(
    second.read('search', 'Vides').map((node) => node.title),
    ['Vides'],
  )
  assert.deepEqual(
    second.read('getSubTree', '2')[0].children?.map((node) => node.title),
    ['Dessins'],
  )
})

test('HTML saves just embedded bookmark PNGs, scopes them by address and keeps them out of extension bookmark trees', (t) => {
  const { db, book, second } = shelf(t)
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lGIASUVORK5CYII='
  const files = [
    png,
    'data:image/svg+xml;base64,ABCD',
    'https://remote.test/icon.png',
    'data:image/png;base64,iVBORw0KGgoAAAA',
    'data:image/png;base64,' + Buffer.alloc(50000, 255).toString('base64'),
  ]
  const html =
    '<DL>' +
    files
      .map((icon, i) => '<DT><A HREF="https://a.test/' + i + '" ICON="' + icon + '">Site</A>')
      .join('') +
    '</DL>'
  const plan = parseImport(html)
  book.import(plan.spaces[0].pinned)
  assert.deepEqual(book.images(), new Map([['https://a.test/0', png]]))
  assert.deepEqual(book.images(['https://a.test/1']), new Map())
  assert.equal(db.cachedPageIcon('a', 'https://a.test/0'), png)
  assert.equal(db.cachedPageIcon('a', 'https://a.test/1'), undefined)
  assert.equal(db.cachedPageIcon('b', 'https://a.test/0'), undefined)
  assert.deepEqual(second.images(), new Map())
  assert.equal(JSON.stringify(book.read('getTree')).includes('data:image/'), false)
  const out = exportBookmarkTree(book.snapshot().root, book.images())
  assert.equal((out.match(/ ICON="/g) ?? []).length, 1)
  second.import(parseImport(out).spaces[0].pinned)
  assert.deepEqual(second.images(), book.images())
  const id = book.read('search', { url: 'https://a.test/0' })[0].id
  book.edit({ kind: 'update', id, changes: { url: 'https://a.test/new' } })
  assert.deepEqual(book.images(), new Map())
  assert.equal(db.cachedPageIcon('a', 'https://a.test/0'), undefined)
  assert.equal(db.cachedPageIcon('b', 'https://a.test/0'), png)
  assert.equal(second.images().size, 1)
  second.edit({ kind: 'remove', id })
  assert.deepEqual(second.images(), new Map())
})

test('a bulk folder move or deletion updates each neighboring slot once, with bounded notifications and full undo', (t) => {
  const { book, events, create } = shelf(t)
  const folder = create('Long collection', '1')
  const rows = Array.from({ length: 2501 }, (_, i) => ({
    type: 'tab' as const,
    pages: [{ url: 'https://large.test/' + i, title: 'Row ' + i }],
  }))
  book.import(rows)
  const items = book.read('getChildren', '2')
  const selected = items
    .filter((_, i) => !(i % 2))
    .map((n) => n.id)
    .reverse()
  const odd = items.filter((_, i) => i % 2)
  const before = book.snapshot()
  events.length = 0
  book.arrange(selected, { parentId: folder.id }, book.revision)
  assert.deepEqual(
    events.map((n) => n.type),
    ['onImportBegan', 'onImportEnded'],
  )
  assert.deepEqual(
    book.read('getChildren', folder.id).map((n) => n.id),
    selected,
  )
  assert.deepEqual(
    book.read('getChildren', '2').map((n) => [n.id, n.index]),
    odd.map((n, i) => [n.id, i]),
  )
  book.restore(before, book.revision)
  assert.deepEqual(book.read('getChildren', '2'), items)
  const moved = book.snapshot()
  book.arrange(selected, null, book.revision)
  assert.deepEqual(
    book.read('getChildren', '2').map((n) => n.id),
    odd.map((n) => n.id),
  )
  book.restore(moved, book.revision)
  assert.deepEqual(book.read('getChildren', '2'), items)
  const revision = book.revision
  assert.throws(() => book.arrange(selected, null, revision - 1))
  assert.throws(() => book.arrange(['2'], null, revision))
  assert.throws(() => book.arrange([selected[1]], { parentId: '2', index: -1 }, revision))
  assert.throws(() => book.arrange(['999999999'], null, revision))
  assert.equal(book.revision, revision)
  assert.deepEqual(book.read('getChildren', '2'), items)
})

test('in-memory move notifications replay an arbitrary selection from multiple original parents', (t) => {
  const { book, events, create } = shelf(t)
  const originals = ['1', '2', '3'].map((parent) =>
    Array.from({ length: 5 }, (_, i) => create(parent + '-' + i, parent).id),
  )
  const ids = [
    originals[2][4],
    originals[0][2],
    originals[1][1],
    originals[2][0],
    originals[0][4],
    originals[0][0],
  ]
  for (let i = 0; i < 6; i++) {
    const before = book.snapshot()
    events.length = 0
    book.arrange(ids, { parentId: '1', index: i }, book.revision)
    const observed = originals.map((ids) => ids.slice())
    for (const event of events) {
      if (event.type !== 'onMoved') throw Error('Missing detailed move event')
      const [id, { parentId, index, oldParentId, oldIndex }] = event.args
      assert.equal(observed[+oldParentId - 1].splice(oldIndex, 1)[0], id)
      observed[+parentId - 1].splice(index, 0, id)
    }
    const kept = (id: string) => !ids.includes(id)
    assert.deepEqual(observed[0], [
      ...originals[0].slice(0, i).filter(kept),
      ...ids,
      ...originals[0].slice(i).filter(kept),
    ])
    observed.forEach((folder, i) =>
      assert.deepEqual(
        book.read('getChildren', String(i + 1)).map((n) => n.id),
        folder,
      ),
    )
    book.restore(before, book.revision)
  }
})

test('bookmark suggestions match words across title, host and path without creating visits or sharing Profiles', async (t) => {
  const { db, book, create, second } = shelf(t)
  const folder = create('Saved', '1')
  const url = 'https://xn--bcher-kva.example/Reading/Folder'
  const first = create('My saved café', folder.id, url)
  create('Unsaved', '1', 'https://ignored.test/')
  create('No', '1', 'https://ab.test/')
  create('한글문서', '1', 'https://hangul.test/')
  second.edit({ kind: 'create', entry: { title: 'Saved from Work', url: 'https://work.test/' } })
  const results = async (query: string) =>
    (await db.commandPages(1, 'a', query)).bookmarks!.map((item) => item.id)
  for (const query of [
    'sav',
    'bu\u0308ch',
    'cafe\u0301',
    'saved Read',
    'foL CAFÉ',
    'xn--bch',
    'HTTPS://xn--bcher-kva.example/Reading',
  ]) {
    assert.deepEqual(await results(query), [first.id], query)
  }
  for (const query of ['', '  ', 'sa', 'saved from', 'ave', '%', 'a'.repeat(257)])
    assert.deepEqual(await results(query), [], query)
  assert.equal((await results('ab')).length, 1)
  assert.equal((await results('한글')).length, 1)
  assert.equal((await db.commandPages(2, 'b', 'sav')).bookmarks![0].url, 'https://work.test/')
  assert.deepEqual(db.history('a'), [])
  assert.deepEqual(await db.queryTopSites('a'), [])
  assert.equal(book.read('get', first.id)[0].dateLastUsed, undefined)
  db.visit('a', { title: 'Original website', url })
  assert.deepEqual(await db.search(1, { profileId: 'a', query: 'sav', ranked: true }), [])
  assert.equal((await db.commandPages(1, 'a', 'Read')).history[0].title, 'Original website')
  assert.equal((await db.commandPages(1, 'a', 'Read')).bookmarks![0].title, 'My saved café')
  book.edit({ kind: 'remove', id: first.id })
  assert.deepEqual(await results('sav'), [])
  assert.deepEqual(
    db.history('a').map((h) => h.url),
    [url],
  )
})

test('long address edits match the whole bookmark prefix without treating long text as a keyword', async (t) => {
  const { db, create, second } = shelf(t)
  const long = 'lookup.example/search?q=' + 'map%20'.repeat(50) + '(Rome)+[2].*'
  const first = create('Trips', '1', 'https://' + long + 'west#city')
  create('Other endpoint', '1', 'https://other.example/' + long + 'west')
  create(long, '1', 'https://other.example/')
  create('Another trip', '1', 'https://' + long.slice(0, -2) + 'north')
  second.edit({ kind: 'create', entry: { title: 'Private', url: 'https://' + long + 'east' } })
  const results = async (q: string) => (await db.commandPages(1, 'a', q)).bookmarks!.map((e) => e.id)
  for (const query of [long, 'https://' + long, '  HTTPS://' + long.toUpperCase() + 'we  '])
    assert.deepEqual(await results(query), [first.id])
  assert.deepEqual(await results('https://' + long + 'north'), [])
  assert.deepEqual(await results('Trips ' + long), [])
  const prefix = 'https://example.test/' + 'a'.repeat(32768 - 21)
  assert.equal(prefix.length, 32768)
  const limit = create('At the limit', '1', prefix)
  assert.deepEqual(await results(prefix.slice(0, -1)), [limit.id])
  assert.deepEqual(await results(prefix + 'x'), [])
  assert.deepEqual(db.history('a'), [])
})

test('the most relevant 50 distinct bookmarks survive duplicate imports, with exact and recently used titles first', async (t) => {
  const { db, book, create } = shelf(t)
  const exact = create('Orbit', '1', 'https://first.test/')
  const used = create('Orbit notes', '1', 'https://second.test/')
  for (let i = 0; i < 100; i++) create('Orbit of gas planets', '2', 'https://example.test/' + i)
  for (let i = 0; i < 55; i++) create('Orbit notes', '2', 'https://second.test/')
  book.used(used.id, used.url!)
  const rows = (await db.commandPages(1, 'a', 'orbit')).bookmarks!
  assert.equal(rows.length, 50)
  assert.equal(new Set(rows.map((r) => r.url)).size, 50)
  assert.deepEqual(
    rows.slice(0, 2).map((r) => r.id),
    [exact.id, used.id],
  )
  assert.deepEqual(await db.search(1, { profileId: 'a', query: 'orbit', ranked: true }), [])
})

test('bookmark cache follows uses without tree changes, invalidates edits and treats typed punctuation literally', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const store = new BookmarkStore(db)
  const shelf = store.forProfile('a')
  const create = (title: string, n: number) =>
    shelf.edit({ kind: 'create', entry: { title, url: 'https://library.test/' + n } })!
  const first = create('Planetary almanac', 1)
  const second = create('Planetary archive', 2)
  const index = new BookmarkIndex(db)
  function find(q: string, profile = 'a') {
    return matchingBookmarks(db, profile, q, index).map((row) => row.id)
  }
  assert.deepEqual(find('plan'), [second.id, first.id])
  const rev = shelf.revision
  shelf.used(first.id, first.url!)
  index.update('a', first.id)
  assert.equal(shelf.revision, rev)
  assert.deepEqual(find('plan'), [first.id, second.id])
  shelf.edit({ kind: 'update', id: second.id, changes: { title: 'Chemistry [Ag+] and H₂O' } })
  assert.deepEqual(find('plan'), [first.id])
  assert.deepEqual(find('chemistry [ag+]'), [second.id])
  for (const term of [
    'chemistry [ag]',
    'plan.*',
    '[az]+',
    '(p)+',
    '(.*)+$',
    '[a-z',
    '(*',
    '\\\\(ag+',
    'AG+[',
  ])
    assert.deepEqual(find(term), [], term)
  create('𐐒nearby', 3)
  assert.deepEqual(find('near'), [])
  assert.deepEqual(find('chem', 'b'), [])
  assert.deepEqual(find('chem'), [second.id])
  store.clear('a')
  index.update('a')
  assert.deepEqual(find('chem'), [])
  assert.deepEqual(find('plan'), [])
})

test('bookmark sign-in review returns only distinct HTTPS origins from the requested Profile', (t) => {
  const { book, second, create } = shelf(t)
  const folder = create('A private folder', '1')
  create('Account name', folder.id, 'https://account.example:443/a-private-page?q=one#secret')
  create('Another name', '2', 'https://account.example/signin?return=home')
  create('Non-standard port', '3', 'https://account.example:8443/path/')
  create('Insecure', '1', 'http://insecure.example/reset')
  create('Accent', '1', 'https://café.example/special')
  const revision = book.revision
  assert.deepEqual(book.signInOrigins(), [
    'https://account.example',
    'https://account.example:8443',
    'https://xn--caf-dma.example',
  ])
  assert.deepEqual(second.signInOrigins(), [])
  assert.equal(book.revision, revision)
})
