import assert from 'node:assert/strict'
import test from 'node:test'
import { desktopWorkflow, latestBuild } from '../../src/shared/updates'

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
  const expired = latestBuild(feed, local, now + 14 * 86400_000)
  assert.equal(expired.state, 'failed')
  assert.equal(expired.url, desktopWorkflow)
})
