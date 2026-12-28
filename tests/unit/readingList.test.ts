import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { LibraryDB } from '../../src/main/storage'
import { type EntryChange, publicEntry } from '../../src/main/readingList'
import { articleAge, articleTitle, articleURL } from '../../src/shared/readingList'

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

test('Reading List panel slices by status and change time and ignores stale edits', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  t.mock.timers.enable({ apis: ['Date'], now: 10000 })
  const model = db.readingList
  const get = (offset = 0, hasBeenRead = false, markSeen = false) => {
    const result = model.panel('a', { kind: 'page', offset, hasBeenRead, current: first, markSeen })
    assert.notEqual(typeof result, 'string')
    if (typeof result === 'string') throw Error(result)
    return result
  }
  for (let n = 0; n < 83; n++) {
    t.mock.timers.tick(100)
    model.add('a', { url: first + n, title: 'Page ' + n, hasBeenRead: false })
  }
  model.panel('a', { kind: 'save', url: first, title: 'Highlight', icon: 'https://remote.test/path' })
  assert.equal(model.panel('a', { kind: 'save', url: first, title: 'Replacement' }), 'existing')
  const changeLog: number[] = []
  model.changed = (_, revision) => changeLog.push(revision)
  assert.equal(model.get('a', first)?.seen, false)
  const top = get(0, false, true)
  assert.deepEqual(changeLog, [])
  assert.equal(model.get('a', first)?.seen, true)
  assert.equal(model.get('a', first + 22)?.seen, true)
  assert.equal(top.current, 'unread')
  assert.equal(top.unread, 84)
  assert.equal(top.read, 0)
  assert.equal(top.entries.length, 80)
  assert.deepEqual(Object.keys(top.entries[0]).sort(), [
    'creationTime',
    'hasBeenRead',
    'lastUpdateTime',
    'title',
    'url',
  ])
  assert.deepEqual(
    get(80).entries.map((x) => x.title),
    ['Page 3', 'Page 2', 'Page 1', 'Page 0'],
  )
  assert.equal(
    model.panel('a', { kind: 'set', url: first, hasBeenRead: true, revision: top.revision }),
    'done',
  )
  assert.equal(model.panel('a', { kind: 'remove', url: first, revision: top.revision }), 'changed')
  const read = get(0, true)
  assert.equal(read.current, 'read')
  assert.deepEqual(
    read.entries.map((x) => x.title),
    ['Highlight'],
  )
  assert.equal(read.unread, 83)
  assert.equal(read.read, 1)
  t.mock.timers.tick(100)
  assert.equal(model.panel('a', { kind: 'save', url: first, title: 'Ignored' }), 'added')
  const after = get()
  assert.equal(after.entries[0].title, 'Highlight')
  assert.equal(model.panel('a', { kind: 'remove', url: first, revision: after.revision }), 'done')
  assert.equal(get().current, undefined)
  assert.deepEqual(changeLog, [85, 86, 87])
  assert.throws(() => get(-1), /offset/)
  assert.throws(() => get(30000), /offset/)
  assert.throws(() => get(1.1), /offset/)
})

test('opening a Reading List only marks existing rows seen, even across restart and ID reuse', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'reading-list-'))
  let db = new LibraryDB(home)
  t.after(() => {
    db.close()
    rmSync(home, { recursive: true, force: true })
  })
  const add = (profile: string, url: string) =>
    db.readingList.add(profile, { url, title: 'Poetry · 春', hasBeenRead: false })
  add('a', first)
  add('b', first)
  db.readingList.panel('a', { kind: 'page', offset: 0, markSeen: true, hasBeenRead: false })
  db.close()
  db = new LibraryDB(home)
  assert.equal(db.readingList.get('a', first)?.seen, true)
  assert.equal(db.readingList.query('b')[0].seen, false)
  db.readingList.update('a', { url: first, title: 'Verse' })
  assert.equal(db.readingList.get('a', first)?.hasBeenRead, false)
  assert.equal(db.readingList.query('a')[0].seen, true)
  db.readingList.remove('a', first)
  db.clearProfile('b')
  add('a', first)
  assert.equal(db.readingList.get('a', first)?.seen, false)
  db.readingList.panel('a', { kind: 'page', offset: 0, markSeen: true, hasBeenRead: false })
  add('a', last)
  assert.equal(db.readingList.get('a', last)?.seen, false)
  assert.equal(db.readingList.get('a', first)?.seen, true)
  db.clearProfile('a')
  add('a', blank)
  assert.equal(db.readingList.get('a', blank)?.seen, false)
})

test('article times use the same rounding boundaries as short elapsed time in the Chromium panel', () => {
  const age = (s: number) => articleAge(2e12, 2e12 - s * 1000)
  assert.equal(age(-1), '')
  assert.equal(age(0), '0 secs ago')
  assert.equal(age(59.49), '59 secs ago')
  assert.equal(age(59.5), '1 min ago')
  assert.equal(age(3569.9), '59 mins ago')
  assert.equal(age(3570), '1 hr ago')
  assert.equal(age(84599), '23 hrs ago')
  assert.equal(age(84600), '1 day ago')
  assert.equal(age(86400 * 492.7), '493 days ago')
})
