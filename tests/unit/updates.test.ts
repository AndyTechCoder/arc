import assert from 'node:assert/strict'
import test from 'node:test'
import {
  desktopWorkflow,
  installerFeed,
  macInstallerArch,
  macInstaller,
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
  assert.equal(recordLaunch(log, local), false)
  assert.equal(buildNotice(log, local), undefined)
  const newer = { number: 20, commit: 'a'.repeat(40) }
  assert.equal(recordLaunch(log, newer), true)
  assert.equal(recordLaunch(log, newer), false)
  assert.deepEqual(buildNotice(log, newer), { kind: 'updated', number: 20 })
  assert.equal(
    summaryURL(log, newer),
    'https://github.com/AndyTechCoder/arc/compare/' + local.commit + '...' + newer.commit,
  )
  assert.equal(recordLaunch(log, local), false)
  assert.equal(summaryURL(log, local), undefined)
  assert.equal(recordLaunch(log, { number: 0, commit: 'b'.repeat(40) }), false)
  assert.equal(log.installed?.number, 20)
  log.previous = '../invalid'
  assert.equal(summaryURL(log, newer), undefined)
})

test('a Mac sees its native installer, including under Rosetta, from this workflow only', () => {
  assert.equal(macInstallerArch('linux', 'arm64', false), undefined)
  assert.equal(macInstallerArch('darwin', 'x64', true), 'arm64')
  assert.equal(macInstallerArch('darwin', 'x64', false), 'x64')
  assert.equal(macInstallerArch('darwin', 'arm64', false), 'arm64')
  const build = selectBuild({ workflow_runs: [published] }, now)
  assert.equal(
    installerFeed(build),
    'https://api.github.com/repos/AndyTechCoder/arc/actions/runs/247/artifacts?per_page=100',
  )
  const run = {
    id: build.id,
    repository_id: 1499590603,
    head_repository_id: 1499590603,
    head_branch: 'main',
    head_sha: build.commit,
  }
  const mac = {
    id: 34,
    name: 'Arc-Rebuilt-0.37.0-mac-arm64.dmg',
    size_in_bytes: 135119888,
    expired: false,
    expires_at: new Date(now + retention).toISOString(),
    workflow_run: run,
    archive_download_url: 'https://not-the-repo.example/',
  }
  const x64 = { ...mac, id: 45, name: mac.name.replace('arm64', 'x64') }
  const payload = { artifacts: [x64, mac] }
  assert.deepEqual(macInstaller(payload, build, 'arm64', now), {
    chip: 'Apple Silicon',
    version: '0.37.0',
    size: 136,
    url: 'https://github.com/AndyTechCoder/arc/actions/runs/247/artifacts/34',
  })
  assert.equal(
    macInstaller(payload, build, 'x64', now)?.url,
    'https://github.com/AndyTechCoder/arc/actions/runs/247/artifacts/45',
  )
  assert.equal(macInstaller({ artifacts: [mac, { ...mac, id: 92 }] }, build, 'arm64', now), undefined)
  // A raw upload interrupted after artifact creation must use a fresh name.
  for (const [file, arch] of [
    [mac, 'arm64'],
    [x64, 'x64'],
  ] as const) {
    const retry = { ...file, name: 'Retry-' + file.name }
    assert.deepEqual(
      macInstaller({ artifacts: [retry] }, build, arch, now),
      macInstaller(payload, build, arch, now),
    )
    assert.equal(macInstaller({ artifacts: [file, retry] }, build, arch, now), undefined)
  }
  for (const change of [
    { id: '12' },
    { name: 'Retry-Retry-' + mac.name },
    { name: 'Retry-' + mac.name + '.zip' },
    { expired: true },
    { expires_at: new Date(now).toISOString() },
    { name: mac.name + '.zip' },
    { name: 'Other-0.37.0-mac-arm64.dmg' },
    { size_in_bytes: 0 },
    ...[
      { id: 123 },
      { head_sha: 'b'.repeat(40) },
      { head_branch: 'work' },
      { repository_id: 11 },
      { head_repository_id: 11 },
    ].map((fields) => ({ workflow_run: { ...run, ...fields } })),
  ]) {
    const artifact = { ...mac, ...change }
    const artifacts = [artifact]
    assert.equal(macInstaller({ artifacts }, build, 'arm64', now), undefined)
  }
  assert.equal(macInstaller({ artifacts: [x64] }, build, 'arm64', now), undefined)
})
