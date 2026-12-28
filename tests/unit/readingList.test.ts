import test from 'node:test'
import assert from 'node:assert/strict'
import { LibraryDB } from '../../src/main/storage'
import { type EntryChange, publicEntry } from '../../src/main/readingList'
import { articleTitle, articleURL } from '../../src/shared/readingList'

const first = 'https://z.example.org/?q=1#hi'
const last = 'https://y.example.com/item#part'
const blank = 'http://a.example.net/'

test('reading list matches Chromium title, status, ordering and per-field change notifications', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  t.mock.timers.enable({ apis: ['Date'], now: 10000 })
  const lists = db.readingList
  const changes: EntryChange[] = []
  const stop = lists.watch('a', (e) => changes.push(e))
  lists.add('a', {
    url: 'https://Z.example.org:443?q=1#hi',
    title: '  View    from \t Puget   Sound  ',
    hasBeenRead: true,
  })
  const view = {
    url: first,
    title: 'View from Puget Sound',
    hasBeenRead: true,
    creationTime: 10000,
    lastUpdateTime: 10000,
  }
  assert.deepEqual(changes, [
    { kind: 'added', entry: { ...view, hasBeenRead: false } },
    { kind: 'updated', entry: view },
  ])
  assert.throws(
    () => lists.add('a', { url: first, title: 'Repeat', hasBeenRead: true }),
    /Duplicate URL/,
  )
  t.mock.timers.tick(1000)
  lists.add('a', { url: 'http://a.example.net', title: '', hasBeenRead: false })
  lists.add('a', { url: last, title: 'Pages', hasBeenRead: false })
  assert.deepEqual(
    lists.query('a').map((x) => x.url),
    [blank, last, first],
  )
  assert.deepEqual(lists.query('a', { url: last.split('#')[0] }), [])
  assert.deepEqual(lists.query('a', { title: 'pages' }), [])
  assert.equal(lists.query('a', { title: 'Pages', hasBeenRead: false })[0].url, last)
  assert.deepEqual(lists.query('a', { url: first, hasBeenRead: false }), [])
  assert.deepEqual(lists.query('a', { hasBeenRead: true }).map(publicEntry), [view])
  t.mock.timers.tick(500)
  const title = 'Revised title'
  lists.update('a', { url: last, title: '    Revised     title ', hasBeenRead: true })
  const revised = { url: last, title, hasBeenRead: true, creationTime: 11000, lastUpdateTime: 11500 }
  assert.deepEqual(changes.slice(4), [
    { kind: 'updated', entry: { ...revised, hasBeenRead: false, lastUpdateTime: 11000 } },
    { kind: 'updated', entry: revised },
  ])
  lists.update('a', { url: blank, title: 'Title only' })
  lists.update('a', { url: last, title, hasBeenRead: true })
  lists.remove('a', last)
  assert.equal(changes.length, 8)
  assert.deepEqual(changes.at(-1), { kind: 'removed', entry: revised })
  assert.equal(lists.version('a'), 8)
  assert.equal(lists.get('a', blank)?.lastUpdateTime, 11000)
  assert.equal(lists.get('a', blank)?.titleUpdateTime, 11500)
  assert.equal(lists.get('a', blank)?.seen, false)
  stop()
  t.mock.timers.tick(100)
  lists.update('a', { url: first, hasBeenRead: false })
  assert.equal(lists.get('a', first)?.seen, true)
  lists.update('a', { url: first, hasBeenRead: true })
  assert.equal(lists.get('a', first)?.firstReadTime, 10000)
  assert.equal(lists.get('a', first)?.lastUpdateTime, 11600)
  assert.equal(lists.version('a'), 10)
  assert.equal(changes.length, 8)
})

test('reading list errors leave committed data and the change stream untouched', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const lists = db.readingList
  lists.add('a', { url: first, title: 'Readable', hasBeenRead: false })
  const row = lists.get('a', first)!
  assert.throws(() => lists.update('a', { url: first }), /At least one/)
  assert.throws(() => lists.update('a', { url: last, title: 'Missing' }), /URL not found/)
  assert.throws(() => lists.remove('a', last), /URL not found/)
  assert.throws(() => lists.query('a', { url: 'bad' }), /URL is not valid/)
  for (const url of [
    'file:///tmp/NotReal',
    'javascript:void(0)',
    'https://user@a.example.net/',
    'data:text/html,test',
  ])
    assert.throws(() => articleURL(url), /URL is not supported/)
  for (const url of [
    'https://exam\u202eple.net/',
    'https://example.net/\n',
    'https://a.example.net/' + '🍎'.repeat(800),
  ])
    assert.throws(() => articleURL(url))
  assert.equal(articleTitle('Title\u0000with\u202eruns'), 'Title with runs')
  assert.throws(
    () => lists.update('a', { url: first, title: 'x'.repeat(8193), hasBeenRead: true }),
    /title/,
  )
  assert.throws(
    () => lists.update('a', { url: first, title: 'Changed', hasBeenRead: 1 as unknown as boolean }),
    /status/,
  )
  assert.throws(() => lists.import('a', [{ ...row, url: last }]), /empty/)
  assert.deepEqual(lists.query('a'), [row])
  assert.equal(lists.version('a'), 1)
})

test('reading list commit, observer lifetime and deletion are scoped to one Profile', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const lists = db.readingList
  const changes: EntryChange[] = []
  lists.watch('a', (e) => changes.push(e))
  lists.add('b', { url: first, title: 'Original', hasBeenRead: false })
  const copy = { ...lists.get('b', first)!, title: 'Copy' }
  assert.throws(() => lists.import('a', [copy, { ...copy, url: last, hasBeenRead: true }]), /Invalid/)
  assert.deepEqual(lists.query('a'), [])
  lists.import('a', [copy])
  assert.equal(lists.version('a'), 0)
  assert.deepEqual(changes, [])
  const stop = lists.watch('a', () => {
    throw Error('Closed window')
  })
  lists.remove('a', first)
  assert.deepEqual(changes, [{ kind: 'removed', entry: publicEntry(copy) }])
  db.clearProfile('a')
  assert.equal(lists.version('a'), 0)
  assert.equal(lists.get('b', first)?.title, 'Original')
  assert.equal(lists.version('b'), 1)
  const follow: EntryChange[] = []
  lists.watch('a', (e) => follow.push(e))
  stop()
  lists.add('a', { url: first, title: 'New', hasBeenRead: false })
  assert.equal(follow.length, 1)
  assert.equal(changes.length, 1)
  db.clearProfile('a')
  assert.deepEqual(lists.query('a'), [])
})
