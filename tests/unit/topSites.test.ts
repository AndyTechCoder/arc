import test from 'node:test'
import assert from 'node:assert/strict'
import { redirectVisit } from '../../src/shared/redirectVisit'
import { LibraryDB } from '../../src/main/storage'
import { localHistoryDay } from '../../src/shared/historyImport'
import { historyPriorities } from '../../src/shared/historyPriority'

const profile = 'Personal'
const current = Date.now()
const day = 86400000
const page = { url: 'https://journal.example/rome', title: 'Journal' }

test('top sites collapse mobile and desktop aliases while returning the newest real URL and title', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const variants = [
    page.url,
    'http://www.journal.example:5555/rome',
    'https://m.journal.example/rome?a=1',
    'http://touch.journal.example/rome#garden',
    'https://mobile.journal.example/rome?route=rail#map',
  ]
  variants.forEach((url, i) =>
    db.visit(profile, { url, title: 'Page ' + i }, true, current - 1000 + i, 'typed'),
  )
  const next = { url: 'https://www.journal.example/rome/news', title: 'Latest' }
  db.visit(profile, next, true, current, 'auto_bookmark')
  db.visit('Work', page, true, current, 'typed')
  db.visit(profile, { url: 'https://search.example/', title: 'Search' }, true, current, 'generated')
  db.visit(profile, { url: 'https://other.example/', title: 'A link' }, true, current, 'link')
  db.visit(profile, { url: 'https://refresh.example/', title: 'Reload' }, true, current, 'reload')
  assert.deepEqual(await db.queryTopSites(profile), [{ url: variants[4], title: 'Page 4' }, next])
  assert.deepEqual(await db.queryTopSites('Work'), [page])
  db.removeHistory(profile, variants[4])
  assert.deepEqual(await db.queryTopSites(profile), [{ url: variants[3], title: 'Page 3' }, next])
  db.removeHistory(profile)
  assert.deepEqual(await db.queryTopSites(profile), [])
  assert.deepEqual(await db.queryTopSites('Work'), [page])
})

test('daily frequency and recency favor repeat visits over bursts and limit the list to ten pages', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const burst = { url: 'https://often.example/', title: 'Often' }
  const old = { url: 'https://old.example/', title: 'Older' }
  const untitled = { url: 'https://no-title.example/', title: '' }
  const date = new Date(current)
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - 1)
  const yesterday = date.getTime()
  for (let i = 0; i < 5; i++) db.visit(profile, burst, true, yesterday + i, 'typed')
  for (let i = 0; i < 4; i++) db.visit(profile, page, true, yesterday - i * day, 'typed')
  db.visit(profile, old, true, current - 91 * day, 'typed')
  db.visit(profile, untitled, true, current, 'typed')
  for (let i = 1; i < 20; i++)
    db.visit(
      profile,
      { url: 'https://garden.example/' + i, title: String(i) },
      true,
      yesterday - i * day,
      'auto_bookmark',
    )
  const rows = await db.queryTopSites(profile)
  assert.equal(rows.length, 10)
  assert.deepEqual(rows.slice(0, 3), [page, burst, { url: untitled.url, title: untitled.url }])
  assert.deepEqual(
    rows.slice(3).map((v) => v.title),
    ['1', '2', '3', '4', '5', '6', '7'],
  )
  assert.deepEqual(await db.queryTopSites('Personal 2'), [])
  db.removeHistory(profile, undefined, current - 90 * day)
  assert.deepEqual(await db.queryTopSites(profile), [])
})

test('failed typed pages and bookmarked sites do not create or promote a site', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  db.visit(profile, page, true, current - 3, 'typed', true)
  db.visit(profile, page, true, current - 2, 'auto_bookmark', true)
  assert.deepEqual(await db.queryTopSites(profile), [])
  db.visit(profile, page, true, current - 1, 'typed')
  db.visit(profile, { url: page.url + '?missing', title: 'Error' }, true, current, 'typed', true)
  assert.deepEqual(await db.queryTopSites(profile), [page])
})

test('a standard upgrade transfers typed credit but never invents a Top Sites visit', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const start = 'http://www.journal.example:8080/rome'
  const upgrade = redirectVisit(start, page.url, 'typed')
  assert.deepEqual(upgrade, { indirect: true })
  assert.deepEqual(redirectVisit(start, page.url, 'typed', 1), upgrade)
  assert.deepEqual(redirectVisit(start, page.url, 'typed', 2), { indirect: true, typedCredit: false })
  assert.deepEqual(redirectVisit(start, start, 'typed', 2), { indirect: true, typedCredit: false })
  assert.deepEqual(redirectVisit(start, start, 'auto_bookmark', 2), { indirect: true })
  assert.deepEqual(redirectVisit('http://m.journal.example/rome', page.url, 'typed'), upgrade)
  for (const initial of [
    'https://journal.example/news',
    'http://other.example/rome',
    'http://journal.example/rome?src=x',
    'http://journal.example/rome#place',
  ]) {
    assert.deepEqual(redirectVisit(initial, page.url, 'typed'), { indirect: true, typedCredit: false })
  }
  assert.equal(redirectVisit('https://JOURNAL.example:443/rome', page.url, 'typed'), undefined)
  assert.equal(redirectVisit(start, page.url, 'link'), undefined)
  assert.deepEqual(redirectVisit(start, page.url, 'auto_bookmark'), { indirect: true })
  db.visit(profile, page, true, current - 3, 'typed', false, upgrade)
  db.visit(
    profile,
    page,
    true,
    current - 2,
    'typed',
    false,
    redirectVisit('https://other.example/', page.url, 'typed'),
  )
  db.visit(profile, page, true, current - 1, 'auto_bookmark', false, { indirect: true })
  assert.equal(db.history(profile, 'rome', 10, 0, true)[0].typedCount, 1)
  assert.deepEqual(await db.queryTopSites(profile), [])
  db.visit(profile, page, true, current, 'typed')
  // An unrelated second event in the same millisecond keeps the first classification.
  db.visit(profile, page, true, current, 'typed', false, { indirect: true, typedCredit: false })
  assert.equal(db.history(profile, 'rome', 10, 0, true)[0].typedCount, 2)
  assert.deepEqual(await db.queryTopSites(profile), [page])
  db.visits.forget(profile, [{ url: page.url, firstVisit: current, lastVisit: current }])
  assert.deepEqual(await db.queryTopSites(profile), [])
})

test('the Command Bar receives only ranked destinations from the active Profile, without titles', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  assert.deepEqual(await db.commandSites(profile), [])
  const second = { ...page, url: page.url + '?index' }
  db.visit('Work', second, true, current - 3, 'typed')
  db.visit(profile, page, true, current - 2, 'auto_bookmark')
  db.visit(profile, second, true, current - 1, 'link')
  db.visit(profile, { ...page, url: page.url + '?old' }, true, current - 96 * day, 'typed')
  assert.deepEqual(await db.commandSites(profile), [page.url])
  assert.deepEqual(await db.commandSites('Work'), [second.url])
  db.removeHistory(profile, page.url)
  assert.deepEqual(await db.commandSites(profile), [])
})

test('most visited addresses break close ties without giving the whole host a bonus', () => {
  const older = { ...page, lastVisit: current - 2000, visits: 2 }
  const newer = { ...page, url: page.url + '?related', lastVisit: current - 100, visits: 2 }
  const rank = (urls: string[]) =>
    historyPriorities([newer, older], current, new Map(urls.map((url, i) => [url, i + 1]))).map(
      (r) => r.row.url,
    )
  assert.deepEqual(rank([]), [newer.url, older.url])
  assert.deepEqual(rank([older.url]), [older.url, newer.url])
  assert.deepEqual(rank([older.url, newer.url]), [older.url, newer.url])
  assert.deepEqual(rank([newer.url, older.url]), [newer.url, older.url])
  assert.deepEqual(rank([page.url + '?other']), rank([]))
  assert.equal(
    historyPriorities([{ ...newer, typedCount: 1 }, older], current, new Map([[older.url, 1]]))[0].row
      .url,
    newer.url,
  )
  assert.equal(
    historyPriorities(
      [newer, { ...older, lastVisit: current - 88 * day }],
      current,
      new Map([[older.url, 1]]),
    )[0].row.url,
    newer.url,
  )
})

test('Top Sites credits a chain of visits to its starting page without exposing the destinations', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const other = { url: 'https://near.test/read', title: 'Other' }
  const c = { url: 'https://third.test/link?priv=1', title: 'Private' }
  const d = { url: 'https://third.test/note?priv=2', title: 'Another' }
  const root = { url: 'https://m.journal.example/rome?start=1', title: 'First' }
  const at = (days: number, hour: number) => {
    const date = new Date(current)
    date.setDate(date.getDate() - days)
    date.setHours(hour, 0, 0, 0)
    return date.getTime()
  }
  const trail = [
    { url: c.url, time: at(3, 13), fromURL: root.url, fromTime: at(3, 12) },
    { url: d.url, time: at(1, 9), fromURL: c.url, fromTime: at(3, 13) },
  ]
  for (const id of [profile, 'Studio']) {
    db.visit(id, root, true, at(3, 12), 'typed')
    db.visit(id, c, true, at(3, 13), 'link')
    db.visit(id, d, true, at(1, 9), 'link')
    db.visit(id, other, true, at(2, 9), 'auto_bookmark')
    db.visit(id, other, true, at(1, 16), 'typed')
    assert.deepEqual(await db.queryTopSites(id), [other, root])
  }
  db.visits.mergeReferrals(profile, trail)
  assert.deepEqual(await db.queryTopSites(profile), [root, other])
  assert.deepEqual(await db.queryTopSites('Studio'), [other, root])
  assert.deepEqual(await db.commandSites(profile), [root.url, other.url])
  db.visit(profile, page, true, at(2, 12), 'typed')
  assert.deepEqual(await db.queryTopSites(profile), [page, other])
  db.removeHistory(profile, c.url)
  assert.deepEqual(await db.queryTopSites(profile), [other, page])
  db.removeHistory(profile, root.url)
  assert.deepEqual(await db.queryTopSites(profile), [other, page])
})

test('redirects, error pages, new direct visits and synced visits do not promote the referring page', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const other = { url: 'https://near.test/read', title: 'Other' }
  const base = current - 100
  db.visit(profile, page, true, base, 'typed')
  db.visit(profile, other, true, base + 1, 'typed')
  const rows = [
    { url: 'https://test.site/a', title: 'Redirect', time: base + 2, indirect: true },
    { url: 'https://test.site/b', title: 'Error', time: base + 3, failed: true },
    { url: 'https://test.site/c', title: 'Synced', time: base + 4, remote: true },
    {
      url: 'https://test.site/d',
      title: 'Typed elsewhere',
      time: base + 5,
      remote: true,
      transition: 'typed',
    },
    { ...other, time: base + 6, transition: 'typed' },
  ] as const
  db.visits.merge(profile, [...rows])
  db.visits.mergeReferrals(
    profile,
    rows.map(({ url, time }) => ({ url, time, fromURL: page.url, fromTime: base })),
  )
  assert.deepEqual(await db.queryTopSites(profile), [other, page])
  db.removeHistory(profile, other.url)
  assert.deepEqual(await db.queryTopSites(profile), [page])
})

test('a clock change at midnight leaves the first hour of the 90-day Top Sites window eligible', async (t) => {
  const prior = process.env.TZ
  try {
    process.env.TZ = 'America/Santiago'
    // The local clock jumped from 23:59 on Sep 7 to 01:00 on Sep 8.
    const now = new Date(2024, 8, 8, 12).getTime()
    t.mock.timers.enable({ apis: ['Date'], now })
    const start = new Date(2024, 5, 11, 0, 0).getTime()
    const db = new LibraryDB()
    t.after(() => db.close())
    db.visit(profile, page, true, start, 'typed')
    db.visit(profile, { url: 'https://outside.test/', title: 'Earlier' }, true, start - 1, 'typed')
    assert.deepEqual(await db.queryTopSites(profile), [page])
  } finally {
    if (prior === undefined) delete process.env.TZ
    else process.env.TZ = prior
  }
})

test('History uses local dates across both daylight saving changes and fractional offsets', () => {
  const prior = process.env.TZ
  try {
    for (const zone of [
      'America/Los_Angeles',
      'Australia/Lord_Howe',
      'Asia/Kathmandu',
      'Europe/Lisbon',
    ]) {
      process.env.TZ = zone
      for (const date of [
        [2024, 2, 10],
        [2024, 3, 7],
        [2024, 9, 6],
        [2024, 10, 3],
      ] as const) {
        const [year, month, dateOfMonth] = date
        const local = (hour: number, minute: number) =>
          localHistoryDay(new Date(year, month, dateOfMonth, hour, minute).getTime())
        assert.equal(local(0, 0), local(23, 59), zone)
        assert.equal(local(0, 0), local(0, -1) + 1, zone)
        assert.equal(local(0, 0) + 1, local(24, 0), zone)
      }
    }
  } finally {
    if (prior === undefined) delete process.env.TZ
    else process.env.TZ = prior
  }
})
