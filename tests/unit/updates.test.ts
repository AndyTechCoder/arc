import assert from 'node:assert/strict'
import test from 'node:test'
import {
  desktopWorkflow,
  latestBuild,
  selectBuild,
  retention,
  buildNotice,
  recordLaunch,
  summaryURL,
  type BuildLog,
} from '../../src/shared/updates'

const now = Date.UTC(2026, 10, 4)
const published = {
  id: 247,
  run_number: 12,
  head_sha: 'a'.repeat(40),
  head_branch: 'main',
  status: 'completed',
  conclusion: 'success',
  event: 'push',
  created_at: new Date(now).toISOString(),
  html_url: 'https://other.example.org',
}
const local = { number: 10, commit: 'c'.repeat(40) }

test('manual update checks only point to completed public main builds of this app', () => {
  const runs = [
    published,
    { ...published, id: 243, run_number: 9 },
    ...[
      { event: 'pull_request' },
      { conclusion: 'failure' },
      { status: 'queued' },
      { head_branch: 'test' },
      { id: '../' },
      { head_sha: 'bogus' },
      { created_at: 'bad date' },
    ].map((entry) => ({ ...published, id: 999, run_number: 999, ...entry })),
  ]
  assert.deepEqual(latestBuild({ workflow_runs: runs }, local, now), {
    state: 'available',
    number: 12,
    url: 'https://github.com/AndyTechCoder/arc/actions/runs/247',
  })
  assert.throws(() => latestBuild({ workflow_runs: runs.slice(2) }, local, now))
  assert.throws(() => latestBuild({ message: 'error' }, local, now))
})
test('newer app builds and matching checkouts stay current while source checkouts get an explicit link', () => {
  const feed = { workflow_runs: [published] }
  assert.equal(latestBuild(feed, { ...local, number: 13 }, now).state, 'current')
  assert.equal(latestBuild(feed, { number: 0, commit: published.head_sha }, now).state, 'current')
  assert.equal(latestBuild(feed, { ...local, number: 0 }, now).state, 'source')
  assert.equal(retention, (process.platform === 'darwin' ? 30 : 14) * 86400_000)
  assert.equal(latestBuild(feed, local, now + retention - 1).state, 'available')
  const expired = latestBuild(feed, local, now + retention)
  assert.equal(expired.state, 'failed')
  assert.equal(expired.url, desktopWorkflow)
})

test('sidebar announcements expire, ignore malformed cache records and dismiss a single build', () => {
  const latest = selectBuild({ workflow_runs: [published] }, now)
  const log: BuildLog = { latest }
  assert.deepEqual(buildNotice(log, local, now), { number: 12, kind: 'available' })
  assert.deepEqual(buildNotice(log, { ...local, number: 0 }, now), { number: 12, kind: 'source' })
  assert.equal(buildNotice(log, latest, now), undefined)
  assert.equal(buildNotice(log, local, now + retention), undefined)
  assert.equal(buildNotice({ ...log, latest: { ...latest, id: -1 } }, local, now), undefined)
  assert.equal(
    buildNotice({ ...log, latest: { ...latest, commit: 'https://example.org/' } }, local, now),
    undefined,
  )
  log.dismissed = latest.number
  assert.equal(buildNotice(log, local, now), undefined)
  log.latest = { ...latest, number: 13 }
  assert.deepEqual(buildNotice(log, local, now), { number: 13, kind: 'available' })
})
test('only a real upgrade has a summary and the comparison stays inside the project', () => {
  const log: BuildLog = {}
  recordLaunch(log, local)
  assert.equal(buildNotice(log, local), undefined)
  const newer = { number: 20, commit: 'a'.repeat(40) }
  recordLaunch(log, newer)
  recordLaunch(log, newer)
  assert.deepEqual(buildNotice(log, newer), { kind: 'updated', number: 20 })
  assert.equal(
    summaryURL(log, newer),
    'https://github.com/AndyTechCoder/arc/compare/' + local.commit + '...' + newer.commit,
  )
  recordLaunch(log, local)
  assert.equal(summaryURL(log, local), undefined)
  recordLaunch(log, { number: 0, commit: 'b'.repeat(40) })
  assert.equal(log.installed?.number, 20)
  log.previous = '../invalid'
  assert.equal(summaryURL(log, newer), undefined)
})
