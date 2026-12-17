import { test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'
import { desktopFeed } from '../../src/shared/updates'
import { execFileSync } from 'node:child_process'
import type { Page, Locator } from 'playwright'

// Closing the window can tear down the DevTools target before Playwright's
// mouse-up acknowledgment arrives. Check the actual action and window event.
async function dismissPanel(d: Desktop, win: Page, button: Locator) {
  const target = await d.app.browserWindow(win)
  await target.evaluate((w) => {
    w.webContents.ipc.once('arc:update-action', (_event: Electron.IpcMainEvent, action: string) => {
      Reflect.set(globalThis, 'updatePanelAction', action)
    })
  })
  await target.dispose()
  const closed = win.waitForEvent('close')
  await button.click().catch((error) => {
    if (!String(error).includes('Target page, context or browser has been closed')) throw error
  })
  await closed
  expect(await d.app.evaluate(() => Reflect.get(globalThis, 'updatePanelAction'))).toBe('close')
}

async function panel(d: Desktop) {
  const opened = d.app.waitForEvent('window')
  await applicationAction(d, 'checkUpdates')
  const win = await opened
  await win.locator('#version').waitFor()
  await expect.poll(() => win.evaluate(() => document.hasFocus())).toBe(true)
  return win
}
test('Check for Updates uses a separate compact window and asks only for successful builds', async ({
  desktop: d,
}, info) => {
  await d.skip()
  // Pin the answer to this checkout, without reaching GitHub from tests.
  let commit = ''
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {}
  await d.app.evaluate(
    (_electron, { url, commit }) => {
      const real = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        if (input !== url) return real(input, init)
        if (init?.credentials !== 'omit' || init?.redirect !== 'error') throw Error('Unexpected request')
        return Response.json({
          workflow_runs: [
            {
              id: 42,
              run_number: 1,
              head_sha: commit || 'a'.repeat(40),
              head_branch: 'main',
              event: 'push',
              status: 'completed',
              conclusion: 'success',
              created_at: new Date().toISOString(),
            },
          ],
        })
      }
    },
    { url: desktopFeed, commit },
  )
  const win = await panel(d)
  const close = win.locator('#primary')
  await expect(win.getByRole('status')).toHaveText(
    commit ? 'Your browser is up to date' : /Latest build/,
  )
  expect(await win.evaluate(() => [innerWidth, innerHeight, typeof window.arc])).toEqual([
    270,
    342,
    'undefined',
  ])
  expect(await win.locator('img').boundingBox()).toMatchObject({ x: 103, y: 63, width: 64, height: 64 })
  expect(await win.locator('h1').boundingBox()).toMatchObject({ y: 147, height: 30 })
  expect(await win.locator('#version').boundingBox()).toMatchObject({ y: 175, height: 16 })
  expect(await win.getByRole('status').boundingBox()).toMatchObject({ y: 209, width: 208 })
  expect(await close.boundingBox()).toMatchObject({ x: 50, y: 256, width: 170, height: 48 })
  await win.screenshot({ path: info.outputPath('updates.png') })
  await dismissPanel(d, win, commit ? close : win.getByText('Later'))
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
})
test('a failed update check offers manual download, with a separate close action and no navigation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.app.evaluate((_electron, url) => {
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      input === url ? new Response('offline', { status: 503 }) : real(input, init)
  }, desktopFeed)
  const win = await panel(d)
  await expect(win.getByRole('status')).toHaveText('Couldn’t check for updates')
  await expect(win.getByText('Download manually')).toBeVisible()
  await dismissPanel(d, win, win.getByText('Close', { exact: true }))
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})
test('Cancel closes an in-flight check and aborts its request', async ({ desktop: d }) => {
  await d.skip()
  await d.app.evaluate((_electron, url) => {
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      input === url
        ? new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              Object.assign(globalThis, { aborted: true })
              reject(Error('Canceled'))
            })
          })
        : real(input, init)
  }, desktopFeed)
  const win = await panel(d)
  await expect(win.getByRole('status')).toHaveText('Checking for updates...')
  await dismissPanel(d, win, win.getByText('Cancel'))
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'aborted'))).toBe(true)
})
