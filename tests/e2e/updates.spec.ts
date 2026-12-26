import { test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'
import { desktopFeed } from '../../src/shared/updates'
import { readFileSync } from 'node:fs'
import type { Stamp } from '../../src/shared/updates'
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
  // A checkout can advance while tests run. Match the revision in the
  // running binary, including builds from a source tree without Git.
  const { commit }: Stamp = JSON.parse(readFileSync('dist/build.json', 'utf8'))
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

async function anotherWindow(d: Desktop, mode: 'settings' | 'browser' | 'incognito') {
  const wait = d.app.waitForEvent('window')
  await d.page.evaluate((mode) => window.arc.request('openWindow', { mode, section: 'General' }), mode)
  const page = await wait
  await expect(page.locator('.app')).toBeVisible()
  return page
}
const auto = (page: Page) => page.getByRole('switch', { name: 'Automatically check for updates' })

test('daily checks are opt-in and share one dismissible notice across regular windows only', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.app.evaluate((_electron, url) => {
    const real = globalThis.fetch
    let count = 0
    Object.assign(globalThis, { updateChecks: count })
    globalThis.fetch = async (input, init) => {
      if (String(input).endsWith('/runs/88888888/artifacts?per_page=100'))
        return Response.json({ artifacts: [] })
      if (input !== url) return real(input, init)
      Object.assign(globalThis, { updateChecks: ++count })
      if (init?.credentials !== 'omit' || init.redirect !== 'error') throw Error('Unexpected request')
      return Response.json({
        workflow_runs: [
          {
            id: 88888888,
            run_number: 888888,
            head_sha: 'f'.repeat(40),
            head_branch: 'main',
            event: 'push',
            status: 'completed',
            conclusion: 'success',
            created_at: new Date().toISOString(),
          },
        ],
      })
    }
  }, desktopFeed)
  const requests = () => d.app.evaluate(() => Reflect.get(globalThis, 'updateChecks'))
  const settings = await anotherWindow(d, 'settings')
  await expect(auto(settings)).not.toBeChecked()
  await settings.getByRole('button', { name: 'Learn more about automatic update checks' }).click()
  const help = settings.getByRole('dialog')
  await expect(help).toContainText('once a day')
  await help.getByRole('button', { name: 'Done' }).click()
  await expect(help).toHaveCount(0)
  expect(await requests()).toBe(0)
  const banner = d.page.locator('.build-banner')
  await auto(settings).click()
  await expect(banner).toContainText('View Build 888888')
  await auto(settings).click()
  await expect(banner).toHaveCount(0)
  await auto(settings).click()
  await expect(banner).toBeVisible()
  await settings.close()
  await d.page.bringToFront()
  await d.snap(info.outputPath('sidebar-update.png'))
  const peer = await anotherWindow(d, 'browser')
  await expect(peer.locator('.build-banner')).toContainText('View Build 888888')
  const privateWin = await anotherWindow(d, 'incognito')
  await expect(privateWin.locator('.sidebar')).toBeVisible()
  await expect(privateWin.locator('.build-banner')).toHaveCount(0)
  expect(await requests()).toBe(1)
  await privateWin.close()
  await peer.bringToFront()
  const wait = d.app.waitForEvent('window')
  await peer.locator('.build-message').click()
  const win = await wait
  await expect(win.getByRole('status')).toHaveText(
    /Latest build on GitHub · 888888|A new version is available/,
  )
  await dismissPanel(d, win, win.getByText('Later'))
  expect(await requests()).toBe(2)
  await peer.bringToFront()
  await peer.getByRole('button', { name: 'Dismiss update' }).click()
  await expect(banner).toHaveCount(0)
  await expect(peer.locator('.build-banner')).toHaveCount(0)
  await peer.close()
  await d.restart()
  await expect(d.page.locator('.side-row.current')).toBeVisible()
  await expect(d.page.locator('.build-banner')).toHaveCount(0)
  expect((await d.snapshot()).settings.autoCheckUpdates).toBe(true)
})

test('turning off daily checks aborts a pending lookup and leaves manual checks available', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.app.evaluate((_electron, url) => {
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (input !== url) return real(input, init)
      Object.assign(globalThis, { requested: true })
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          Object.assign(globalThis, { canceled: true })
          reject(Error('Canceled'))
        })
      })
    }
  }, desktopFeed)
  const settings = await anotherWindow(d, 'settings')
  await auto(settings).click()
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'requested'))).toBe(true)
  await auto(settings).click()
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'canceled'))).toBe(true)
  await expect(d.page.locator('.build-banner')).toHaveCount(0)
  await settings.close()
  const win = await panel(d)
  await expect(win.getByRole('status')).toHaveText('Checking for updates...')
  await dismissPanel(d, win, win.getByText('Cancel'))
})

test('the update pill expands above the dock, and the Library shades the player and notice together', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await d.guest('document.querySelector("audio").play().then(()=>true)')
  await expect.poll(() => d.guest('document.querySelector("audio").currentTime')).toBeGreaterThan(0)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("#file").click()')
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  const player = p.locator('.mini-player')
  await expect(player).toBeVisible()
  await p.mouse.move(470, 300)
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) =>
    w.webContents.send('arc:notice:buildNotice', { number: 888888, kind: 'available' }),
  )
  await win.dispose()
  const notice = p.locator('.build-offer')
  await expect(notice).toBeVisible()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // Observe the actual height transition and both sets of controls on its
  // timeline. The toolbar, hit areas and header must move with the artwork.
  await notice.evaluate((el) => {
    el.addEventListener('transitionrun', (e) => {
      if (e.target !== el || !(e instanceof TransitionEvent) || e.propertyName !== 'height') return
      const anim = el
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'height')!
      const time = anim.currentTime
      const opening = el.classList.contains('open')
      const points = (opening ? [0, 125, 250, 440] : [0, 70, 125, 220]).map((ms) => {
        anim.currentTime = ms
        const { bottom, height } = el.getBoundingClientRect()
        const title = el.querySelector('.build-message')!.getBoundingClientRect()
        const action = el.querySelector('.build-view')!.getBoundingClientRect()
        return { bottom, height, title: title.y, action: action.y }
      })
      anim.currentTime = time
      el.setAttribute(opening ? 'data-grow' : 'data-collapse', JSON.stringify(points))
    })
  })
  async function checkPositions(kind: 'grow' | 'collapse', heights: number[]) {
    const name = 'data-' + kind
    await expect(notice).toHaveAttribute(name, /bottom/)
    const points = JSON.parse((await notice.getAttribute(name))!)
    for (const [i, height] of heights.entries()) {
      const r = points[i]
      expect(r.bottom).toBe(582)
      expect(Math.abs(r.height - height)).toBeLessThan(1)
      expect(r.title).toBeCloseTo(582 - r.height, 1)
      expect(r.action).toBeCloseTo(594 - r.height / 2, 1)
    }
  }
  await d.snap(info.outputPath('build-compact.png'))
  const compact = (await notice.boundingBox())!
  expect(compact).toEqual({ x: 8, y: 558, width: 212, height: 24 })
  expect((await player.boundingBox())?.y).toBe(517)
  await notice.hover()
  await expect(notice.locator('.build-message')).toHaveAttribute('aria-expanded', 'true')
  await expect(notice.getByRole('checkbox', { name: 'Automatic Checks' })).toBeVisible()
  await d.snap(info.outputPath('build-expanded.png'))
  await checkPositions('grow', [24, 74.5, 90.6, 88])
  const expanded = (await notice.boundingBox())!
  expect(expanded).toEqual({ ...compact, y: 494, height: 88 })
  expect((await player.boundingBox())!.y).toBe(453)
  expect(await notice.locator('.build-view').boundingBox()).toMatchObject({
    x: 16,
    y: 550,
    width: 196,
    height: 24,
  })
  await p.mouse.move(389, 227)
  await expect.poll(async () => await notice.boundingBox()).toEqual(compact)
  await checkPositions('collapse', [88, 48.5, 29.9, 24])
  await p.getByRole('button', { name: 'Library', exact: true }).hover()
  await expect(p.locator('.recent-files')).toContainText('Rome.txt')
  await expect(p.locator('.shelf')).toHaveCSS('opacity', '0')
  await expect(notice).toHaveCSS('opacity', '0')
  await d.snap(info.outputPath('build-tray.png'))
  await p.mouse.move(306, 320)
  await expect(p.locator('.recent-files')).toHaveCount(0)
  await expect(p.locator('.shelf')).toHaveCSS('opacity', '1')
  await expect(notice).toHaveCSS('opacity', '1')
  expect(await notice.boundingBox()).toEqual(compact)
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await notice.hover()
  await expect(notice.locator('.build-message')).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(async () => await notice.boundingBox()).toEqual(expanded)
  const pulse = await notice.locator('.build-view').evaluate((el) => {
    const a = el
      .getAnimations({ subtree: true })
      .find((a) => a instanceof CSSAnimation && a.animationName === 'update-shine')
    if (!a) return
    a.pause()
    a.currentTime = 3400
    return a.effect?.getTiming().duration
  })
  expect(pulse).toBe(4000)
  await d.snap(info.outputPath('build-dark.png'))
  await p.mouse.move(400, 228)
  await expect.poll(async () => await notice.boundingBox()).toEqual(compact)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  // Enter from the keyboard, with the pointer outside the panel. Escape
  // returns to the message without opening a window or discarding the offer.
  await p.getByRole('button', { name: 'Library', exact: true }).focus()
  await p.keyboard.press('Shift+Tab')
  await expect(notice.locator('.build-close')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(notice.locator('.build-view')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(notice.getByRole('checkbox')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  const title = notice.locator('.build-message')
  await expect(title).toBeFocused()
  await expect(title).toHaveAttribute('aria-expanded', 'true')
  expect(await notice.boundingBox()).toEqual(expanded)
  await p.keyboard.press('Tab')
  await expect(notice.getByRole('checkbox')).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(notice.locator('.build-view')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(title).toBeFocused()
  await expect(title).toHaveAttribute('aria-expanded', 'false')
  expect(await notice.boundingBox()).toEqual(compact)
  await p.keyboard.press('Tab')
  await expect(notice.locator('.build-close')).toBeFocused()
})

test('the update action presses inside its hit area and Update Complete keeps both links above the dock', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const notify = async (kind: 'available' | 'updated') => {
    const win = await d.app.browserWindow(p)
    try {
      await win.evaluate(
        (w, kind) => w.webContents.send('arc:notice:buildNotice', { number: 888888, kind }),
        kind,
      )
    } finally {
      await win.dispose()
    }
  }
  await p.mouse.move(640, 354)
  await notify('available')
  const box = p.locator('.build-offer')
  await box.hover()
  const action = box.locator('.build-view')
  const face = action.locator('.build-face')
  await expect.poll(() => box.boundingBox()).toMatchObject({ height: 88 })
  await action.hover()
  await p.mouse.down()
  await expect.poll(async () => (await face.boundingBox())!.width).toBeCloseTo(196 * 0.97, 1)
  expect(await action.boundingBox()).toMatchObject({ x: 16, width: 196, height: 24, y: 550 })
  await d.snap(info.outputPath('build-pressed.png'))
  await p.mouse.move(640, 354)
  await p.mouse.up()
  await expect.poll(() => box.boundingBox()).toMatchObject({ height: 24 })
  await notify('updated')
  await expect(box.getByText('Update Complete!')).toBeVisible()
  expect(await box.boundingBox()).toEqual({ x: 8, y: 502, width: 212, height: 80 })
  const news = box.getByRole('button', { name: 'See What’s New' })
  const gift = box.getByRole('button', { name: 'Gift Arc' })
  const dismiss = box.getByRole('button', { name: 'Dismiss update' })
  expect(await news.boundingBox()).toEqual({ x: 8, y: 530, width: 212, height: 24 })
  expect(await gift.boundingBox()).toEqual({ x: 8, y: 554, width: 212, height: 24 })
  expect(await dismiss.boundingBox()).toEqual({ x: 198, y: 504, width: 20, height: 20 })
  const shine = await news.evaluate(
    (el) =>
      el
        .getAnimations()
        .find((a) => a instanceof CSSAnimation && a.animationName === 'build-summary-shine')
        ?.effect?.getTiming().duration,
  )
  expect(shine).toBe(4000)
  await d.snap(info.outputPath('build-complete.png'))
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await news.hover()
  await expect(news).toHaveCSS('--summary-floor', '0.71')
  await d.snap(info.outputPath('build-complete-dark.png'))
  await dismiss.hover()
  await expect(dismiss).toHaveCSS('opacity', '1')
  await gift.click()
  const dialog = p.getByRole('dialog', { name: 'Gift Arc to a Friend' })
  await expect(dialog.getByLabel('Project link')).toHaveValue('https://github.com/AndyTechCoder/arc')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(box).toBeVisible()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => news.evaluate((el) => el.getAnimations().length)).toBe(0)
  await dismiss.click()
  await expect(box).toHaveCount(0)
})

test('the manual update panel identifies the correct Mac installer and Later keeps the workspace untouched', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const chip = await d.app.evaluate(({ app }, url) => {
    const arm = process.arch === 'arm64' || app.runningUnderARM64Translation
    const real = globalThis.fetch
    const run = {
      id: 34567890,
      run_number: 999999,
      head_sha: '2'.repeat(40),
      head_branch: 'main',
      event: 'push',
      status: 'completed',
      conclusion: 'success',
      created_at: new Date().toISOString(),
      repository_id: 1499590603,
      head_repository_id: 1499590603,
    }
    globalThis.fetch = async (input, init) => {
      if (input === url) return Response.json({ workflow_runs: [run] })
      if (
        input ===
        'https://api.github.com/repos/AndyTechCoder/arc/actions/runs/34567890/artifacts?per_page=100'
      ) {
        if (init?.credentials !== 'omit' || init?.redirect !== 'error')
          throw Error('Unexpected artifact request')
        return Response.json({
          artifacts: ['x64', 'arm64'].map((arch, i) => ({
            name: 'Arc-Rebuilt-1.42.3-mac-' + arch + '.dmg',
            expired: false,
            expires_at: new Date(Date.now() + 86400000).toISOString(),
            id: 501 + i,
            size_in_bytes: 135119888,
            workflow_run: run,
          })),
        })
      }
      return real(input, init)
    }
    return arm ? 'Apple Silicon' : 'Intel'
  }, desktopFeed)
  const win = await panel(d)
  await expect(win.getByRole('status')).toHaveText(/Latest build|new version/)
  if (process.platform !== 'darwin') {
    await expect(win.locator('#build')).toBeHidden()
    const target = await d.app.browserWindow(win)
    await target.evaluate(
      (w, chip) =>
        w.webContents.send('arc:update', {
          version: '0.36.0 (223)',
          state: 'available',
          icon: 1,
          number: 999999,
          installer: { chip, version: '1.42.3', size: 136 },
        }),
      chip,
    )
    await target.dispose()
  }
  const build = win.locator('#build')
  await expect(build).toHaveText('1.42.3 · ' + chip + ' · 136 MB')
  await expect(build).toHaveAttribute('title', 'View build 999999 on GitHub')
  await expect(win.locator('#primary')).toContainText('GitHub sign-in required')
  await expect(win.locator('#primary')).toHaveText(/Download/)
  const bounds = (await build.boundingBox())!
  expect(bounds.x).toBeGreaterThan(0)
  expect(bounds.x + bounds.width).toBeLessThan(270)
  expect(bounds.y + bounds.height).toBeLessThan(256)
  await win.screenshot({ path: info.outputPath('update-installer.png') })
  await dismissPanel(d, win, win.getByText('Later'))
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})
