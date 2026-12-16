import { test, expect, mod, type Desktop } from './browser'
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
    await expect(page.locator('.little-toolbar')).toBeVisible()
    await typeURL(page, d.url)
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
  expect(await menu.boundingBox()).toMatchObject({ width: 200, height: 96 })
  await p.keyboard.press('Escape')
  await resize(100)
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  await resize(65)
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await p.mouse.move(2, 214)
  await expect(p.locator('.app')).toHaveClass(/edge/)
  await d.snap(info.outputPath('floating.png'))
  expect(await p.locator('.sidebar').boundingBox()).toMatchObject({ x: 6, width: 164 })
  await p.mouse.move(101, 214)
  await p.mouse.move(332, 214)
  await expect(p.locator('.app')).not.toHaveClass(/edge/)
  await p.keyboard.press(mod + '+s')
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '228')
})
