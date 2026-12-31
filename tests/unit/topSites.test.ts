import test from 'node:test'
import assert from 'node:assert/strict'
import { redirectVisit } from '../../src/shared/redirectVisit'
import { LibraryDB } from '../../src/main/storage'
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
