import { test, expect, type Desktop } from './browser'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { buildFixture } from './macFixture'

const viewport = (d: Desktop) => d.guest<number[]>('[innerWidth,innerHeight]')
const guestId = (d: Desktop) =>
  d.page
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
const open = (d: Desktop, id: number) =>
  d.app.evaluate(({ webContents }, id) => !!webContents.fromId(id)?.isDevToolsOpened(), id)
async function panel(d: Desktop, id: number, which: 'network' | 'console') {
  await expect
    .poll(
      () =>
        d.app.evaluate(
          async ({ webContents }, { id, which }) => {
            const tools = webContents.fromId(id)?.devToolsWebContents
            if (!tools || tools.isDestroyed()) return false
            const selector =
              which === 'network' ? '[aria-label="Clear network log"]' : '[aria-label="Clear console"]'
            return tools
              .executeJavaScript('!!document.querySelector(' + JSON.stringify(selector) + ')')
              .catch(() => false)
          },
          { id, which },
        ),
      { timeout: 15000 },
    )
    .toBe(true)
}

if (process.env.ARC_NATIVE_PAGES !== '0') {
  test('Network and Console toggle in the active page card while Inspect stays open', async ({
    desktop: d,
  }, info) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const size = await viewport(d)
    const id = await guestId(d)
    const tab = d.page.locator('.side-row.current')
    await d.page.getByLabel('Toggle Network Panel').click()
    await panel(d, id, 'network')
    await expect.poll(() => viewport(d)).not.toEqual(size)
    await expect(tab).toContainText('Hotel de Russie')
    await d.snap(info.outputPath('network-panel.png'))
    await applicationAction(d, 'inspect')
    await expect.poll(() => open(d, id)).toBe(true)
    await applicationAction(d, 'console')
    await expect.poll(() => open(d, id)).toBe(false)
    await expect.poll(() => viewport(d)).toEqual(size)
    await d.page.getByLabel('Toggle Console').click()
    await panel(d, id, 'console')
    await d.page.getByLabel('Toggle Console').click()
    await expect.poll(() => open(d, id)).toBe(false)
    await expect.poll(() => viewport(d)).toEqual(size)
    expect(await guestId(d)).toBe(id)
  })

  test('the frontend remembers the dock edge and follows tab selection without reloading the site', async ({
    desktop: d,
  }, info) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const size = await viewport(d)
    const id = await guestId(d)
    await d.guest('window.unsent="original"')
    // Choose a side via the same native docking API that drives the
    // Chromium front end. Subsequent opens go through the app menu.
    await d.app.evaluate(
      ({ webContents }, id) => webContents.fromId(id)!.openDevTools({ mode: 'bottom' }),
      id,
    )
    await expect.poll(() => open(d, id), { timeout: 15000 }).toBe(true)
    await expect.poll(async () => (await viewport(d))[1]).toBeLessThan(size[1])
    await applicationAction(d, 'devtools')
    await expect.poll(() => viewport(d)).toEqual(size)
    await applicationAction(d, 'devtools')
    await expect.poll(async () => (await viewport(d))[1], { timeout: 15000 }).toBeLessThan(size[1])
    expect((await viewport(d))[0]).toEqual(size[0])
    await d.open(d.url + 'next')
    await d.ready('Italian Gardens')
    await expect.poll(() => viewport(d)).toEqual(size)
    expect(await open(d, await guestId(d))).toBe(false)
    await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
    await expect.poll(async () => (await viewport(d))[1]).toBeLessThan(size[1])
    await d.snap(info.outputPath('devtools-bottom.png'))
    expect(await d.guest('window.unsent')).toBe('original')
    expect(await guestId(d)).toBe(id)
    await applicationAction(d, 'devtools')
    await expect.poll(() => viewport(d)).toEqual(size)
  })
}

async function detach(d: Desktop) {
  const id = await guestId(d)
  await d.guest('window.unsent="running"')
  await d.app.evaluate(
    ({ webContents }, id) => webContents.fromId(id)!.openDevTools({ mode: 'detach', activate: true }),
    id,
  )
  await expect.poll(() => open(d, id), { timeout: 15000 }).toBe(true)
  const focus = () =>
    d.app.evaluate(async ({ webContents, BaseWindow }, id) => {
      const guest = webContents.fromId(id)!
      const tools = guest.devToolsWebContents
      if (!tools) return false
      if (!guest.isDevToolsFocused())
        await tools.executeJavaScript('InspectorFrontendHost.bringToFront()')
      return (
        !BaseWindow.getFocusedWindow() &&
        guest.isDevToolsFocused() &&
        webContents.getFocusedWebContents() === tools
      )
    }, id)
  await expect.poll(focus, { timeout: 15000 }).toBe(true)
  return id
}

test('undocked DevTools consumes Close and leaves the inspected page open', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await detach(d)
  await applicationAction(d, 'close')
  await expect.poll(() => open(d, id)).toBe(false)
  await expect(d.page.locator('.side-row.current')).toContainText('Hotel de Russie')
  expect(await guestId(d)).toBe(id)
  expect(await d.guest('window.unsent')).toBe('running')
})

test('closing the floating inspector at its own window survives leaving and returning to the tab', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await guestId(d)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const fixture = process.platform === 'darwin' ? buildFixture(d) : undefined
  const id = await detach(d)
  const closed = await d.app.evaluate(
    async ({ webContents, BaseWindow }, { id, fixture }) => {
      const guest = webContents.fromId(id)!
      const tools = guest.devToolsWebContents
      if (
        !tools ||
        !guest.isDevToolsFocused() ||
        webContents.getFocusedWebContents() !== tools ||
        BaseWindow.getFocusedWindow()
      )
        return false
      if (fixture) {
        const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
        return req(fixture).closeInspector()
      }
      await tools.executeJavaScript('setTimeout(() => InspectorFrontendHost.closeWindow(), 0); true')
      return true
    },
    { id, fixture },
  )
  expect(closed).toBe(true)
  await expect.poll(() => open(d, id)).toBe(false)
  await focusNativeWindow(d, d.page)
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await expect.poll(() => guestId(d)).toBe(first)
  await d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' }).click()
  await expect.poll(() => guestId(d)).toBe(id)
  expect(await d.guest('window.unsent')).toBe('running')
  expect(await open(d, first)).toBe(false)
  expect(await open(d, id)).toBe(false)
  expect(
    await d.app.evaluate(({ webContents }, id) => !!webContents.fromId(id)?.devToolsWebContents, id),
  ).toBe(false)
})
