import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { historyAnswer, type VisitItem } from '../../src/main/extensionHistoryQuery'
import { historyFailure, readHistorySource } from '../../src/main/historySource'
import { LibraryDB } from '../../src/main/storage'
import { garden, base, last, createHistoryFile, chromiumTime } from '../chromiumHistory'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'arc-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'History ? #% 🕰')
  createHistoryFile(path)
  return { dir, path }
}

test('Chromium timestamps, redirects, subframes, hidden addresses and credentialed URLs are filtered in a read-only preview', (t) => {
  const { dir, path } = fixture(t)
  const before = readFileSync(path)
  const info = readHistorySource(path)
  assert.deepEqual(info.preview, { pages: 2, visits: 4, first: base, last })
  assert.deepEqual(
    [...info.rows()].map((v) => [v.url, v.time]),
    [
      [garden, base],
      [garden, last],
      ['https://journals.example/rome', base + 20],
      ['https://journals.example/rome', base + 40],
    ],
  )
  assert.deepEqual(
    [...info.rows()].map((v) => v.transition),
    ['typed', undefined, 'typed', undefined],
  )
  assert.deepEqual(before, readFileSync(path))
  assert.equal(readdirSync(dir).length, 1)
})

test('merging old visits preserves a newer title and icon, same-day counts, independent Profiles and per-day removal', (t) => {
  const { path } = fixture(t)
  const db = new LibraryDB()
  t.after(() => db.close())
  const rows = [...readHistorySource(path).rows()]
  const favicon = 'data:image/png;base64,XYZ'
  db.visit('a', { title: 'Updated', url: garden, favicon }, true, last + 30)
  assert.equal(db.visits.merge('a', rows), 4)
  assert.equal(db.visits.merge('a', rows), 0)
  assert.equal(db.history('b').length, 0)
  assert.equal(db.visits.merge('b', rows), 4)
  assert.equal(db.history('b')[0].title, 'Orto Botanico')
  assert.equal(db.history('b')[0].visits, 2)
  assert.deepEqual(
    { ...db.history('a')[0] },
    {
      title: 'Updated',
      favicon,
      lastVisit: last + 30,
      visits: 3,
      url: garden,
    },
  )
  const page = db.visits.list({ profileId: 'a' })
  assert.equal(page.total, 3)
  assert.deepEqual(
    page.entries.map((x) => [x.title, x.visits]),
    [
      ['Updated', 2],
      ['A Roman Holiday', 2],
      ['Orto Botanico', 1],
    ],
  )
  db.visits.forget('a', [page.entries[0]])
  assert.equal(db.history('a', 'gardens')[0].title, 'Orto Botanico')
  assert.equal(db.history('b')[0].visits, 2)
  assert.equal(db.visits.merge('a', rows), 1)
  assert.equal(db.history('a', 'gardens')[0].visits, 2)
})

test('rejects symlinks, active write-ahead logs, views and generated columns without exposing the path', (t) => {
  const { dir, path } = fixture(t)
  const reject = (path: string) => {
    assert.throws(
      () => readHistorySource(path),
      (error) => !historyFailure(error).includes(dir),
    )
  }
  if (process.platform !== 'win32') {
    const link = join(dir, 'alias')
    symlinkSync(path, link)
    reject(link)
  }
  const file = new DatabaseSync(path)
  try {
    file.exec(`ALTER TABLE urls RENAME TO saved; CREATE VIEW urls AS SELECT * FROM saved;`)
    reject(path)
    file.exec(
      `DROP VIEW urls; CREATE TABLE urls(id INTEGER PRIMARY KEY,url TEXT,title TEXT GENERATED ALWAYS AS ('title'),hidden INTEGER)`,
    )
    reject(path)
    file.exec(
      'DROP TABLE urls; CREATE TABLE urls(id INTEGER PRIMARY KEY DESC,url TEXT,title TEXT,hidden INTEGER)',
    )
    reject(path)
    file.exec('DROP TABLE urls; ALTER TABLE saved RENAME TO urls;')
  } finally {
    file.close()
  }
  writeFileSync(path + '-wal', 'active')
  assert.throws(() => readHistorySource(path), /Quit the source browser/)
  const invalid = join(dir, 'invalid')
  writeFileSync(invalid, 'no database')
  reject(invalid)
})

test('core transition kinds survive restart, merging, retitling, selective removal and Profile cleanup', (t) => {
  const { dir, path } = fixture(t)
  const rows = [...readHistorySource(path).rows()]
  const first = new LibraryDB(dir)
  first.visits.merge('a', rows)
  first.visits.merge('b', rows)
  first.close()
  const db = new LibraryDB(dir)
  t.after(() => db.close())
  const source = new DatabaseSync(join(dir, 'Library.sqlite'), { readOnly: true })
  t.after(() => source.close())
  const types = () =>
    source
      .prepare('SELECT visited,kind FROM visitTypes WHERE profile=? ORDER BY visited')
      .all('a')
      .map((v) => [v.visited, v.kind])
  assert.equal(db.visits.merge('a', rows), 0)
  assert.deepEqual(types(), [
    [base, 1],
    [base + 20, 1],
  ])
  db.visit('a', { url: garden, title: 'Reload' }, true, last + 1, 'reload')
  db.visit('a', { url: garden, title: 'Updated' }, false, last + 2, 'typed')
  assert.deepEqual(types(), [
    [base, 1],
    [base + 20, 1],
    [last + 1, 8],
  ])
  db.visits.forget('a', [{ url: garden, firstVisit: base, lastVisit: base }])
  assert.deepEqual(types(), [
    [base + 20, 1],
    [last + 1, 8],
  ])
  db.removeHistory('a', undefined, last)
  assert.deepEqual(types(), [[base + 20, 1]])
  db.removeHistory('a')
  assert.deepEqual(types(), [])
  assert.equal(source.prepare('SELECT count(*) n FROM visitTypes').get()?.n, 2)
  assert.deepEqual(source.prepare('PRAGMA foreign_key_check').all(), [])
})

test('a bulk update coalesces one day without losing out-of-order visits, retries or the actual latest title', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const url = garden
  const rows = [
    { url, title: 'Newest', time: last + 4, transition: 'typed' as const },
    { url, title: 'Old', time: last, transition: 'generated' as const },
    { url, title: 'Duplicate', time: last + 4 },
    { url, title: 'Missed meeting', time: last + 2, transition: 'reload' as const },
    { url, title: 'Earlier', time: base },
    { url: 'https://other.example/', title: 'Another', time: last },
    { url, title: 'Older', time: last + 1 },
  ]
  assert.equal(db.visits.merge('a', rows), 6)
  assert.equal(db.visits.merge('a', rows), 0)
  assert.deepEqual(
    db.history('a', 'gardens').map((r) => [r.title, r.visits, r.lastVisit]),
    [['Newest', 5, last + 4]],
  )
  const typed = () => db.history('a', 'gardens', 10, 0, true)[0].typedCount
  assert.equal(typed(), 1)
  assert.equal(db.history('a', 'gardens')[0].typedCount, undefined)
  const page = db.visits.list({ profileId: 'a', query: 'gardens' })
  assert.deepEqual(
    page.entries.map((r) => [r.title, r.firstVisit, r.lastVisit, r.visits]),
    [
      ['Newest', last, last + 4, 4],
      ['Earlier', base, base, 1],
    ],
  )
  db.visits.forget('a', [{ url, firstVisit: last + 3, lastVisit: last + 4 }])
  assert.equal(db.history('a', 'gardens')[0].title, 'Missed meeting')
  assert.equal(typed(), 0)
  assert.throws(() =>
    db.visits.merge('a', [
      { url, title: 'Bad batch', time: last + 5 },
      { url, title: null!, time: last + 6 },
    ]),
  )
  assert.equal(db.history('a', 'gardens')[0].visits, 4)
  assert.equal(db.visits.merge('a', rows), 1)
  assert.equal(db.history('a', 'gardens')[0].title, 'Newest')
  assert.equal(typed(), 1)
})

test('the switch keeps unannotated visits but ignores 404s and remembers URLs that only returned errors', (t) => {
  const { path } = fixture(t)
  const source = new DatabaseSync(path)
  source.exec(`
    CREATE TABLE context_annotations(visit_id INTEGER PRIMARY KEY, response_code INTEGER, unrelated TEXT);
    INSERT INTO context_annotations VALUES(3,404,'private'),(5,503,'private'),(6,403,'private');
  `)
  source.close()
  const before = readFileSync(path)
  const info = readHistorySource(path)
  assert.equal(info.preview.visits, 3)
  assert.equal(info.visitTitle(garden, last), undefined)
  const rows = [...info.rows()]
  assert.deepEqual(
    rows.map(({ time, failed }) => [time, failed]),
    [
      [base, undefined],
      [base + 20, true],
      [base + 40, true],
    ],
  )
  assert.equal(JSON.stringify(rows).includes('private'), false)
  const db = new LibraryDB()
  t.after(() => db.close())
  assert.equal(db.visits.merge('main', rows), 3)
  assert.equal(db.visits.merge('main', rows), 0)
  assert.deepEqual(
    db.history('main').map(({ url }) => url),
    [garden],
  )
  assert.equal(db.visits.list({ profileId: 'main' }).total, 2)
  assert.deepEqual(readFileSync(path), before)
})

test('old and nonstandard annotation tables cannot trigger broad joins or generated fields', (t) => {
  const { path } = fixture(t)
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  for (const definition of [
    'visit_id INTEGER PRIMARY KEY, tab_id INTEGER',
    'visit_id INTEGER, response_code INTEGER',
    'visit_id INTEGER PRIMARY KEY, response_code INTEGER GENERATED ALWAYS AS (404)',
    'visit_id INTEGER PRIMARY KEY DESC, response_code INTEGER',
    'visit_id INTEGER, response_code INTEGER, x INTEGER, PRIMARY KEY(visit_id,x)',
  ]) {
    db.exec(
      'DROP TABLE IF EXISTS context_annotations; CREATE TABLE context_annotations(' +
        definition +
        '); INSERT INTO context_annotations(visit_id) VALUES(3)',
    )
    assert.equal(readHistorySource(path).preview.visits, 4, definition)
  }
})

test('a scored redirect destination keeps its transition but only receives Chromium’s actual typed credit', (t) => {
  const { dir, path } = fixture(t)
  const source = new DatabaseSync(path)
  // Chrome 159 records these flags for typing /jump followed by a 302 to
  // /final. A direct HTTP → HTTPS upgrade can transfer credit instead.
  source.exec(`
    ALTER TABLE visits ADD COLUMN incremented_omnibox_typed_score BOOLEAN DEFAULT FALSE NOT NULL;
    UPDATE visits SET incremented_omnibox_typed_score=1 WHERE id IN (1,4);
  `)
  const url = 'https://journals.example/rome'
  const upgrade = base + 50
  source
    .prepare(
      `INSERT INTO visits(url,visit_time,transition,incremented_omnibox_typed_score)
    VALUES(2,?,-1476395007,1)`,
    )
    .run(chromiumTime(upgrade))
  source.close()
  const before = readFileSync(path)
  const rows = [...readHistorySource(path).rows()]
  assert.deepEqual(readFileSync(path), before)
  const first = new LibraryDB(dir)
  try {
    assert.equal(first.visits.merge('a', rows), 5)
    assert.equal(first.visits.merge('a', rows), 0)
    first.visits.merge('b', rows)
  } finally {
    first.close()
  }
  const db = new LibraryDB(dir)
  t.after(() => db.close())
  const typed = (id: string, query = 'Rome') => db.history(id, query, 10, 0, true)[0]?.typedCount
  assert.equal(typed('a'), 1)
  assert.equal(typed('a', 'botanico'), 1)
  const persisted = new DatabaseSync(join(dir, 'Library.sqlite'), { readOnly: true })
  t.after(() => persisted.close())
  const pages = historyAnswer(persisted, {
    op: 'search',
    profile: 'a',
    words: ['rome'],
    start: 0,
    limit: 8,
  }) as chrome.history.HistoryItem[]
  assert.deepEqual(
    pages.map((page) => [page.url, page.typedCount, page.visitCount]),
    [[url, 1, 3]],
  )
  const visits = historyAnswer(persisted, {
    op: 'visits',
    profile: 'a',
    url,
  }) as chrome.history.VisitItem[]
  assert.deepEqual(
    visits.map((v) => v.transition),
    ['typed', 'link', 'typed'],
  )
  db.visits.forget('a', [{ url, firstVisit: upgrade, lastVisit: upgrade }])
  assert.equal(typed('a'), 0)
  assert.equal(typed('b'), 1)
  db.visits.forget('a', [{ url, firstVisit: base + 20, lastVisit: base + 20 }])
  assert.equal(typed('a'), 0)
  db.visit('a', { url, title: 'A Roman Holiday' }, true, last, 'typed')
  assert.equal(typed('a'), 1)
  db.removeHistory('b')
  assert.equal(typed('b'), undefined)
})

test('old History files exclude typed redirects and Back or Forward from autocomplete credit', (t) => {
  const { path } = fixture(t)
  const source = new DatabaseSync(path)
  source
    .prepare('INSERT INTO visits(url,visit_time,transition) VALUES (1,?,?)')
    .run(chromiumTime(base + 400), 0x31000001)
  source.close()
  const db = new LibraryDB()
  t.after(() => db.close())
  const rows = [...readHistorySource(path).rows()]
  db.visits.merge('a', rows)
  assert.equal(db.history('a', 'rome', 10, 0, true)[0].typedCount, 0)
  assert.equal(db.history('a', 'botanico', 10, 0, true)[0].typedCount, 1)
  assert.equal(rows.filter((row) => row.transition === 'typed').length, 3)
  assert.deepEqual(
    rows.filter((row) => row.indirect).map((row) => row.time),
    [base + 400, base + 20],
  )
})

test('reloads stay in the log but cannot displace a repeat visit from the top of a ranked search', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const one = { url: 'https://auto.example/', title: 'Botanical Études 1' }
  const many = { url: 'https://manual.example/', title: 'Botanical Études 2' }
  const third = { url: 'https://third.example/', title: 'Botanical Études 3' }
  db.visits.merge('a', [
    { ...one, time: last, transition: 'typed' },
    ...Array.from({ length: 80 }, (_, i) => ({
      ...one,
      time: last + i + 1,
      transition: 'reload' as const,
    })),
    { ...many, time: last + 10 },
    { ...many, time: last + 18 },
    { ...many, time: last + 23 },
    { ...third, time: last + 30 },
    { ...third, time: last + 31 },
  ])
  const ranked = (query: string, limit = 1, offset = 0) =>
    db.history('a', query, limit, offset, true).map(({ url, visits }) => [url, visits])
  for (const query of ['botanical', 'études', '']) {
    assert.deepEqual(ranked(query), [[many.url, 3]])
    assert.deepEqual(ranked(query, 2), [
      [many.url, 3],
      [third.url, 2],
    ])
    assert.deepEqual(ranked(query, 1, 1), [[third.url, 2]])
    assert.deepEqual(ranked(query, 1, 2), [[one.url, 1]])
    assert.deepEqual(ranked(query, 0), [])
  }
  assert.equal(db.history('a', 'auto')[0].visits, 81)
  assert.equal(db.visits.list({ profileId: 'a', query: 'auto' }).entries[0].visits, 81)
  db.visits.forget('a', [{ url: one.url, firstVisit: last, lastVisit: last }])
  assert.deepEqual(ranked('auto'), [[one.url, 1]])
  db.visit('a', one, true, last + 105)
  assert.deepEqual(ranked('auto'), [[one.url, 2]])
  db.visits.forget('a', [{ url: one.url, firstVisit: last + 1, lastVisit: last + 80 }])
  assert.deepEqual(ranked('auto'), [[one.url, 1]])
})

test('paged ranked searches keep tied addresses in the same order as the first page', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  for (let i = 24; i > 0; i--) {
    const page = {
      title: 'Botanical Études ' + String(i).padStart(2, '0'),
      url: 'https://auto.example/' + (25 - i),
    }
    db.visit('a', page, true, base)
    if (i % 2 === 0) db.visit('a', page, true, base + 4, 'reload')
    if (i % 3 === 0) db.visit('a', page, true, base + 10, 'reload')
  }
  for (const q of ['auto', 'études']) {
    const all = db.history('a', q, 24, 0, true)
    const paged = Array.from({ length: 5 }, (_, i) => db.history('a', q, 5, i * 5, true)).flat()
    assert.equal(all.length, 24)
    assert.deepEqual(paged, all)
  }
})

test('synced visits retain their locality through a merge and restart without carrying source device identifiers', (t) => {
  const { dir, path } = fixture(t)
  const marker = 'synthetic-device-tag'
  const source = new DatabaseSync(path)
  try {
    source.exec('ALTER TABLE visits ADD COLUMN originator_cache_guid TEXT')
    const update = source.prepare('UPDATE visits SET originator_cache_guid = ? WHERE visit_time = ?')
    update.run(marker, chromiumTime(last))
    update.run('', chromiumTime(base))
  } finally {
    source.close()
  }
  const before = readFileSync(path)
  const data = readHistorySource(path)
  const rows = [...data.rows()]
  assert.ok(!JSON.stringify(rows).includes(marker))
  const first = new LibraryDB(dir)
  try {
    assert.equal(first.visits.merge('main', rows), 4)
    assert.equal(first.visits.merge('main', rows), 0)
    first.visit('work', { url: garden, title: 'Local' }, true, last)
    first.visit('main', { url: garden, title: 'Retitled' }, false, last + 1)
  } finally {
    first.close()
  }
  const db = new LibraryDB(dir)
  t.after(() => db.close())
  const persisted = new DatabaseSync(join(dir, 'Library.sqlite'), { readOnly: true })
  t.after(() => persisted.close())
  assert.equal(readFileSync(join(dir, 'Library.sqlite')).includes(marker), false)
  const local = (profile: string) => {
    const visits = historyAnswer(persisted, {
      op: 'visits',
      profile,
      url: garden,
    }) as VisitItem[]
    return visits.map((v) => [v.visitTime, v.isLocal])
  }
  assert.deepEqual(local('main'), [
    [base, true],
    [last, false],
  ])
  assert.deepEqual(local('work'), [[last, true]])
  db.visits.forget('main', [{ url: garden, firstVisit: last, lastVisit: last }])
  db.visit('main', { url: garden, title: 'Fresh visit' }, true, last)
  assert.deepEqual(local('main'), [
    [base, true],
    [last, true],
  ])
  assert.deepEqual(before, readFileSync(path))
})

test('History connects only accepted earlier visits, across URL batches, within one Profile, and forgets either end', async (t) => {
  const { path } = fixture(t)
  const file = new DatabaseSync(path)
  try {
    file.exec(`
      ALTER TABLE visits ADD COLUMN from_visit INTEGER;
      UPDATE visits SET from_visit=1 WHERE id=5;
      UPDATE visits SET from_visit=5 WHERE id=6;
      UPDATE visits SET from_visit=2 WHERE id=1;
    `)
    const enter = file.prepare(
      'INSERT INTO visits(url,visit_time,transition,from_visit) VALUES (?,?,0,?)',
    )
    let time = base + 100
    // Redirect, hidden, local file, credentials, subframe, later timestamp,
    // a missing parent and integers outside JavaScript’s exact range.
    for (const parent of [4, 7, 8, 9, 10, 3, 0, 'not a number', 2n ** 57n])
      enter.run(1, chromiumTime(time++), parent)
    const previous = enter.run(1, chromiumTime(time), 6).lastInsertRowid
    enter.run(2, chromiumTime(time), previous)
    enter.run(2, chromiumTime(time + 1), Number(previous) + 2)
    enter.run(1, chromiumTime(time + 2), 0)
  } finally {
    file.close()
  }
  const before = readFileSync(path)
  const data = readHistorySource(path)
  const rows = [...data.rows()]
  const pairs = [...data.referrals()].flat()
  const rome = 'https://journals.example/rome'
  assert.deepEqual(pairs, [
    { url: rome, time: base + 20, fromURL: garden, fromTime: base },
    { url: rome, time: base + 40, fromURL: rome, fromTime: base + 20 },
    { url: garden, time: base + 109, fromURL: rome, fromTime: base + 40 },
  ])
  assert.equal(data.preview.links, pairs.length)
  assert.deepEqual([...data.referrals()].flat(), pairs)
  assert.deepEqual(readFileSync(path), before)
  const db = new LibraryDB()
  t.after(() => db.close())
  for (const scope of ['a', 'b']) {
    db.visits.merge(
      scope,
      rows.filter((v) => v.url === garden),
    )
    // Both visits must exist in the exact receiving Profile.
    assert.equal(db.visits.mergeReferrals(scope, pairs), 0)
    db.visits.merge(
      scope,
      rows.filter((v) => v.url === rome),
    )
    assert.equal(db.visits.mergeReferrals(scope, pairs), 3)
    assert.equal(db.visits.mergeReferrals(scope, pairs), 0)
  }
  const list = (profile: string, url: string) =>
    db.queryHistory({ op: 'visits', profile, url }) as Promise<VisitItem[]>
  const start = (await list('a', garden))[0]
  const end = (await list('a', garden)).find((v) => v.visitTime === base + 109)!
  const [first, second, tie, forward] = await list('a', rome)
  assert.equal(first.referringVisitId, start.visitId)
  assert.equal(second.referringVisitId, first.visitId)
  assert.equal(end.referringVisitId, second.visitId)
  assert.equal(tie.referringVisitId, '0')
  assert.equal(forward.referringVisitId, '0')
  const bStart = (await list('b', garden))[0]
  assert.notEqual(start.visitId, bStart.visitId)
  assert.equal((await list('b', rome))[0].referringVisitId, bStart.visitId)
  db.visits.forget('a', [{ url: rome, firstVisit: base + 20, lastVisit: base + 20 }])
  assert.equal((await list('a', rome))[0].referringVisitId, '0')
  db.visit('a', { url: rome, title: 'Fresh' }, true, base + 20)
  assert.equal((await list('a', rome))[0].referringVisitId, '0')
  assert.equal((await list('a', rome))[1].referringVisitId, '0')
  assert.equal((await list('b', rome))[0].referringVisitId, bStart.visitId)
})

test('History keeps interleaved visits and sparse referring IDs across chunks and millisecond ties', (t) => {
  const { dir } = fixture(t)
  const path = join(dir, 'Long History')
  const file = new DatabaseSync(path)
  const page = (i: number) => i % 3
  const url = (i: number) => 'https://reader.example/' + page(i)
  // Large gaps and decreasing timestamps inside each group of 64. Source
  // IDs never fit into a 32-bit array and are unrelated to the local order.
  const key = (i: number) => 6_000_000_001 + i * 7
  const stamp = (i: number) => base + Math.floor(i / 64) * 100 + (63 - (i % 64))
  const count = 12_345
  const expected = new Map<string, number[]>()
  const links = []
  try {
    file.exec(`
      CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, hidden INTEGER);
      CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER,
        transition INTEGER, from_visit INTEGER);
      BEGIN;`)
    const enter = file.prepare('INSERT INTO visits VALUES(?,?,?,?,?)')
    const add = file.prepare('INSERT INTO urls VALUES(?,?,?,0)')
    for (let i = 0; i < 3; i++) add.run(i, url(i), 'Page ' + i)
    for (let i = 0; i < count; i++) {
      const target = i % 7 === 0 ? i - 1 : i % 5 === 0 ? Math.floor(i / 2) : i - 257
      const from = i % 17 === 0 ? key(i) - 1 : key(target)
      enter.run(key(i), page(i), chromiumTime(stamp(i)), i % 2, from)
      // Repeated visits to the same address in the same millisecond
      // retain the first occurrence and do not claim a new referral.
      if (i % 31 === 0) enter.run(key(i) + 1, page(i), chromiumTime(stamp(i)) + 999n, 8, from)
      if (i === 8193) enter.run(key(i) + 2, page(1), chromiumTime(stamp(1)), 8, from)
      if (!expected.has(url(i))) expected.set(url(i), [])
      expected.get(url(i))!.push(i)
      if (i % 17 !== 0 && target >= 0 && target < i && stamp(target) < stamp(i))
        links.push({ url: url(i), time: stamp(i), fromURL: url(target), fromTime: stamp(target) })
    }
    file.exec('COMMIT')
  } finally {
    file.close()
  }
  const data = readHistorySource(path)
  assert.equal(data.preview.visits, count)
  assert.equal(data.preview.pages, 3)
  assert.equal(data.visitTitle(url(0), stamp(0)), 'Page 0')
  assert.equal(data.visitTitle(url(1), stamp(12343)), 'Page 1')
  assert.equal(data.visitTitle(url(1), stamp(0)), undefined)
  assert.equal(data.visitTitle(url(2), stamp(count + 2)), undefined)
  const order = [...expected.values()].flat()
  const icons = new Map([...expected.keys()].map((address) => [address, 'icon']))
  const rows = [...data.rows(icons)]
  assert.equal(rows.filter((r) => r.favicon).length, 3)
  assert.deepEqual(
    rows.map((r) => [r.url, r.time, r.transition]),
    order.map((i) => [url(i), stamp(i), i % 2 ? 'typed' : undefined]),
  )
  const batches = [...data.referrals()]
  assert.ok(batches.every((b) => b.length > 0 && b.length <= 192))
  assert.equal(data.preview.links, links.length)
  assert.deepEqual(batches.flat(), links)
})
