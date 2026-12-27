import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LibraryDB } from '../../src/main/storage'
import { toggleVisits, visitGroups, visitKey } from '../../src/shared/visits'
import { asAddress, internalURL } from '../../src/shared/urls'
import {
  historyView,
  historyURL,
  webDocumentURL,
  webSearch,
  visitWebUI,
  webUIEntry,
} from '../../src/shared/webUI'

const url = 'https://www.raven.example/browse'
const then = new Date(2026, 10, 1, 23, 57).getTime()
const now = new Date(2026, 10, 2, 0, 3).getTime()
const old = { url, title: 'Yesterday' }
const page = { url, title: 'Today' }
const profileId = 'main'
const query = { profileId }

test('one local-day row per URL, search by its final title, stable order and one aggregate per address', () => {
  const db = new LibraryDB()
  try {
    db.visit(profileId, old, true, then)
    db.visit(profileId, page, true, now)
    db.visit(profileId, page, true, now)
    db.visit(profileId, page, true, now + 1)
    db.visit(profileId, { ...page, title: 'CAFÉ %_ Noon' }, false, now + 12)
    db.visit(profileId, { url: 'https://abc.example/', title: 'raven.example' }, true, now + 1)
    db.visit('other', old, true, then)
    db.visit(profileId, { url: 'arc://history', title: 'Ignore' }, true, now)
    const result = db.visits.list(query)
    assert.equal(result.total, 3)
    assert.equal(result.entries[0].url, 'https://abc.example/')
    const [, second, third] = result.entries
    assert.notEqual(visitKey(second), visitKey(third))
    assert.equal(second.firstVisit, now)
    assert.equal(second.lastVisit, now + 1)
    assert.equal(second.visits, 3)
    assert.equal(second.title, 'CAFÉ %_ Noon')
    assert.equal(third.title, 'Yesterday')
    assert.equal(db.history(profileId, 'raven.example').find((r) => r.url === url)?.visits, 4)
    assert.equal(db.visits.list({ ...query, site: 'raven.example' }).total, 2)
    assert.deepEqual(db.visits.list({ ...query, query: 'café noon %_' }).entries, [second])
    assert.equal(db.visits.list({ ...query, query: 'Today' }).total, 0)
    assert.equal(db.visits.list({ ...query, query: "' OR 1=1 --" }).total, 0)
    assert.deepEqual(db.visits.list({ ...query, offset: 1, limit: 1 }), { total: 3, entries: [second] })
    assert.deepEqual(db.visits.list({ ...query, query: 'yesterday' }).entries, [third])
    assert.deepEqual(db.visits.list({ ...query, offset: 20 }), { total: 3, entries: [] })
  } finally {
    db.close()
  }
})

test('bulk removal is atomic, Profile scoped, and spares new visits after the confirmation opened', () => {
  const db = new LibraryDB()
  try {
    db.visit(profileId, old, true, then)
    db.visit(profileId, page, true, now)
    db.visit('other', page, true, now)
    const selected = db.visits.list(query).entries[0]
    db.visit(profileId, { ...page, title: 'Next' }, true, now + 1)
    assert.throws(() => db.visits.forget(profileId, [selected, { ...selected, lastVisit: NaN }]))
    assert.equal(db.history(profileId)[0].visits, 3)
    assert.deepEqual([...db.visits.forget(profileId, [selected])], [url])
    assert.equal(db.history(profileId)[0].visits, 2)
    assert.equal(db.visits.list(query).entries[0].title, 'Next')
    assert.equal(db.visits.list({ profileId: 'other' }).total, 1)
    db.removeHistory(profileId, undefined, now)
    assert.deepEqual(
      db.history(profileId).map((v) => [v.title, v.visits, v.lastVisit]),
      [['Yesterday', 1, then]],
    )
    db.removeHistory(profileId, url)
    assert.equal(db.visits.list(query).total, 0)
    db.visit(profileId, page, true, now)
    assert.equal(db.visits.list(query).entries[0].visits, 1)
    db.clearProfile(profileId)
    assert.equal(db.history(profileId).length, 0)
    assert.equal(db.visits.list(query).total, 0)
    assert.equal(db.visits.list({ profileId: 'other' }).total, 1)
  } finally {
    db.close()
  }
})

test('old libraries retain the known time and weight without inventing earlier dates or resurrecting deleted items', () => {
  const dir = mkdtempSync(join(tmpdir(), 'visits-'))
  try {
    const legacy = new DatabaseSync(join(dir, 'Library.sqlite'))
    legacy.exec(
      'CREATE TABLE history(profile TEXT, url TEXT, title TEXT, favicon TEXT, lastVisit INTEGER, visits INTEGER, PRIMARY KEY(profile,url))',
    )
    legacy
      .prepare('INSERT INTO history VALUES (?,?,?,?,?,?)')
      .run(profileId, url, 'Old entry', null, then, 8)
    legacy.close()
    const first = new LibraryDB(dir)
    const { entries, total } = first.visits.list(query)
    assert.equal(total, 1)
    assert.equal(entries[0].firstVisit, then)
    assert.equal(entries[0].visits, 8)
    first.visit(profileId, page, true, now)
    first.close()
    const next = new LibraryDB(dir)
    assert.equal(next.history(profileId)[0].visits, 9)
    assert.equal(next.visits.list(query).total, 2)
    next.visits.forget(profileId, entries)
    next.close()
    const reopened = new LibraryDB(dir)
    assert.equal(reopened.visits.list(query).total, 1)
    assert.equal(reopened.history(profileId)[0].visits, 1)
    reopened.close()
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('canonical History routes accept the three local views and bounded local searches', () => {
  assert.equal(historyView('ARC://HISTORY/'), 'date')
  assert.equal(historyView('arc://history/grouped/'), 'grouped')
  assert.equal(asAddress('chrome://history/'), 'arc://history')
  assert.equal(asAddress('chrome://history/Grouped'), 'arc://history/grouped')
  assert.equal(asAddress('arc://HISTORY/syncedtabs'), 'arc://history/syncedTabs')
  assert.equal(asAddress('chrome://history?q=C%2B%2B%20tips'), 'arc://history/?q=C%2B%2B+tips')
  assert.equal(
    asAddress('arc://history/grouped/?q=host:raven.example'),
    'arc://history/grouped?q=host%3Araven.example',
  )
  assert.equal(historyView('arc://history/grouped?q=bird'), 'grouped')
  assert.equal(historyURL('date', 'winter garden'), 'arc://history/?q=winter+garden')
  assert.equal(
    asAddress('chrome://settings/?search=caf%C3%A9+%26+tea'),
    'arc://settings/?search=caf%C3%A9+%26+tea',
  )
  for (const path of [
    '/?q=bad%',
    '/?q=%00',
    '/?q=%0d',
    '?q=%FF',
    '?q=1&q=2',
    '/syncedTabs?q=test',
    '?search=x',
    '?q=' + 'a'.repeat(2049),
    '#hidden',
    '/remote',
    '/grouped/page',
    'evil',
    '/%2e%2e',
  ]) {
    assert.equal(historyView('arc://history' + path), undefined)
    assert.equal(internalURL('arc://history' + path), false)
    assert.equal(asAddress('chrome://history' + path), null)
  }
})

test('shifting a selection follows the displayed order and day rows retain distinct keys', () => {
  const rows = [now, then, then - 5].map((time, i) => ({
    ...page,
    url: i === 1 ? 'https://beach.example/' : url,
    visits: 1,
    lastVisit: time,
    firstVisit: time,
  }))
  const byDate = visitGroups(rows, false, '', rows.length, new Date(now))
  assert.match(byDate[0].label, /^Today - /)
  assert.match(byDate[1].label, /^Yesterday - /)
  const bySite = visitGroups(rows, true, '', rows.length)
  assert.deepEqual(
    bySite.map((group) => group.label),
    ['raven.example', 'beach.example'],
  )
  const displayed = bySite.flatMap((group) => group.rows)
  const [a, b, c] = rows.map(visitKey)
  const selected = toggleVisits(new Set([a]), displayed, c, a)
  assert.deepEqual(selected, new Set([a, c]))
  assert.deepEqual(toggleVisits(selected, displayed, a, c), new Set())
  assert.deepEqual(toggleVisits(selected, displayed, b, 'gone'), new Set([a, b, c]))
})

test('moving across time zones regroups the timestamps, including the repeated hour at the end of DST', () => {
  const initial = process.env.TZ
  const db = new LibraryDB()
  try {
    process.env.TZ = 'America/Los_Angeles'
    const times = ['2026-11-01T06:30Z', '2026-11-01T08:30Z', '2026-11-01T09:30Z'].map(Date.parse)
    // The two 1:30 am visits have different offsets. An older visit can
    // also arrive after the latest one, for example after a clock correction.
    db.visit(profileId, page, true, times[2])
    db.visit(profileId, old, true, times[0])
    db.visit(profileId, old, true, times[1])
    assert.deepEqual(
      db.visits.list(query).entries.map((x) => [x.title, x.visits]),
      [
        ['Today', 2],
        ['Yesterday', 1],
      ],
    )
    assert.equal(db.history(profileId)[0].title, 'Today')
    process.env.TZ = 'UTC'
    const { total, entries } = db.visits.list(query)
    assert.equal(total, 1)
    assert.equal(entries[0].firstVisit, times[0])
    assert.equal(entries[0].visits, 3)
    db.removeHistory(profileId, undefined, times[2])
    process.env.TZ = 'America/Los_Angeles'
    assert.deepEqual(
      db.visits.list(query).entries.map((x) => x.lastVisit),
      [times[1], times[0]],
    )
  } finally {
    db.close()
    if (initial === undefined) delete process.env.TZ
    else process.env.TZ = initial
  }
})
test('internal searches coalesce in the window stack and never enter the document address', () => {
  for (const [base, param] of [
    ['history', 'q'],
    ['history/grouped', 'q'],
    ['settings', 'search'],
  ]) {
    const current = webUIEntry('arc://' + base)!
    const first = webUIEntry(current.url + '?' + param + '=a')!
    const second = webUIEntry(current.url + '?' + param + '=a%2B+%F0%9F%9A%B2')!
    assert.equal(webDocumentURL(second.url), current.url)
    assert.equal(webSearch(second.url)?.query, 'a+ 🚲')
    const typed = visitWebUI(visitWebUI(undefined, current, first), first, second, true)
    assert.deepEqual(typed.entries, [current, second])
    assert.deepEqual(visitWebUI({ ...typed, index: 0 }, current, first).entries, [current, first])
  }
})

test('History host searches limit title and address terms to a domain and its subdomains', () => {
  const db = new LibraryDB()
  try {
    const urls = [
      'raven.example',
      'red.raven.example',
      'www.raven.example',
      'unraven.example',
      'raven.example.invalid',
      'example.org',
    ]
    for (const [i, host] of urls.entries()) {
      db.visit(
        profileId,
        { url: 'https://' + host + '/raven.example', title: i === 1 ? 'Red bird' : 'Sunlight' },
        true,
        now + i,
      )
    }
    const matches = (query: string) =>
      db.visits.list({ profileId, query }).entries.map((row) => new URL(row.url).hostname)
    assert.deepEqual(matches('host:Raven.Example'), urls.slice(0, 3).reverse())
    assert.deepEqual(matches('bird host:raven.example red'), [urls[1]])
    assert.deepEqual(matches('host:www.raven.example'), [urls[2]])
    assert.deepEqual(matches('host:.raven.example'), [urls[2], urls[1]])
    assert.deepEqual(matches('host:*.example'), [])
    assert.deepEqual(matches('host:%.example'), [])
    assert.equal(matches('raven.example').length, 6)
  } finally {
    db.close()
  }
})

test('History and the Command Bar agree on canonical accents, case and international hosts', () => {
  const db = new LibraryDB()
  const pages = [
    { url: 'https://concert.example/', title: 'Re\u0301cital CAFÉ' },
    { url: 'https://river.example/', title: 'БЕЛАЯ РЕКА' },
    { url: 'https://sun.example/', title: 'ΗΛΙΟΣ' },
    { url: 'https://xn--bcher-kva.example/', title: 'Bookshop' },
    { url: 'https://shop.example/xn--bcher-kva.example', title: 'Unrelated' },
  ]
  try {
    for (const [i, page] of pages.entries()) {
      db.visit(profileId, page, true, now + i)
      db.visit('other', { ...page, url: page.url + 'secret' }, true, now + i)
    }
    assert.equal(db.visits.list({ profileId, query: 'host:BÜCHER.example Book' }).total, 1)
    assert.equal(db.visits.list({ profileId, query: 'host:bücher.example@shop.example' }).total, 0)
    const checks: [string, number][] = [
      ['CAFE\u0301 récital', 0],
      ['récital', 0],
      ['café', 0],
      ['cafe', -1],
      ['река', 1],
      ['БЕЛАЯ ре', 1],
      ['ηλιος', 2],
      ['ηλιοσ', 2],
      ['BÜCHER', 3],
      ['bücher.example book', 3],
      ['bücher secret', -1],
    ]
    for (const [term, index] of checks) {
      const expected = index < 0 ? [] : [pages[index]]
      for (const results of [
        db.history(profileId, term),
        db.history(profileId, term, 10, 0, true),
        db.visits.list({ profileId, query: term }).entries,
      ])
        assert.deepEqual(
          results.map(({ title, url }) => ({ title, url })),
          expected,
          term,
        )
    }
  } finally {
    db.close()
  }
})

test('folded keys follow imported titles, ranking, daily undo boundaries and Profile deletion', () => {
  const db = new LibraryDB()
  const find = (term: string) => db.history(profileId, term, 10, 0, true).map((row) => row.url)
  try {
    const next = 'https://other.example/'
    const imported = [
      { url, title: 'CAFÉ', time: then },
      { url, title: 'CAFÉ', time: then + 1 },
      { url: next, title: 'Deux cafés', time: now },
    ]
    assert.equal(db.visits.merge(profileId, imported), 3)
    assert.equal(db.visits.merge(profileId, imported), 0)
    assert.deepEqual(find('café'), [url, next])
    db.visit(profileId, { url, title: 'Another day' }, true, now)
    assert.deepEqual(find('café'), [next])
    assert.equal(db.visits.list({ profileId, query: 'café' }).total, 2)
    db.visit(profileId, { url, title: 'RÉCITAL' }, false, now + 1)
    assert.deepEqual(find('récital'), [url])
    db.visits.forget(profileId, [{ url, firstVisit: now, lastVisit: now }])
    assert.deepEqual(find('récital'), [])
    assert.deepEqual(find('café'), [url, next])
    db.clearProfile(profileId)
    assert.deepEqual(find('café'), [])
    db.visit(profileId, page, true, now)
    assert.deepEqual(find('café'), [])
  } finally {
    db.close()
  }
})

test('reopening a library used by an earlier release replaces obsolete search keys and keeps counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'history-upgrade-'))
  const path = join(dir, 'Library.sqlite')
  try {
    const app = new LibraryDB(dir)
    app.visit(profileId, { url, title: 'БЕЛАЯ РЕКА' }, true, then)
    app.visit(profileId, { url, title: 'БЕЛАЯ РЕКА' }, true, then + 1)
    app.close()
    // Older builds have no registered Unicode functions when writing.
    const old = new DatabaseSync(path)
    const updated = 'Re\u0301cital'
    try {
      old.prepare('UPDATE history SET title=?').run(updated)
      old.prepare('UPDATE visitLog SET title=?').run(updated)
      old.prepare('UPDATE visitDays SET terms=?').run((updated + ' ' + url).toLowerCase())
      old
        .prepare("UPDATE prefs SET value=? WHERE key='visitZone'")
        .run(JSON.stringify(Intl.DateTimeFormat().resolvedOptions().timeZone))
    } finally {
      old.close()
    }
    const current = new LibraryDB(dir)
    try {
      assert.equal(current.history(profileId, 'река').length, 0)
      assert.equal(current.history(profileId, 'récital')[0].visits, 2)
      const day = current.visits.list({ profileId, query: 'RÉCITAL' }).entries[0]
      assert.equal(day.title, updated)
      assert.equal(day.firstVisit, then)
      assert.equal(day.visits, 2)
      current.clearProfile(profileId)
    } finally {
      current.close()
    }
    const audit = new DatabaseSync(path, { readOnly: true })
    try {
      assert.deepEqual(audit.prepare('SELECT * FROM historyWords').all(), [])
      assert.deepEqual(audit.prepare('PRAGMA foreign_key_check').all(), [])
    } finally {
      audit.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('only successful URLs qualify for completion, including after pruning, restart and simultaneous errors', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'arc-visit-status-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const errorPage = { url, title: 'Café closed' }
  const time = Date.now() - 10_000
  let db = new LibraryDB(dir)
  t.after(() => db.close())
  for (let i = 0; i < 2; i++) db.visit(profileId, errorPage, true, time, 'typed', true)
  db.visit('work', page, true, time, 'typed')
  assert.equal(db.history('work')[0].url, url)
  assert.deepEqual(db.history(profileId, 'café', 1, 0, true), [])
  assert.deepEqual(db.history(profileId, 'raven', 1, 0, true), [])
  assert.equal(db.visits.list(query).entries[0].visits, 2)
  db.close()
  db = new LibraryDB(dir)
  assert.deepEqual(db.history(profileId), [])
  db.visit(profileId, page, true, time + 1, 'typed')
  assert.equal(db.history(profileId, 'raven', 1, 0, true)[0].url, url)
  db.visit(profileId, errorPage, true, time + 2, 'keyword', true)
  assert.equal(db.history(profileId, 'café', 1, 0, true)[0].url, url)
  assert.deepEqual(await db.search(1, { profileId, keywordOrigin: 'https://www.raven.example' }), [])
  db.visits.forget(profileId, [{ url, firstVisit: time + 1, lastVisit: time + 1 }])
  assert.deepEqual(db.history(profileId), [])
  db.visit(profileId, page, true, time + 2, 'link')
  assert.equal(db.history(profileId)[0].url, url)
  db.removeHistory(profileId)
  db.visit(profileId, page, true, time, 'typed')
  assert.equal(db.history(profileId)[0].visits, 1)
  assert.equal(db.history('work')[0].visits, 1)
})
