import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { engagementScores } from '../../src/main/arcSwitch/engagement'
import { readHistorySource } from '../../src/main/historySource'
import { LibraryDB } from '../../src/main/storage'
import { decayedScore, scoreLifetime } from '../../src/main/visitScores'
import { historyPriorities } from '../../src/shared/historyPriority'
import { chromiumTime, createHistoryFile } from '../chromiumHistory'

const hour = 3600000
const now = Date.now() - 400
const url = 'https://post.test/first'
const second = 'https://post.test/other'
const third = 'https://mail.test/third'
const title = 'Letters'
const choice = (points = 12, then = now - 30000, today = 3) => ({
  setting: { rawScore: points, pointsAddedToday: today, lastEngagementTime: Number(chromiumTime(then)) },
})
const read = (site_engagement: unknown) =>
  engagementScores({ profile: { content_settings: { exceptions: { site_engagement } } } }, now)
const site = 'https://post.test:443,*'

test('Switch normalizes only active scores for exact web origins and keeps the decay boundary', () => {
  const values = read({
    [site]: choice(50, now - 2 * hour),
    'http://127.0.0.1:6789,*': choice(3, now, 3),
    'https://mail.test:443,*': choice(80, now - 26 * hour, 12),
    'https://[*.]post.test:443,*': choice(),
    'https://post.test:443,https://frame.test:443': choice(),
    'https://post.test:443/path,*': choice(),
    'https://bad@post.test:443,*': choice(),
    'https://other.test:*,*': choice(),
    'file://local:443,*': choice(),
    'https://legacy.test:443,*': choice(100, now - scoreLifetime),
    'https://future.test:443,*': choice(10, now + 90000),
  })
  assert.equal(values.size, 3)
  assert.equal(values.get('https://post.test')?.points, 49.2)
  assert.equal(values.get('https://mail.test')?.today, 0)
  assert.deepEqual(values.get('http://127.0.0.1:6789'), { points: 3, asOf: now, today: 3 })
  assert.equal(decayedScore(10, now - 2 * hour + 1, now), 10)
  assert.equal(decayedScore(10, now - 4 * hour, now), 10 * 0.984 ** 2)
  assert.equal(decayedScore(100, now - scoreLifetime, now), 0)
  assert.equal(decayedScore(10, now + 1, now), 10)
  for (const entry of [
    choice(101),
    choice(NaN),
    choice(0.01),
    choice(1, now, 16),
    choice(2, now, -1),
    null,
    {},
    { setting: { rawScore: '12', lastEngagementTime: 123 } },
  ]) {
    assert.equal(read({ [site]: entry }).size, 0)
  }
})

test('one score is attached to the latest successful visit and omitted from unrelated history', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'arc-score-'))
  const path = join(dir, 'History')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  createHistoryFile(path)
  const db = new DatabaseSync(path)
  try {
    db.exec('CREATE TABLE context_annotations(visit_id INTEGER PRIMARY KEY, response_code INTEGER)')
    const insert = db.prepare('INSERT INTO urls VALUES(?,?,?,0)')
    const visit = db.prepare('INSERT INTO visits VALUES(?,?,?,0)')
    insert.run(901, url, title)
    insert.run(902, second, title)
    insert.run(903, third, title)
    visit.run(901, 901, chromiumTime(now - 60000))
    visit.run(902, 902, chromiumTime(now - 45000))
    visit.run(903, 901, chromiumTime(now - 30000))
    visit.run(904, 903, chromiumTime(now - 10000))
    db.exec('INSERT INTO context_annotations VALUES(903,502),(904,403)')
  } finally {
    db.close()
  }
  const choices = read({
    [site]: choice(),
    'https://elsewhere.test:443,*': choice(),
    'https://mail.test:443,*': choice(),
  })
  const rows = [...readHistorySource(path, now, choices).rows()]
  const scored = rows.filter((r) => r.siteScore)
  assert.equal(scored.length, 1)
  assert.equal(scored[0].url, second)
  assert.equal(scored[0].time, now - 45000)
  assert.equal(scored[0].siteScore?.points, 12)
  assert.equal(
    [...readHistorySource(path, now).rows()].some((r) => r.siteScore),
    false,
  )
  const library = new LibraryDB()
  t.after(() => library.close())
  library.visits.merge('A', rows)
  const scores = async () => await library.commandPages(1, 'A', 'Letters')
  const entries = (await scores()).history
  assert.deepEqual(
    entries.filter((r) => r.url === url || r.url === second).map((r) => r.siteEngagement),
    [12, 12],
  )
  assert.equal(
    library.history('A', 'Letters').some((r) => r.siteEngagement),
    false,
  )
  library.removeHistory('A', second)
  assert.equal(
    (await scores()).history.some((r) => r.siteEngagement),
    false,
  )
})

test('site scores follow successful deliberate navigations, daily and overall limits, Profiles and partial deletion', async (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const profile = 'Personal'
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  const at = Math.min(now, first.getTime() + hour)
  const scores = async (id = profile) => (await db.commandPages(1, id, title)).history
  const get = async (id = profile) => (await scores(id)).find((r) => r.url === url)?.siteEngagement
  for (const id of [profile, 'Work']) {
    db.visit(id, { url, title }, true, at - 45, 'link')
    db.visit(id, { url: third, title }, true, at - 40, 'form_submit')
  }
  db.visit(profile, { url: second, title }, true, at - 30, 'reload')
  db.visit(profile, { url: second, title }, true, at - 20, 'typed', true)
  db.visit(profile, { url: second, title }, true, at - 10, 'typed', false, { indirect: true })
  assert.equal(await get(), undefined)
  db.visit(profile, { url: second, title }, true, now - 5, 'typed')
  assert.equal(await get(), 3)
  assert.equal(await get('Work'), undefined)
  for (let i = 0; i < 16; i++) db.visit(profile, { url: second, title }, true, now + i, 'generated')
  assert.equal(await get(), 15)
  const other = (await scores()).find((r) => r.url === third)!
  const match = (await scores()).find((r) => r.url === url)!
  assert.equal(other.siteEngagement, undefined)
  assert.equal(historyPriorities([other, match], now)[0].row.url, url)
  db.visits.forgetRange(profile, at - 45, at - 44)
  assert.equal(
    (await scores()).some((r) => r.siteEngagement),
    false,
  )
  const four = { url: 'https://mail.test/limit', title }
  db.visits.merge(profile, [{ ...four, time: now - 2, siteScore: { points: 99, asOf: now, today: 12 } }])
  db.visit(profile, four, true, now + 1, 'auto_bookmark')
  assert.equal((await scores()).find((r) => r.url === third)?.siteEngagement, 100)
  db.removeHistory(profile, four.url)
  assert.equal((await scores()).find((r) => r.url === third)?.siteEngagement, undefined)
})

test('an inconsistent imported daily cap cannot block a fresh navigation after decay', (t) => {
  const db = new LibraryDB()
  t.after(() => db.close())
  const day = new Date(now)
  day.setHours(8, 0, 0, 0)
  const time = day.getTime()
  db.visits.merge('Work', [{ url, title, time, siteScore: { points: 0.5, asOf: time, today: 15 } }])
  db.visit('Work', { url: second, title }, true, time + 3 * hour, 'typed')
  assert.equal(db.history('Work').length, 2)
})
