import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { LibraryDB } from '../../src/main/storage'
import { HistoryReader } from '../../src/main/historyReader'
import { TopSitesReader } from '../../src/main/topSitesReader'
import type { TopSitesRequest, TopSitesAnswer } from '../../src/main/topSites'

const page = { url: 'https://journal.example/rome', title: 'Journal' }
const profile = 'Personal'
const other = 'Studio'
const current = new Date(2026, 2, 1, 13).getTime()

function library(t: TestContext, read: (request: TopSitesRequest) => Promise<TopSitesAnswer>) {
  const dir = mkdtempSync(join(tmpdir(), 'arc-frequent-'))
  const db = new LibraryDB(dir)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  t.mock.timers.enable({ apis: ['Date'], now: current })
  const worker = t.mock.method(HistoryReader.prototype, 'extension', read)
  db.visit(profile, page, true, current - 20, 'typed')
  return { db, calls: () => worker.mock.callCount() }
}

test('reopening a Command Bar reuses the ranking after unrelated writes and switches between Profiles', async (t) => {
  const { db, calls } = library(t, async (req) => (req.profile === profile ? [page] : []))
  const first = db.commandSites(profile)
  db.put('window-frame', [20, 20, 900, 740])
  db.visit(other, page, true, current - 10, 'link')
  const second = db.queryTopSites(profile)
  assert.deepEqual(await first, [page.url])
  assert.deepEqual(await second, [page])
  assert.equal(calls(), 1)
  assert.deepEqual(await db.queryTopSites(other), [])
  db.visits.clear(other)
  assert.deepEqual(await db.commandSites(profile), [page.url])
  assert.equal(calls(), 2)
  db.visit(profile, { ...page, title: 'Rome' }, false, current)
  await db.queryTopSites(profile)
  assert.equal(calls(), 3)
  t.mock.timers.tick(30001)
  await db.commandSites(profile)
  assert.equal(calls(), 4)
})

test('import batches refresh the ranking once for new visits and their connections', async (t) => {
  const { db, calls } = library(t, async () => [page])
  await db.queryTopSites(profile)
  const another = { url: 'https://journal.example/culture', title: 'Culture', time: current - 10 }
  const link = { url: another.url, time: another.time, fromURL: page.url, fromTime: current - 20 }
  assert.equal(db.visits.merge(profile, [another]), 1)
  await db.queryTopSites(profile)
  assert.equal(db.visits.mergeReferrals(profile, [link]), 1)
  await db.queryTopSites(profile)
  assert.equal(calls(), 3)
  assert.equal(db.visits.merge(profile, [another]), 0)
  assert.equal(db.visits.mergeReferrals(profile, [link]), 0)
  await db.queryTopSites(profile)
  assert.equal(calls(), 3)
})

test('forgetting any visit discards all outstanding ranking snapshots from that Profile, including evicted ones', async (t) => {
  let resolve!: (result: TopSitesAnswer) => void
  const pending = new Promise<TopSitesAnswer>((done) => {
    resolve = done
  })
  const { db } = library(t, () => pending)
  const first = db.commandSites(profile)
  db.visit(profile, page, true, current - 5, 'typed')
  const later = db.queryTopSites(profile)
  const separate = db.queryTopSites(other)
  db.visits.forgetRange(profile, current - 21, current - 19)
  resolve([page])
  assert.deepEqual(await first, [])
  assert.deepEqual(await later, [])
  assert.deepEqual(await separate, [page])
  assert.deepEqual(await db.queryTopSites(profile), [page])
})

test('an in-flight result cannot restore a forgotten day, a cleared Profile or a removed Profile', async (t) => {
  const { db } = library(t, async () => [page])
  for (const action of ['day', 'url', 'clear', 'profile']) {
    db.visit(profile, page, true, current - 1, 'typed')
    const result = db.queryTopSites(profile)
    if (action === 'day')
      db.visits.forget(profile, [{ url: page.url, firstVisit: current - 30, lastVisit: current }])
    if (action === 'url') db.removeHistory(profile, page.url)
    if (action === 'clear') db.removeHistory(profile)
    if (action === 'profile') db.clearProfile(profile)
    assert.deepEqual(await result, [], action)
  }
})

test('a failed read allows another attempt, and a new local day needs a fresh result', async (t) => {
  let unavailable = true
  const { db, calls } = library(t, async () => {
    if (unavailable) throw new Error('Try again')
    return [page]
  })
  await assert.rejects(async () => db.commandSites(profile), /Try again/)
  unavailable = false
  t.mock.timers.tick(11 * 60 * 60 * 1000 - 1)
  assert.deepEqual(await db.commandSites(profile), [page.url])
  assert.equal(calls(), 2)
  t.mock.timers.tick(1)
  assert.deepEqual(await db.commandSites(profile), [page.url])
  assert.equal(calls(), 3)
})

test('a reader that failed to start does not prevent the next request from opening a fresh worker', async (t) => {
  const seen = new Set<HistoryReader>()
  const { db } = library(t, function (this: HistoryReader) {
    seen.add(this)
    if (seen.size === 1) throw Error('Reader unavailable')
    return Promise.resolve([page])
  })
  await assert.rejects(async () => db.commandSites(profile), /Reader unavailable/)
  assert.deepEqual(await db.commandSites(profile), [page.url])
})

test('only four results stay cached when working across many Profiles', async (t) => {
  const { db, calls } = library(t, async (req) => [{ ...page, title: req.profile }])
  for (let n = 0; n < 10; n++) {
    assert.deepEqual(await db.queryTopSites(String(n)), [{ ...page, title: String(n) }])
  }
  for (const n of [9, 8, 7, 6]) await db.queryTopSites(String(n))
  assert.equal(calls(), 10)
  await db.queryTopSites('5')
  assert.equal(calls(), 11)
})

test('quitting during a Top Sites lookup discards the cancelled request without a late search error', async (t) => {
  const worker = new HistoryReader('unused', () => {
    throw Error('unexpected fallback')
  })
  let cancel!: (error: Error) => void
  const pending = new Promise<TopSitesAnswer>((_resolve, reject) => {
    cancel = reject
  })
  t.mock.method(worker, 'extension', () => pending)
  t.mock.method(worker, 'close', () => cancel(Error('History search is unavailable.')))
  const reader = new TopSitesReader(() => worker)
  const first = reader.query(profile)
  const second = reader.query(other)
  reader.close()
  assert.deepEqual(await Promise.all([first, second]), [[], []])
})
