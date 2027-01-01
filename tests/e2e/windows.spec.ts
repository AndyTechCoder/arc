import { test, expect, mod, primary, type Desktop } from './browser'
import { dockAction, applicationAction, focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'
import type { Page } from 'playwright'

async function closeNative(d: Desktop, page: Page) {
  const handle = await d.app.browserWindow(page)
  const closed = page.waitForEvent('close')
  await handle.evaluate((win) => win.close())
  await closed
  await handle.dispose()
}

async function typeURL(page: Page, url: string) {
  const field = page.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill(url)
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
}

test('a new window inherits the layout, then keeps its own folder, sidebar and toolbar state', async ({
  desktop: d,
}) => {
  await d.skip()
  const a = d.page
  const first = a.getByRole('button', { name: 'Arc Basics' })
  await first.click()
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  const wait = d.app.waitForEvent('window')
  await a.keyboard.press(mod + '+n')
  const b = await wait
  const second = b.getByRole('button', { name: 'Arc Basics' })
  await expect(b.getByRole('dialog', { name: 'Command Bar' })).toBeVisible()
  await expect(second).toHaveAttribute('aria-expanded', 'true')
  await b.keyboard.press('Escape')
  await second.click()
  await expect(second).toHaveAttribute('aria-expanded', 'false')
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  await b.keyboard.press(mod + '+Shift+d')
  await expect(b.locator('.sidebar .address')).toHaveCount(0)
  await expect(a.locator('.sidebar .address')).toBeVisible()
  await b.keyboard.press(mod + '+s')
  await expect(b.locator('.app')).toHaveClass(/sidebar-hidden/)
  await expect(a.locator('.app')).not.toHaveClass(/sidebar-hidden/)
  await b.keyboard.press(mod + '+t')
  await typeURL(b, d.url)
  await expect(a.locator('.side-row').filter({ hasText: 'Hotel de Russie' })).toBeVisible()
  await expect(a.locator('.side-row.current')).toContainText('Getting Started')
  expect(await a.locator('webview').count()).toBe(0)
  await closeNative(d, b)
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  await d.restart()
  await expect(d.page.getByRole('button', { name: 'Arc Basics' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(d.page.locator('.app')).not.toHaveClass(/sidebar-hidden/)
})

test('native Little Arc close archives its latest location exactly once, promotion opens in the chosen Space', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  async function little() {
    const wait = d.app.waitForEvent('window')
    await main.keyboard.press(mod + '+Alt+n')
    const page = await wait
    await expect(page.locator('.little-search')).toBeVisible()
    await typeURL(page, d.url)
    await expect(page.locator('.little-toolbar')).toBeVisible()
    d.page = page
    await d.ready('Hotel de Russie')
    return page
  }
  let page = await little()
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.snap(info.outputPath('little.png'))
  await closeNative(d, page)
  d.page = main
  await expect.poll(async () => (await d.snapshot()).archive.length).toBe(1)
  expect((await d.snapshot()).archive[0]).toMatchObject({
    reason: 'little',
    tab: { pages: [{ url: d.url + 'next', title: 'Italian Gardens' }] },
  })
  page = await little()
  await page.getByLabel('Choose Space').click()
  const closed = page.waitForEvent('close')
  await page.getByRole('button', { name: /Work/ }).click()
  await closed
  d.page = main
  await d.ready('Hotel de Russie')
  const state = await d.snapshot()
  expect(state.archive.length).toBe(1)
  expect(state.lastSpaceId).toBe(state.spaces[1].id)
  expect(state.spaces[1].today.length).toBe(1)
})

async function checkSidebarOptions(p: Page, count: number) {
  const box = await p.locator('.sidebar-options').evaluate((menu) => {
    const rect = menu.getBoundingClientRect()
    const rows = [...menu.querySelectorAll('button')]
    const first = rows[0]
    const icon = first.querySelector('svg')!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents([...first.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!)
    const hint = first.querySelector('kbd')!
    return {
      width: rect.width,
      height: rect.height,
      rows: rows.map((row) => row.getBoundingClientRect().y - rect.y),
      icon: icon.left + icon.width / 2 - rect.left,
      title: range.getBoundingClientRect().x - rect.left,
      inset:
        rect.right -
        hint.getBoundingClientRect().right +
        parseFloat(getComputedStyle(hint).paddingRight),
    }
  })
  expect(box).toEqual({
    width: 200,
    height: 16 + 40 * count,
    rows: Array.from({ length: count }, (_, n) => 8 + n * 40),
    ...(process.platform === 'darwin'
      ? { icon: 27.5, title: 50.5, inset: 21 }
      : { icon: 24, title: 42, inset: 14 }),
  })
}

test('sidebar resizes past the compact breakpoint, hides and retains width during edge reveal', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  async function resize(width: number) {
    const rect = (await handle.boundingBox())!
    const from = rect.x + rect.width / 2
    const original = await p.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)
    await p.mouse.move(from, 180)
    await p.mouse.down()
    await p.mouse.move(from + width - original, 180, { steps: 8 })
    await p.mouse.up()
  }
  await resize(211)
  const options = p.getByRole('button', { name: 'Sidebar Options' })
  await expect(options).toBeVisible()
  expect(await options.boundingBox()).toMatchObject({ width: 28 })
  await options.click()
  const menu = p.locator('.sidebar-options')
  await expect(menu).toBeVisible()
  await d.snap(info.outputPath('compact.png'))
  await checkSidebarOptions(p, 2)
  const reload = menu.getByRole('button', { name: /Reload/ })
  const toggle = menu.getByRole('button', { name: /Toggle Sidebar/ })
  await expect(reload).toBeDisabled()
  await expect(toggle).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  // Disabled rows pass pointer events through to the menu padding.
  await reload.hover({ force: true })
  await expect(reload).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await toggle.hover()
  await expect(toggle).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await menu.hover({ position: { x: 98, y: 3 } })
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await p.keyboard.press('Escape')
  await resize(100)
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  await resize(65)
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await p.mouse.move(2, 214)
  await expect(p.locator('.app')).toHaveClass(/edge/)
  await d.snap(info.outputPath('floating.png'))
  expect(await p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, y: 5.5, width: 164 })
  await p.mouse.move(101, 214)
  await p.mouse.move(332, 214)
  await expect(p.locator('.app')).not.toHaveClass(/edge/)
  await p.keyboard.press(mod + '+s')
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '228')
})

test('Blank Window shares cookies, keeps its own tabs, and can move them to a Space', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.cookie="signed=yes"')
  const data = await d.snapshot()
  const wait = d.app.waitForEvent('window')
  if (process.platform === 'darwin') await d.guestKey('N', ['meta', 'control'])
  else await d.page.evaluate(() => window.arc.request('command', { id: 'blank' }))
  const blank = await wait
  await expect(blank.locator('.blank-header')).toContainText('This Window')
  await expect(blank.locator('.space-dot,.favorites,.space-heading')).toHaveCount(0)
  await typeURL(blank, d.url + 'next')
  await expect(blank.locator('.side-row.current')).toContainText('Italian Gardens')
  const value = await blank
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).executeJavaScript('document.cookie'))
  expect(value).toBe('signed=yes')
  await blank.locator('.blank-header').hover()
  await expect(blank.getByRole('button', { name: 'Move to…' })).toBeVisible()
  expect((await d.snapshot()).spaces).toEqual(data.spaces)
  const handle = await d.app.browserWindow(blank)
  const png = await handle.evaluate(async (win) => (await win.capturePage()).toPNG().toString('base64'))
  await info.attach('Blank Window', { body: Buffer.from(png, 'base64'), contentType: 'image/png' })
  await handle.dispose()
  const closed = blank.waitForEvent('close')
  await blank
    .evaluate((spaceId) => window.arc.request('transferTabs', { spaceId }), data.spaces[1].id)
    .catch((e) => {
      if (!blank.isClosed()) throw e
    })
  await closed
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  expect((await d.snapshot()).spaces[1].today).toHaveLength(1)
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('tearing off Today moves the tab, tearing off a pin copies it, closing Blank never archives it', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const original = (await d.snapshot()).spaces[0].today[0]
  async function tear() {
    const wait = d.app.waitForEvent('window')
    const success = await d.page.evaluate(
      (id) => window.arc.request('transferTabs', { ids: [id], point: { x: 410, y: 380 } }),
      original,
    )
    expect(success).toBe(true)
    const b = await wait
    await expect(b.locator('.blank-header')).toContainText('This Window')
    await expect(b.locator('.side-row.current')).toContainText('Hotel de Russie')
    return b
  }
  await d.guestKey('D', [process.platform === 'darwin' ? 'meta' : 'control'])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned).toContain(original)
  const copy = await tear()
  expect((await d.snapshot()).spaces[0].pinned).toContain(original)
  const copied = await copy.evaluate(async () => (await window.arc.request('bootstrap', undefined)).data)
  expect(copied.spaces[0].today[0]).not.toEqual(original)
  await closeNative(d, copy)
  await d.guestKey('D', [process.platform === 'darwin' ? 'meta' : 'control'])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toContain(original)
  const moved = await tear()
  expect((await d.snapshot()).items[original]).toBeUndefined()
  await closeNative(d, moved)
  expect((await d.snapshot()).archive).toHaveLength(0)
  await d.restart()
  expect((await d.snapshot()).archive).toHaveLength(0)
  expect((await d.snapshot()).items[original]).toBeUndefined()
})

test('a Little Arc menu shields the underlying website even when input is routed straight to its Chromium surface', async ({
  desktop: d,
}) => {
  await d.skip()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Alt+n')
  const page = await wait
  await typeURL(page, d.url)
  d.page = page
  await d.ready('Hotel de Russie')
  await d.guest('window.presses=0;document.addEventListener("pointerdown",()=>presses++,true)')
  await page.getByLabel('Choose Space').click()
  const menu = page.locator('.open-in-menu')
  await expect(menu).toBeVisible()
  const press = async () => {
    const id = await page
      .locator('.page-frame.active webview')
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    await d.app.evaluate(({ webContents }, id) => {
      const wc = webContents.fromId(id)!
      for (const type of ['mouseDown', 'mouseUp'] as const)
        wc.sendInputEvent({ type, x: 660, y: 76, clickCount: 1, button: 'left' })
    }, id)
    return d.guest('new Promise(r=>requestAnimationFrame(()=>r(presses)))')
  }
  expect(await press()).toBe(0)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.app')).not.toHaveClass(/shield-pages/)
  expect(await press()).toBe(1)
})
test('the floating rail respects a short brush, the title bar and the full leave margin', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page,
    host = p.locator('.app')
  await p.keyboard.press(mod + '+s')
  await expect(host).toHaveClass(/sidebar-hidden/)
  await p.mouse.move(2, 28)
  await p.waitForTimeout(235)
  await expect(host).not.toHaveClass(/edge/)
  // The Mac runner can spend >500 ms acknowledging one move. Drive the
  // renderer clock for this specific gesture so it really is a short brush.
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 10000)
  await p.mouse.move(2, 190)
  await p.clock.runFor(85)
  await p.mouse.move(24, 190)
  await p.clock.runFor(230)
  await expect(host).not.toHaveClass(/edge/)
  await p.clock.resume()
  await p.mouse.move(3, 190)
  await expect(host).toHaveClass(/edge/)
  await p.mouse.move(78, 190)
  await p.mouse.move(294, 190)
  await p.waitForTimeout(150)
  await expect(host).toHaveClass(/edge/)
  await p.mouse.move(319, 190)
  await expect(host).not.toHaveClass(/edge/)
})
test('window full screen removes the inset only when hidden and floats its controls over the live viewport', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page,
    host = p.locator('.app')
  try {
    await d.setWindowFullScreen(true)
    await expect(host).toHaveClass(/fullscreen/)
    const panel = p.locator('.page-frame.visible')
    await expect.poll(() => panel.boundingBox()).toMatchObject({ x: 228, y: 10 })
    await expect(p.locator('.window-header .lights')).toHaveCount(0)
    await p.locator('.sidebar-button').first().click()
    await expect(host).toHaveClass(/sidebar-hidden/)
    const screen = await p.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }))
    await expect.poll(() => panel.boundingBox()).toEqual(screen)
    await expect(panel).toHaveCSS('border-radius', '0px')
    await expect(panel).toHaveCSS('box-shadow', 'none')
    await expect
      .poll(() => p.locator('.page-frame.visible .dev-toolbar').boundingBox())
      .toMatchObject({ x: 0, y: 0, width: screen.width, height: 40 })
    await expect
      .poll(() => d.guest('[innerWidth,innerHeight]'))
      .toEqual([screen.width, screen.height - 40])
    await p.mouse.move(1, 230)
    await expect(host).toHaveClass(/edge/)
    await d.snap(info.outputPath('full-screen-sidebar.png'))
    expect(await panel.boundingBox()).toEqual(screen)
    expect(await p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5, y: 5, width: 228 })
    await expect(p.locator('.window-header .lights')).toHaveCount(0)
    expect(await p.locator('.sidebar-button').first().boundingBox()).toMatchObject({ x: 13 })
    await p.mouse.move(710, 240)
    await expect(host).not.toHaveClass(/edge/)
  } finally {
    await d.setWindowFullScreen(false)
  }
  await expect(host).not.toHaveClass(/fullscreen/)
  await expect.poll(() => p.locator('.page-frame.visible').boundingBox()).toMatchObject({ x: 10, y: 10 })
})
test('element full screen also reveals the sidebar and returns to the original layout', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    `document.querySelector('h1').addEventListener('click',()=>document.body.requestFullscreen(),{once:true});true`,
  )
  await d.guestClick('h1')
  const p = d.page,
    host = p.locator('.app')
  await expect(p.locator('.panes.media-fullscreen')).toBeVisible()
  await expect.poll(() => d.guest('!!document.fullscreenElement')).toBe(true)
  await expect(host).toHaveClass(/sidebar-hidden/)
  await expect(p.locator('.edge-sensor')).toBeVisible()
  // The element, the guest surface and the native window resize separately.
  await expect
    .poll(async () => {
      const { width, height } = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      const view = await p.locator('.page-frame.visible webview').boundingBox()
      const viewport = await d.guest<[number, number]>('[innerWidth,innerHeight]')
      return {
        x: view?.x,
        y: view?.y,
        width: (view?.width ?? 0) - width,
        height: (view?.height ?? 0) - height,
        guestWidth: viewport[0] - width,
        guestHeight: viewport[1] - height,
      }
    })
    .toEqual({ x: 0, y: 0, width: 0, height: 0, guestWidth: 0, guestHeight: 0 })
  await p.mouse.move(2, 304)
  await expect(host).toHaveClass(/edge/)
  await expect(p.locator('.sidebar')).toBeVisible()
  await expect(p.locator('.window-header .lights')).toHaveCount(0)
  await expect
    .poll(() => p.evaluate(() => !!document.elementFromPoint(88, 105)?.closest('.sidebar')))
    .toBe(true)
  // Page script must not be able to trap the user by shadowing this method.
  await d.guest("document.exitFullscreen=()=>Promise.reject(new Error('site override'));true")
  await p.getByRole('button', { name: 'Show Sidebar', exact: true }).click()
  await expect
    .poll(async () => {
      const fullscreen = await d.guest('!!document.fullscreenElement')
      if (!fullscreen) return 'windowed'
      const win = await d.app.browserWindow(p)
      try {
        return {
          native: await win.evaluate((w) => [
            w.isFullScreen(),
            process.platform === 'darwin' && w.isSimpleFullScreen(),
          ]),
          shell: await p.evaluate(() => [
            document.fullscreenElement?.tagName,
            document.querySelector('.app')?.className,
            innerWidth,
            innerHeight,
          ]),
          guest: await d.guest('[document.fullscreenElement?.tagName,innerWidth,innerHeight]'),
        }
      } finally {
        await win.dispose()
      }
    })
    .toBe('windowed')
  await expect(host).not.toHaveClass(/fullscreen/)
  await expect(p.locator('.panes.media-fullscreen')).toHaveCount(0)
  await expect(host).not.toHaveClass(/sidebar-hidden/)
  await expect
    .poll(() => p.locator('.page-frame.visible').boundingBox())
    .toMatchObject({ x: 228, y: 10 })
})

test('the empty card holds the undocked sidebar through blur then releases it when a tab is chosen', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const root = p.locator('.app')
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const card = p.locator('.empty-page')
  await expect(card).toBeVisible()
  await p.mouse.move(697, 450)
  await p.keyboard.press(mod + '+s')
  await expect(root).toHaveClass(/hold-sidebar/)
  await expect(p.locator('.edge-sensor')).toHaveCount(0)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, y: 5.5 })
  await expect.poll(() => card.boundingBox()).toEqual({ x: 10, y: 10, width: 1004, height: 620 })
  await p.mouse.move(720, 400)
  const next = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Comma')
  const prefs = await next
  await expect(root).toHaveClass(/inactive/)
  await expect(p.locator('.sidebar')).toBeVisible()
  await closeNative(d, prefs)
  const main = await d.app.browserWindow(p)
  await main.evaluate((w) => w.focus())
  await main.dispose()
  await expect(root).not.toHaveClass(/inactive/)
  await d.snap(info.outputPath('empty-window.png'))
  const dark = await root.evaluate((el) => el.classList.contains('dark'))
  if (dark) await expect(p.locator('.empty-lift')).toBeVisible()
  else {
    const veil = await card.evaluate((el) =>
      Number(getComputedStyle(el).getPropertyValue('--empty-veil')),
    )
    expect(veil).toBeGreaterThanOrEqual(0.69)
    expect(veil).toBeLessThanOrEqual(0.8)
    await expect(card).toHaveCSS('background-color', 'rgba(255, 255, 255, ' + veil + ')')
  }
  await p.getByRole('button', { name: 'Show Sidebar', exact: true }).click()
  await expect(root).not.toHaveClass(/sidebar-hidden/)
  await p.getByRole('button', { name: 'Hide Sidebar', exact: true }).click()
  await expect(root).toHaveClass(/hold-sidebar/)
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(card).toHaveCount(0)
  await expect(root).not.toHaveClass(/hold-sidebar/)
  await expect(root).toHaveClass(/edge/)
  await p.mouse.move(740, 318)
  await expect(root).not.toHaveClass(/edge/)
  await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(root).toHaveClass(/hold-sidebar/)
  await d.open()
  await d.ready('Hotel de Russie')
  await p.mouse.move(618, 282)
  await expect(root).not.toHaveClass(/edge/)
})

async function dockService(d: Desktop) {
  if (process.platform !== 'darwin') return { minimize: process.env.ARC_TEST_WINDOW_MANAGER === '1' }
  if (!process.env.GITHUB_ACTIONS) return { minimize: true }
  // A Dock process can be running on a hosted Mac without a working
  // miniaturization service. Check a plain native control independently.
  const supported = await d.app.evaluate(async ({ BaseWindow }) => {
    const control = new BaseWindow({ width: 240, height: 140, show: false, minimizable: true })
    try {
      control.show()
      // The notification can arrive before the window server finishes
      // handing the frame to the Dock. Match the state the browser uses.
      const sequence: string[] = []
      control.on('minimize', () => sequence.push('minimize'))
      control.on('restore', () => sequence.push('restore'))
      control.minimize()
      const began = performance.now()
      let since = 0
      while (performance.now() - began < 3000) {
        if (!control.isMinimized()) since = 0
        else if (!since) since = performance.now()
        else if (performance.now() - since >= 500) break
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      return { sequence, minimized: control.isMinimized(), visible: control.isVisible() }
    } finally {
      control.destroy()
    }
  })
  console.log('Hosted Mac miniaturizes an independent BaseWindow:', supported)
  // With a stalled Dock the window server still commits the change, but
  // only after an ~8 s native timeout. The JS request can return before
  // or after that wait. Use the independent notification as the signal.
  const stalled = supported.minimized && !supported.sequence.includes('minimize')
  return { minimize: supported.minimized, timeout: stalled ? 16000 : undefined }
}

test('Dock activation brings back the last browser with its draft when no window remains visible', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value='Unsent message'")
  const win = await d.app.browserWindow(d.page)
  const activate = () =>
    d.app.evaluate(({ app }) => {
      app.emit('activate', { preventDefault() {} }, false)
    })
  const shown = () => win.evaluate((w) => w.isVisible() && !w.isMinimized())
  const { minimize, timeout } = await dockService(d)
  if (timeout) test.slow()
  const trace = await win.evaluateHandle((w) => {
    const records: string[] = []
    const started = performance.now()
    const record = (name: string) => {
      if (w.isDestroyed()) return
      const flags = [w.isVisible(), w.isMinimized(), w.isFocused(), w.isFullScreen()]
      records.push([Math.round(performance.now() - started), name, ...flags].join(' '))
    }
    const events = ['show', 'hide', 'focus', 'blur', 'minimize', 'restore'] as const
    const stops = events.map((name) => {
      const handler = () => record(name)
      w.on(name as 'focus', handler)
      return () => w.off(name as 'focus', handler)
    })
    record('ready')
    return { records, record, detach: () => stops.forEach((stop) => stop()) }
  })
  try {
    await win.evaluate((w) => w.focus())
    await expect.poll(shown).toBe(true)
    if (minimize) await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
    if (process.platform === 'darwin') expect(await win.evaluate((w) => w.isMinimizable())).toBe(true)
    // On desktops without a working minimize service, exercise the same
    // handler with an explicitly hidden window.
    await trace.evaluate((t) => t.record('before'))
    await win.evaluate((w, minimize) => (minimize ? w.minimize() : w.hide()), minimize)
    await trace.evaluate((t) => t.record('requested'))
    await expect.poll(shown, { timeout }).toBe(false)
    if (minimize) await expect.poll(() => win.evaluate((w) => w.isMinimized()), { timeout }).toBe(true)
    const before = d.app.windows().length
    await activate()
    await expect.poll(shown, { timeout }).toBe(true)
    expect(d.app.windows()).toHaveLength(before)
    expect(await d.guest("document.querySelector('input').value")).toBe('Unsent message')
    const next = d.app.waitForEvent('window')
    await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings' }))
    const settings = await next
    await expect(settings.getByRole('tab', { name: 'General' })).toBeVisible()
    const preferences = await d.app.browserWindow(settings)
    await expect.poll(() => preferences.evaluate((w) => w.isVisible())).toBe(true)
    await win.evaluate((w) => w.hide())
    await activate()
    expect(await shown()).toBe(false)
    await preferences.dispose()
    await closeNative(d, settings)
    await activate()
    await expect.poll(shown, { timeout }).toBe(true)
    expect(await d.guest("document.querySelector('input').value")).toBe('Unsent message')
  } finally {
    const events = await trace.evaluate(({ record, records, detach }) => {
      record('end')
      detach()
      return records
    })
    console.log('Dock timeline (ms event visible minimized focused fullscreen)', events)
    await trace.dispose()
    await win.dispose()
  }
})
test('the macOS Dock creates the requested window even when a different mode is key', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'Requires the native application Dock')
  await d.skip()
  const labels = await d.app.evaluate(({ app }) =>
    app.dock?.getMenu()?.items.map((item) => (item.type === 'separator' ? '|' : item.label)),
  )
  expect(labels).toEqual([
    'New Window',
    'New Incognito Window',
    '|',
    'Show Little Arc Windows',
    'Close Little Arc Windows',
  ])
  const open = async (id: string) => {
    const wait = d.app.waitForEvent('window')
    await dockAction(d, id)
    const page = await wait
    await expect(page.locator('.command input')).toBeVisible()
    return page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).options.mode)
  }
  expect(await open('incognito')).toBe('incognito')
  expect(await open('newWindow')).toBe('browser')
  expect(d.app.windows()).toHaveLength(3)
})

test('Show Sidebar over a full-screen player toggles an overlay and preserves both docking preferences', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const root = p.locator('.app')
  const title = () =>
    d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('sidebar')?.label)
  const isFull = () => d.guest('!!document.fullscreenElement')
  const overlay = p.getByRole('dialog', { name: 'Browser controls' })
  async function enter() {
    await d.guest(
      `document.querySelector('h1').addEventListener('click',()=>document.body.requestFullscreen(),{once:true});true`,
    )
    await d.guestClick('h1')
    await expect(p.locator('.panes.media-fullscreen')).toBeVisible()
    await p.mouse.move(656, 400)
    await expect.poll(isFull).toBe(true)
    await expect.poll(title).toBe('Show Sidebar')
    await expect(root).not.toContainClass('edge')
  }
  async function reveal() {
    await d.guestKey('S', [primary])
    await expect(root).toContainClass('edge')
    await expect(overlay).toBeVisible()
    await expect.poll(title).toBe('Hide Sidebar')
    await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5, y: 5 })
    expect(await isFull()).toBe(true)
  }
  async function hidden() {
    await expect(root).not.toContainClass('edge')
    await expect(overlay).not.toBeVisible()
    await expect.poll(title).toBe('Show Sidebar')
    expect(await isFull()).toBe(true)
  }
  await enter()
  await reveal()
  await d.snap(info.outputPath('player-sidebar.png'))
  await p.keyboard.press(mod + '+s')
  await hidden()
  await applicationAction(d, 'sidebar')
  await expect(overlay).toBeVisible()
  await p.keyboard.press('Escape')
  await hidden()
  await reveal()
  await p.mouse.click(650, 383)
  await hidden()
  await d.guestKey('Escape')
  await expect(p.locator('.panes.media-fullscreen')).toHaveCount(0)
  await expect(root).not.toHaveClass(/fullscreen|sidebar-hidden/)
  await expect.poll(title).toBe('Hide Sidebar')
  await applicationAction(d, 'sidebar')
  await expect(root).toContainClass('sidebar-hidden')
  await enter()
  await reveal()
  await expect(overlay).not.toBeVisible({ timeout: 5200 })
  await hidden()
  await d.guestKey('Escape')
  await expect(p.locator('.panes.media-fullscreen')).toHaveCount(0)
  await expect(root).not.toHaveClass(/fullscreen/)
  await expect(root).toContainClass('sidebar-hidden')
  await expect.poll(title).toBe('Show Sidebar')
})

test('extension window states follow native presentation, restore and keep the live draft', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const { minimize } = await dockService(d)
  await focusNativeWindow(d, d.page)
  const id = await options.evaluate(async () => (await chrome.windows.getCurrent()).id!)
  const update = (info: chrome.windows.UpdateInfo) =>
    options.evaluate(({ id, info }) => chrome.windows.update(id, info), { id, info })
  const normal = { state: 'normal', left: 92, top: 82, width: 842, height: 542 } as const
  const native = await d.app.browserWindow(d.page)
  const verify = async () => {
    await expect
      .poll(() => native.evaluate((w) => w.getBounds()))
      .toEqual({ x: 92, y: 82, width: 842, height: 542 })
    await expect(d.page.locator('.app')).not.toHaveClass(/fullscreen/)
  }
  await d.guest("document.querySelector('input').value='Keep this message'")
  expect(await update(normal)).toMatchObject(normal)
  await verify()
  expect((await update({ state: 'fullscreen' })).state).toBe('fullscreen')
  await expect(d.page.locator('.app')).toHaveClass(/fullscreen/)
  expect((await options.evaluate((id) => chrome.windows.get(id), id)).state).toBe('fullscreen')
  expect(await update(normal)).toMatchObject(normal)
  await verify()
  expect((await update({ state: 'maximized' })).state).toBe('maximized')
  await expect.poll(() => native.evaluate((w) => w.isMaximized())).toBe(true)
  expect(await update(normal)).toMatchObject(normal)
  await verify()
  if (minimize) {
    expect((await update({ state: 'minimized' })).state).toBe('minimized')
    await expect.poll(() => native.evaluate((w) => w.isMinimized())).toBe(true)
    await update({ focused: true })
    await expect.poll(() => native.evaluate((w) => w.isFocused() && !w.isMinimized())).toBe(true)
    await verify()
  }
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep this message')
  await native.dispose()
})

test('Sidebar Options holds a floating sidebar until Escape and releases under a stationary pointer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const root = p.locator('.app')
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  const box = (await handle.boundingBox())!
  await p.mouse.move(box.x + box.width / 2, 170)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2 - 46, 170, { steps: 6 })
  await p.mouse.up()
  const options = p.getByRole('button', { name: 'Sidebar Options' })
  const menu = p.locator('.sidebar-options')
  await expect(options).toBeVisible()
  await d.guest('window.unsaved = "still here"')
  await p.keyboard.press(mod + '+s')
  await expect(root).toHaveClass(/sidebar-hidden/)
  await expect(p.locator('.edge-sensor')).toBeVisible()
  await p.mouse.move(2, 230)
  await expect(root).toHaveClass(/edge/)
  await options.click()
  await expect(menu).toBeVisible()
  await expect(options).toHaveAttribute('aria-expanded', 'true')
  await d.snap(info.outputPath('sidebar-floating-options.png'))
  await checkSidebarOptions(p, 4)
  const reload = menu.getByRole('button').first()
  await expect(reload).toBeEnabled()
  await expect(reload).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(root).toHaveClass(/edge/)
  await options.click()
  await expect(menu).toBeVisible()
  await p.mouse.move(412, 235, { steps: 12 })
  await expect(reload).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(menu).toBeVisible()
  await expect(root).toHaveClass(/edge/)
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(root).not.toHaveClass(/edge/)
  await expect(root).toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.unsaved')).toBe('still here')
  await p.mouse.move(2, 320)
  await expect(root).toHaveClass(/edge/)
  await expect(options).toHaveAttribute('aria-expanded', 'false')
})

test('in full screen the floating sidebar waits at five points and stays put at six', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page,
    host = p.locator('.app')
  const start = Date.now()
  await p.clock.install({ time: start })
  try {
    await d.setWindowFullScreen(true)
    await expect(host).toHaveClass(/fullscreen/)
    await p.locator('.sidebar-button').first().click()
    await expect(host).toHaveClass(/sidebar-hidden/)
    await expect(p.locator('.edge-sensor')).toBeVisible()
    await p.mouse.move(350, 230)
    await p.clock.pauseAt(start + 120000)
    try {
      await p.mouse.move(6, 230)
      await p.clock.runFor(250)
      await expect(host).not.toHaveClass(/edge/)
      await p.mouse.move(5, 230)
      await p.clock.runFor(60)
      await p.mouse.move(4, 230)
      await p.clock.runFor(39)
      await expect(host).not.toHaveClass(/edge/)
      await p.clock.runFor(1)
      await expect(host).toHaveClass(/edge/)
    } finally {
      await p.clock.resume()
    }
  } finally {
    await d.setWindowFullScreen(false)
  }
})

test('a full-screen browser lets the page and Library use Escape before offering to exit', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const root = p.locator('.app')
  const entry = p.locator('.fullscreen-reminder')
  const again = p.locator('.shortcut-hint').filter({ hasText: 'again to exit fullscreen' })
  try {
    await d.setWindowFullScreen(true)
    await expect(root).toHaveClass(/fullscreen/)
    await expect(entry).toHaveAccessibleName('To exit full screen, press Escape.')
    await d.snap(info.outputPath('browser-fullscreen-entry.png'))
    await d.guest(`window.escapes = 0
      window.consume = true
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          window.escapes++
          if (window.consume) e.preventDefault()
        }
      },true)
      true`)
    await d.guestKey('Escape')
    await d.guestKey('Escape')
    await expect.poll(() => d.guest('escapes')).toBe(2)
    await expect(again).toHaveCount(0)
    await expect(root).toHaveClass(/fullscreen/)
    await d.guest('window.consume = false; true')
    await d.guestKey('Escape')
    await expect(again).toBeVisible()
    await expect(again.getByRole('button', { name: 'Edit the shortcut' })).toBeVisible()
    await d.snap(info.outputPath('browser-fullscreen-again.png'))
    // A native dialog's cancel action needn't prevent the keydown itself.
    await d.guest(
      'window.sheet=document.createElement("dialog"); document.body.append(sheet); sheet.showModal(); true',
    )
    await d.guestKey('Escape')
    await expect.poll(() => d.guest('sheet.open')).toBe(false)
    await expect(again).toHaveCount(0)
    await expect(root).toHaveClass(/fullscreen/)
    await d.guestKey('Escape')
    await expect(again).toBeVisible()
    await d.guest('window.consume = true; true')
    await d.guestKey('Escape')
    await expect(again).toHaveCount(0)
    await d.guest('window.consume = false; true')
    await d.guestKey('L', [primary, 'shift'])
    await expect(p.locator('.library')).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(p.locator('.library')).toHaveCount(0)
    await expect(again).toHaveCount(0)
    await expect(root).toHaveClass(/fullscreen/)
    await d.guestKey('Escape')
    await expect(again).toBeVisible()
    await d.guestKey('Escape')
    await expect(root).not.toHaveClass(/fullscreen/)
    await expect(again).toHaveCount(0)
    expect(await d.guest('document.title')).toBe('Hotel de Russie')
  } finally {
    await d.setWindowFullScreen(false)
  }
})

test('Escape in Library search leaves full screen immediately with no page behind it', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const root = p.locator('.app')
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.panes>.empty-page')).toBeVisible()
  try {
    await d.setWindowFullScreen(true)
    await expect(root).toHaveClass(/fullscreen/)
    await p.keyboard.press(mod + '+Shift+l')
    const library = p.locator('.library')
    await expect(library).toBeVisible()
    await library.getByText('Archived Tabs', { exact: true }).click()
    const field = p.getByLabel('Search Archive')
    await field.focus()
    await field.press('Escape')
    await expect(root).not.toHaveClass(/fullscreen/)
    await expect(library).toBeVisible()
    await expect(p.locator('.fullscreen-reminder, .exit-hint')).toHaveCount(0)
  } finally {
    await d.setWindowFullScreen(false)
  }
})

test('the full-screen Escape hint opens the shortcut and keeps the browser in its Space', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  try {
    await d.setWindowFullScreen(true)
    await expect(p.locator('.app')).toHaveClass(/fullscreen/)
    await d.guestKey('Escape')
    const edit = p.locator('.exit-hint').getByRole('button', { name: 'Edit the shortcut' })
    await expect(edit).toBeVisible()
    const ready = d.app.waitForEvent('window')
    await edit.click()
    const settings = await ready
    await expect(settings.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(settings.getByRole('button', { name: 'Exit', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await closeNative(d, settings)
    await expect(p.locator('.app')).toHaveClass(/fullscreen/)
    await expect(p.locator('.exit-hint')).toHaveCount(0)
  } finally {
    await d.setWindowFullScreen(false)
  }
})

test('Dock activation ignores an accepted Settings close while a canceled close keeps it in front', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = await d.app.browserWindow(d.page)
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings' }))
  const settings = await opened
  await expect(settings.getByRole('tab', { name: 'General' })).toBeVisible()
  const prefs = await d.app.browserWindow(settings)
  await expect.poll(() => prefs.evaluate((w) => w.isVisible())).toBe(true)
  const id = await prefs.evaluate((w) => w.id)
  await main.evaluate((w) => w.hide())
  const visible = () => main.evaluate((w) => w.isVisible() && !w.isMinimized())
  await expect.poll(visible).toBe(false)
  const activateDuringClose = (cancel: boolean) =>
    d.app.evaluate(
      ({ app, BrowserWindow }, args) => {
        const win = BrowserWindow.fromId(args.id)!
        if (args.cancel) win.prependOnceListener('close', (e: Electron.Event) => e.preventDefault())
        let accepted: boolean | undefined
        win.once('close', (e) => {
          accepted = !e.defaultPrevented
          // AppKit may deliver activation before NSWindowDidClose and
          // before isVisible() reflects the close. Don't wait for page teardown.
          app.emit('activate', { preventDefault() {} }, false)
        })
        win.close()
        return accepted
      },
      { id, cancel },
    )
  try {
    expect(await activateDuringClose(true)).toBe(false)
    expect(await visible()).toBe(false)
    const closed = settings.waitForEvent('close')
    expect(await activateDuringClose(false)).toBe(true)
    await closed
    await expect.poll(visible).toBe(true)
    expect(d.app.windows()).toHaveLength(1)
  } finally {
    await prefs.dispose()
    await main.dispose()
  }
})

test('a sidebar capped by the window follows the visible divider and keeps its wider size on hide', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const win = await d.app.browserWindow(p)
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = async (target: number) => {
    await win.evaluate((w, n) => w.setContentSize(n, 640), target)
    await expect.poll(() => p.evaluate(() => innerWidth)).toBe(target)
  }
  await handle.hover()
  await p.mouse.down()
  await p.mouse.move(503, 326, { steps: 6 })
  await p.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '500')
  await width(804)
  await expect(handle).toHaveAttribute('aria-valuenow', '402')
  await d.dragSidebarClosed()
  await width(1024)
  await p.keyboard.press(mod + '+s')
  await expect(handle).toHaveAttribute('aria-valuenow', '500')
  await width(804)
  await handle.hover()
  const box = (await handle.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2, { steps: 4 })
  await p.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '372')
  await handle.focus()
  await p.keyboard.press('Shift+ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '362')
  await width(690)
  await expect(handle).toHaveAttribute('aria-valuenow', '345')
  await p.keyboard.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '344')
  await win.dispose()
})

test('a custom Exit key controls both full-screen hints while plain Escape still reaches the site', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const editor = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await editor
  await settings.getByRole('tab', { name: 'Shortcuts' }).click()
  await settings.getByRole('searchbox').fill('Exit')
  await settings.getByRole('button', { name: 'Record Exit', exact: true }).click()
  await settings.keyboard.press(mod + '+Alt+Shift+U')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.escape).toBe('Mod+Alt+Shift+U')
  await closeNative(d, settings)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const root = p.locator('.app')
  const label = mod === 'Meta' ? '⌥⇧⌘U' : 'Ctrl+Alt+Shift+U'
  const hint = p.locator('.exit-hint')
  const exitKey = () => d.guestKey('U', [primary, 'alt', 'shift'])
  try {
    await d.guest(`window.escapes=0;window.consume=false
      window.addEventListener('keydown',e=>{
        if(e.key==='Escape')window.escapes++
        if(e.code==='KeyU'&&window.consume)e.preventDefault()
      },true);true`)
    await d.setWindowFullScreen(true)
    await expect(root).toHaveClass(/fullscreen/)
    const entry = p.locator('.fullscreen-reminder.window-entry')
    await expect(entry).toHaveAccessibleName('To exit full screen, press ' + label + '.')
    await expect(entry).toContainText(label)
    await d.guestKey('Escape')
    await d.guestKey('Escape')
    await expect.poll(() => d.guest('escapes')).toBe(2)
    await expect(hint).toHaveCount(0)
    await expect(root).toHaveClass(/fullscreen/)
    await exitKey()
    await expect(hint).toHaveAccessibleName(label + ' again to exit fullscreen')
    await expect(hint.locator('kbd')).toHaveText(label)
    await d.snap(info.outputPath('exit-custom-hint.png'))
    await d.guest('window.consume = true;true')
    await exitKey()
    await expect(hint).toHaveCount(0)
    await expect(root).toHaveClass(/fullscreen/)
    await d.guest('window.consume = false;true')
    await exitKey()
    await expect(hint).toBeVisible()
    await exitKey()
    await expect(root).not.toHaveClass(/fullscreen/)
  } finally {
    await d.setWindowFullScreen(false)
  }
})
