import { test, expect } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWorkspace, openTab } from '../../src/shared/workspace'

// Playwright enables focus emulation and disables Chromium's background
// throttling. Run an uninstrumented browser in the same isolated profile.
test('leaving a tab pauses its visual updates until the tab returns', async ({ desktop: d }) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const target = { spaceId: data.lastSpaceId, zone: 'today' as const }
  const first = openTab(data, d.url, target, 'First')
  const second = openTab(data, d.url + 'next', target, 'Second', false)
  const executable = d.app.process().spawnfile
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  const { stdout } = await promisify(execFile)(
    executable,
    ['tests/e2e/backgroundPage.cjs', '--use-fake-device-for-media-stream', '--force-color-profile=srgb'],
    {
      env: {
        ...process.env,
        ARC_TEST_PROFILE: d.profile,
        ARC_FIXTURE_URL: d.url,
        ARC_FIRST_TAB: first.id,
        ARC_SECOND_TAB: second.id,
        ARC_PREVIEW_ID: first.pages[0].id,
      },
      timeout: 27000,
    },
  )
  const report = JSON.parse(stdout.split('ARC-VISIBILITY ').at(-1)!.split('\n')[0])
  // Time from the controls' load event, not the whole app launch.
  // A four-second watchdog should never be the normal path to show.
  expect(report.shown).toBeLessThan(3900)
  expect(report.throttling).toBe(true)
  expect(report.changes).toEqual(['hidden', 'visible'])
  expect(report.stopped).toBe(true)
  expect(report.refreshed).toBe(true)
})
