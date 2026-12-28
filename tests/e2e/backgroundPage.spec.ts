import { test, expect, fixtureArgs, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWorkspace, openTab } from '../../src/shared/workspace'

// Playwright enables focus emulation and disables Chromium's background
// throttling. Run an uninstrumented browser in the same isolated profile.
async function backgroundFixture(d: Desktop, cpu = false) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const target = { spaceId: data.lastSpaceId, zone: 'today' as const }
  const first = openTab(data, d.url, target, 'First')
  const second = openTab(data, d.url + 'next', target, 'Second', false)
  const editor = cpu ? openTab(data, d.url + 'editor', target, 'Editor', false) : undefined
  const kept = cpu ? openTab(data, d.url + 'keep', target, 'Keep', false) : undefined
  if (cpu) data.profiles[0].activeSites = [d.url + 'keep']
  const executable = d.app.process().spawnfile
  await d.shutdown()
  if (!cpu && process.platform === 'darwin') buildFixture(d)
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
      ARC_CPU_EDITOR: editor?.id ?? '',
      ARC_CPU_KEPT: kept?.id ?? '',
    },
    timeout: cpu ? 90_000 : 27000,
  })
  return JSON.parse(stdout.split('ARC-VISIBILITY ').at(-1)!.split('\n')[0])
}

test('leaving a tab pauses its visual updates until the tab returns', async ({ desktop: d }) => {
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
  desktop: d,
}) => {
  test.setTimeout(110_000)
  const report = await backgroundFixture(d, true)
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
