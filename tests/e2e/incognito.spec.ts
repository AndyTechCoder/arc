import type { Page } from '@playwright/test'
import { test, expect, mod } from './browser'

async function resizeSidebar(p: Page, target: number) {
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== target) {
    const start = (await grip.boundingBox())!
    const x = start.x + start.width / 2
    await p.mouse.move(x, 180)
    await p.mouse.down()
    await p.mouse.move(x + target - width, 180, { steps: 4 })
    await p.mouse.up()
  }
  await expect(p.locator('.sidebar')).toHaveCSS('width', target + 'px')
}

test('Incognito places the private badge and Clear above New Tab and keeps a separate Library', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const p = await next
  const bar = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill(d.url)
  await bar.press('Enter')
  const current = p.locator('.side-row.tab.current')
  await expect(current).toContainText('Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await expect(p.locator('.dev-toolbar')).toHaveCount(0)
  await resizeSidebar(p, 263)
  await p.mouse.move(220, 247)
  const badge = p.locator('.private-badge')
  const clear = p.getByRole('button', { name: 'Clear Unpinned Tabs' })
  await expect(badge).toHaveText('Incognito')
  await expect(clear).toBeVisible()
  await expect(clear.locator('svg')).toHaveCount(0)
  await expect(p.locator('.space-heading,.rule i,.empty-favorites')).toHaveCount(0)
  await d.snap(info.outputPath('private-hover.png'), p)
  expect(await badge.boundingBox()).toMatchObject({ x: 14, y: 97, height: 22 })
  expect(await p.locator('.side-row.new-tab').boundingBox()).toMatchObject({
    x: 8,
    y: 129,
    width: 247,
    height: 36,
  })
  expect(await current.boundingBox()).toMatchObject({ x: 8, y: 170, width: 247, height: 36 })
  await p.mouse.move(512, 233)
  await expect(clear).toHaveCount(0)
  await d.snap(info.outputPath('private-window.png'), p)
  await p.locator('.side-row.new-tab').click()
  await bar.fill(d.url + 'next')
  await bar.press('Enter')
  await expect(current).toContainText('Italian Gardens')
  const rows = p.locator('.side-row.tab')
  await expect(rows).toHaveCount(2)
  await p.keyboard.press(mod + '+Shift+l')
  const library = p.locator('.library')
  await expect(library.locator('.library-button')).toHaveText(['Media', 'Downloads', 'Easels'])
  await expect(library.locator('.empty-library')).toContainText('hidden in Incognito')
  await expect(library.locator('.show-media,.media-choices,.capture-tile')).toHaveCount(0)
  await d.snap(info.outputPath('private-library.png'), p)
  await p.keyboard.press('Escape')
  await expect(library).toHaveCount(0)
  await p.mouse.move(160, 115)
  await clear.click()
  await expect(rows).toHaveCount(0)
  await p.keyboard.press(mod + '+Shift+t')
  await expect(rows).toHaveCount(1)
  await expect(d.page.locator('.side-row.tab.current')).toContainText('Getting Started')
  expect((await d.snapshot()).archive).toEqual([])
})

test('a full-screen Incognito window keeps the empty card and floating sidebar dark behind New Tab', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const p = await next
  const bar = p.getByRole('combobox', { name: /Search or Enter URL/ })
  const host = p.locator('.app')
  const panel = p.locator('.sidebar')
  await expect(bar).toBeFocused()
  await expect(p.locator('.bar-info, .space-dot')).toHaveCount(0)
  await expect(p.locator('.command-layer')).not.toHaveClass(/bar-dark/)
  await expect(host).toHaveClass(/private-palette/)
  await expect(p.locator('.empty-lift')).toHaveCSS('background-color', 'rgb(38, 39, 42)')
  await d.snap(info.outputPath('private-entry.png'), p)
  await p.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await resizeSidebar(p, 264)
  await p.locator('.sidebar-button').first().click()
  await expect(host).toHaveClass(/sidebar-hidden/)
  await p.mouse.move(640, 200)
  try {
    await d.setWindowFullScreen(true, p)
    await expect(host).toHaveClass(/fullscreen/)
    await expect(host).toHaveClass(/edge/)
    const toolbar = p.locator('.empty-toolbar')
    const address = toolbar.getByRole('button', { name: 'Search or Enter URL…' })
    await expect(address).toBeVisible()
    const screen = await p.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }))
    await expect.poll(() => p.locator('.empty-lift').boundingBox()).toEqual(screen)
    expect(await toolbar.boundingBox()).toEqual({ ...screen, height: 33 })
    await d.snap(info.outputPath('private-hidden.png'), p)
    await address.click()
    await expect(bar).toBeFocused()
    await expect(p.locator('.command-layer')).toHaveClass(/bar-dark/)
    const first = p.getByRole('option').first()
    await expect(first).toContainText('Contact the Team')
    await expect(first).toHaveCSS('background-color', 'rgb(65, 72, 215)')
    await expect(panel.locator('.new-tab')).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.196)')
    expect(await panel.locator('.private-badge').boundingBox()).toMatchObject({
      x: 19,
      y: 56,
      height: 22,
    })
    expect(await panel.locator('.new-tab').boundingBox()).toMatchObject({
      x: 13,
      y: 88,
      width: 248,
      height: 36,
    })
    await p.mouse.move(640, 200)
    await d.snap(info.outputPath('private-floating.png'), p)
    await p.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
    await expect(p.locator('.side-row.tab')).toHaveCount(0)
    await p.keyboard.press(mod + '+t')
    await expect(bar).toBeFocused()
  } finally {
    if (!p.isClosed()) await d.setWindowFullScreen(false, p)
  }
})
