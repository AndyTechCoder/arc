import { test, expect, fixtureArgs, type FixtureHost } from './browser'
import { movieFixture } from './movieFixture'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { buildFixture } from './macFixture'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWorkspace, openTab } from '../../src/shared/workspace'

// Playwright enables focus emulation and disables Chromium's background
// throttling. Run an uninstrumented browser in the same isolated profile.
async function backgroundFixture(
  d: FixtureHost,
  { cpu, movie, review }: { cpu?: boolean; movie?: string; review?: string } = {},
) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const target = { spaceId: data.lastSpaceId, zone: 'today' as const }
  const first = openTab(data, d.url, target, 'First')
  const second = openTab(data, d.url + 'next', target, 'Second', false)
  const editor = cpu ? openTab(data, d.url + 'editor', target, 'Editor', false) : undefined
  const kept = cpu ? openTab(data, d.url + 'keep', target, 'Keep', false) : undefined
  if (cpu) data.profiles[0].activeSites = [d.url + 'keep']
  if (review) {
    data.settings.memorySaver = { enabled: false, level: 1 }
    data.settings.performanceAlerts = true
  }
  const { executable } = d
  if (!cpu && !movie && process.platform === 'darwin') buildFixture(d)
  if (cpu) {
    const folder = join(d.profile, 'State reporter')
    await mkdir(folder)
    await writeFile(
      join(folder, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'State reporter',
        version: '1.0',
        permissions: ['tabs'],
        options_page: 'state.html',
      }),
    )
    await writeFile(join(folder, 'state.html'), '<title>State reporter</title>')
  }
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  const { stdout } = await promisify(execFile)(executable, fixtureArgs('tests/e2e/backgroundPage.cjs'), {
    env: {
      ...process.env,
      ARC_TEST_PROFILE: d.profile,
      ARC_FIXTURE_URL: d.url,
      ARC_FIRST_TAB: first.id,
      ARC_SECOND_TAB: second.id,
      ARC_PREVIEW_ID: first.pages[0].id,
      ARC_HIDDEN_MOVIE_URL: movie ?? '',
      ARC_CPU_EDITOR: editor?.id ?? '',
      ARC_CPU_KEPT: kept?.id ?? '',
      ARC_CPU_REVIEW: review ?? '',
    },
    timeout: cpu ? 90_000 : 27000,
  })
  return JSON.parse(stdout.split('ARC-VISIBILITY ').at(-1)!.split('\n')[0])
}

test('leaving a tab pauses its visual updates until the tab returns', async ({ host: d }) => {
  const report = await backgroundFixture(d)
  // Time from the controls' load event, not the whole app launch.
  // A four-second watchdog should never be the normal path to show.
  expect(report.shown).toBeLessThan(3900)
  expect(report.throttling).toBe(true)
  expect(report.changes).toEqual(['hidden', 'visible'])
  expect(report.stopped).toBe(true)
  expect(report.refreshed).toBe(true)
  if (process.platform === 'darwin') {
    expect(report.sleep).toMatchObject({ changes: ['hidden', 'visible'], stopped: true, resumed: true })
  }
})

test('sustained CPU pauses only an eligible background page and resumes its own scroll and live state', async ({
  host: d,
}) => {
  test.setTimeout(110_000)
  const report = await backgroundFixture(d, { cpu: true })
  expect(report).toMatchObject({
    counter: true,
    still: true,
    events: ['hidden', 'freeze', 'resume', 'visible'],
    tabSignals: [
      [true, true],
      [false, false],
    ],
    foundFrozen: true,
    stillFrozen: false,
    editorEvents: [],
    keptEvents: [],
    resumedHidden: true,
    retained: true,
    detached: true,
    activeEvents: [],
  })
  expect(report.samples).toBeGreaterThanOrEqual(4)
  expect(report.waited).toBeGreaterThan(40_000)
})

test('a performance alert reviews only eligible tabs and waits for permission with Memory Saver off', async ({
  host: d,
}, info) => {
  test.setTimeout(110_000)
  const report = await backgroundFixture(d, { cpu: true, review: info.outputPath('busy-review.png') })
  expect(report).toMatchObject({
    counter: true,
    still: true,
    review: { before: false, off: true, eligible: 1, title: 'Hotel de Russie' },
    events: ['hidden', 'freeze', 'resume', 'visible'],
    foundFrozen: true,
    stillFrozen: false,
    editorEvents: [],
    keptEvents: [],
    activeEvents: [],
    resumedHidden: true,
    retained: true,
    detached: true,
  })
  expect(report.samples).toBeGreaterThanOrEqual(4)
})

test('Command-clicked videos wait for selection and continue playing on return to the opener', async ({
  host: d,
}) => {
  test.skip(
    process.env.ARC_NATIVE_PAGES === '0',
    'Only a native child is loaded before its first selection',
  )
  const film = await movieFixture('long')
  const server = createServer((req, res) => {
    const number = /^\/([123])$/.exec(req.url ?? '')?.[1]
    if (!number) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(`<!doctype html><title>Background cinema ${number}</title>
      <script>
      window.surfaces=[document.visibilityState];window.starts=[];
      document.addEventListener('visibilitychange',()=>surfaces.push(document.visibilityState))
      </script>
      <video id="film" autoplay loop playsinline ${number === '2' ? 'muted' : ''} width="360"
        src="data:video/webm;base64,${film.toString('base64')}"
        onplaying="window.starts.push(document.visibilityState)"></video>`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('missing server')
    const report = await backgroundFixture(d, { movie: 'http://127.0.0.1:' + address.port + '/' })
    for (const waiting of [report.before, report.pending, report.again, report.late])
      expect(waiting).toEqual({ events: ['hidden'], playing: [], time: 0 })
    expect(report.after.events).toEqual(['hidden', 'visible'])
    expect(report.after.playing[0]).toBe('visible')
    expect(report.after.time).toBeGreaterThan(0.1)
    expect(report.visited.paused).toBe(false)
    expect(report.canceled).toMatchObject({ playing: [], time: 0 })
    expect(report.removed).toEqual([])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
