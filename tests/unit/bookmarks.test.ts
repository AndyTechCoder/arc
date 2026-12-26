import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { BookmarkEvent } from '../../src/shared/bookmarks'
import { parseImport } from '../../src/shared/transfer'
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
  assert.throws(() => model.import(rows, 4), /missing/)
  assert.equal(model.revision, 0)
  assert.equal(model.read('getChildren', '1').length, 0)
  assert.equal(model.import(rows, 3), 3)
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
