import { test, expect, mod } from './browser'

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
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== 263) {
    const start = (await grip.boundingBox())!
    const x = start.x + start.width / 2
    await p.mouse.move(x, 180)
    await p.mouse.down()
    await p.mouse.move(x + 263 - width, 180, { steps: 4 })
    await p.mouse.up()
  }
  await expect(p.locator('.sidebar')).toHaveCSS('width', '263px')
  await p.mouse.move(220, 247)
  const badge = p.locator('.private-badge')
  const clear = p.getByRole('button', { name: 'Clear Unpinned Tabs' })
  await expect(badge).toHaveText('Incognito')
  await expect(clear).toBeVisible()
  await expect(clear.locator('svg')).toHaveCount(0)
  await expect(p.locator('.space-heading,.rule i,.empty-favorites')).toHaveCount(0)
  await d.snap(info.outputPath('private-hover.png'), p)
  expect(await badge.boundingBox()).toMatchObject({ x: 18, y: 97, height: 22 })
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
