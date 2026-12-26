import test from 'node:test'
import assert from 'node:assert/strict'
import { LibraryDB } from '../../src/main/storage'
import { historyRequest, historyEdit } from '../../src/main/extensionHistoryQuery'
import { visitCode, visitKind } from '../../src/shared/historyImport'

const profile = 'A'
const now = Date.UTC(2026, 1, 16, 16)
const day = 86400000
const page = { url: 'https://journals.example/rome', title: 'Rome Journal' }
const other = { url: 'https://work.example/', title: 'Journal %_ CAFÉ' }
const search = (query: Partial<chrome.history.HistoryQuery> = {}, id = profile) =>
  historyRequest(id, 'search', { text: '', ...query }, now)
const visits = (id = profile) => historyRequest(id, 'visits', { url: page.url })

test('history queries distinguish last day, open upper bound, literal words and per-URL totals', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  db.visit(profile, page, true, now - 2 * day, 'typed')
  db.visit(profile, other, true, now - day, 'generated')
  db.visit(profile, page, true, now - 5, 'reload')
  db.visit(profile, page, true, now, 'typed')
  db.visit(profile, { url: 'https://else.example/', title: 'Too old' }, true, now - day - 1)
  db.visit('B', page, true, now)
  const all = (await db.queryHistory(search())) as chrome.history.HistoryItem[]
  assert.deepEqual(
    all.map((r) => r.url),
    [page.url, other.url],
  )
  assert.match(all[0].id, /^\d+$/)
  assert.deepEqual(all[0], { id: all[0].id, ...page, lastVisitTime: now, visitCount: 3, typedCount: 2 })
  assert.deepEqual(await db.queryHistory(search({ text: '  JOURNAL %_  ' })), [all[1]])
  assert.deepEqual(await db.queryHistory(search({ text: 'ROM journals.example' })), [all[0]])
  assert.deepEqual(await db.queryHistory(search({ text: 'Café' })), [all[1]])
  assert.deepEqual(await db.queryHistory(search({ text: "' OR 1 = 1 --" })), [])
  assert.deepEqual(await db.queryHistory(search({ endTime: now - 5 })), [all[1]])
  assert.deepEqual(await db.queryHistory(search({ startTime: 0, endTime: now - day - 1 })), [all[0]])
  assert.deepEqual(await db.queryHistory(search({ endTime: now - day })), [])
  assert.deepEqual(await db.queryHistory(search({ maxResults: 1 })), [all[0]])
  const logs = (await db.queryHistory(visits())) as chrome.history.VisitItem[]
  assert.deepEqual(
    logs.map((v) => v.visitTime),
    [now - day * 2, now - 5, now],
  )
  assert.deepEqual(
    logs.map((v) => v.transition),
    ['typed', 'reload', 'typed'],
  )
  assert.equal(new Set(logs.map((v) => v.visitId)).size, 3)
  assert.ok(logs.every((v) => v.id === all[0].id && v.referringVisitId === '0'))
  assert.notEqual((await db.queryHistory(visits('B')))[0].id, all[0].id)
  db.removeHistory(profile, undefined, now - 5)
  assert.deepEqual(await db.queryHistory(visits()), [logs[0]])
  assert.deepEqual(await db.queryHistory(search({ startTime: 0, text: 'rome' })), [
    { ...all[0], lastVisitTime: now - day * 2, visitCount: 1, typedCount: 1 },
  ])
})

test('extension history observers emit only committed navigations and actual URL removals', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const events: unknown[] = []
  db.visits.watch(profile, (e) => events.push(e))
  db.visit('B', page, true, now)
  db.visits.merge(profile, [{ ...page, time: now - day, transition: 'typed' }])
  db.visit(profile, page, false, now)
  db.visit(profile, { url: 'arc://downloads', title: 'private' }, true)
  db.visit(profile, { url: 'https://user@example.com/', title: 'invalid' }, true)
  assert.deepEqual(events, [])
  db.visit(profile, page, true, now, 'reload')
  const [record] = await db.queryHistory(search())
  db.visit(profile, { ...page, title: 'Late title' }, false, now + 1)
  db.visits.forget(profile, [{ url: page.url, firstVisit: now, lastVisit: now }])
  assert.deepEqual(events, [{ type: 'onVisited', item: record }])
  db.removeHistory(profile, page.url)
  db.removeHistory(profile, page.url)
  db.removeHistory('B')
  db.removeHistory(profile)
  assert.deepEqual(events.slice(1), [
    { type: 'onVisitRemoved', item: { allHistory: false, urls: [page.url] } },
    { type: 'onVisitRemoved', item: { allHistory: true, urls: [] } },
  ])
  db.visits.watch(profile)
  db.visit(profile, page)
  assert.equal(events.length, 3)
})

test('only valid request shapes, finite times and ordinary web URLs reach the history reader', () => {
  for (const q of [
    null,
    [],
    {},
    { text: 4 },
    { text: '', maxResults: -1 },
    { text: '', maxResults: 1.2 },
    { text: '', startTime: NaN },
    { text: '', endTime: Infinity },
    { text: 'a '.repeat(33) },
  ]) {
    assert.throws(() => historyRequest(profile, 'search', q))
  }
  for (const url of [
    'file:///private',
    'arc://history',
    'https://a:b@example.com/',
    'not a URL',
    [],
    {},
    null,
  ]) {
    assert.throws(() => historyRequest(profile, 'visits', { url }))
  }
  assert.deepEqual(historyRequest(profile, 'visits', { url: 'HTTPS://EXAMPLE.COM' }), {
    profile,
    op: 'visits',
    url: 'https://example.com/',
  })
  assert.throws(() => historyEdit('deleteRange', { startTime: 42, endTime: 41 }))
  assert.throws(() => historyEdit('deleteRange', { startTime: 42 }))
  assert.throws(() => historyEdit('deleteUrl', { url: 'https://a:b@example.com/' }))
  assert.throws(() => historyEdit('addUrl', { url: 'file:///Users/' }))
  assert.throws(() => historyEdit('deleteAll', { url: 'https://example.com/' }))
  for (const code of [0, 1, 2, 5, 6, 7, 8, 9, 10]) assert.equal(visitCode(visitKind(code)), code)
  for (const code of [-1, 3, 4, 11, 0.5, '1', null]) assert.equal(visitKind(code), undefined)
})

test('bounded deletion excludes its upper edge and updates the daily ledger, counts and completion together', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  for (const at of [now - 1, now, now + 1]) db.visit(profile, page, true, at, 'typed')
  db.visit(profile, other, true, now)
  db.visit('B', other, true, now)
  assert.throws(() => db.visits.forgetRange(profile, 1, 1))
  assert.throws(() => db.visits.forgetRange(profile, 1, NaN))
  assert.deepEqual(db.visits.forgetRange(profile, now, now + 1), new Set([page.url, other.url]))
  assert.deepEqual(
    ((await db.queryHistory(visits())) as chrome.history.VisitItem[]).map((v) => v.visitTime),
    [now - 1, now + 1],
  )
  assert.equal(db.visits.list({ profileId: profile }).entries[0].visits, 2)
  assert.equal(db.history('B')[0].url, other.url)
  assert.equal(db.history(profile).length, 1)
  db.visits.addLink(profile, page.url)
  assert.equal(db.history(profile)[0].title, page.title)
  assert.equal(db.history(profile)[0].visits, 3)
})
