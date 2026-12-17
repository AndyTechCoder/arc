import { test, expect, primary, mod } from './browser'

test('Back and Forward menus only list pages in their direction and jump to the chosen history index', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest('location.assign("/elsewhere")')
  await d.ready('Around Rome')
  await d.guest('location.assign("/next")')
  await d.ready('Italian Gardens')
  const p = d.page
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  const forwards = p.getByRole('button', { name: 'Forward', exact: true }).first()
  const box = (await back.boundingBox())!
  await back.click({ button: 'right' })
  const menu = p.getByRole('menu', { name: 'Back history' })
  const rows = menu.getByRole('menuitem')
  await expect(rows).toHaveText(['Around Rome', 'Italian Gardens', 'Hotel de Russie'])
  await d.snap(info.outputPath('history-back.png'))
  const rect = (await menu.boundingBox())!
  expect(rect).toMatchObject({ width: 220, height: 136 })
  expect(rect.x + 110).toBeCloseTo(box.x + box.width / 2, 1)
  expect(rect.y - 6).toBeCloseTo(box.y + box.height + 10, 1)
  const first = (await rows.first().boundingBox())!
  expect(first).toMatchObject({ width: 204, height: 40 })
  const label = (await rows.first().locator('span').boundingBox())!
  expect(label.x - rect.x).toBeCloseTo(40, 1)
  expect((await rows.first().locator('i').boundingBox())?.width).toBe(14)
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowDown')
  await expect(rows.nth(1)).toHaveClass(/chosen/)
  await p.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(forwards).toBeEnabled()
  await d.ready('Italian Gardens')
  await forwards.click({ button: 'right' })
  const forward = p.getByRole('menu', { name: 'Forward history' })
  await expect(forward.getByRole('menuitem')).toHaveText(['Around Rome', 'Italian Gardens'])
  await forward.getByRole('menuitem', { name: 'Around Rome' }).click()
  await d.ready('Around Rome')
  await expect(forwards).toBeEnabled()
  await forwards.click()
  await d.ready('Italian Gardens')
  await expect(forwards).toBeDisabled()
})

test('holding a toolbar arrow opens history without navigating on release and Escape preserves the page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.locator('.dev-toolbar').getByRole('button', { name: 'Site Settings' }).click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await d.guestKey('D', [primary, 'shift'])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const back = p.locator('.normal-toolbar').getByRole('button', { name: 'Back', exact: true })
  await expect(back).toBeEnabled()
  await back.hover()
  const menu = p.getByRole('menu', { name: 'Back history' })
  await p.mouse.down()
  await p.waitForTimeout(525)
  await expect(menu).toHaveCount(0)
  await expect(menu).toBeVisible()
  await p.mouse.up()
  await expect(menu.getByRole('menuitem')).toHaveText(['Hotel de Russie'])
  await d.ready('Italian Gardens')
  await d.snap(info.outputPath('toolbar-history.png'))
  expect(await menu.boundingBox()).toMatchObject({ width: 220, height: 56 })
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await d.ready('Italian Gardens')
  await back.click({ modifiers: process.platform === 'darwin' ? ['Control'] : [] })
  await d.ready('Hotel de Russie')
  await expect(menu).toHaveCount(0)
})

test('a history item jumps to its settings subpage, while modifier-click opens it separately', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings')
  const p = d.page
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-compact', 'true')
  await web.locator('main').getByRole('button', { name: 'Privacy and security', exact: true }).click()
  await web.getByRole('button', { name: 'Security', exact: true }).click()
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  await back.click({ button: 'right' })
  await p.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  await expect(web).toHaveAttribute('data-route', '')
  const prior = (await d.snapshot()).spaces[0].today
  await p
    .getByRole('button', { name: 'Forward', exact: true })
    .first()
    .click({ modifiers: [mod] })
  await expect(web).toHaveAttribute('data-route', 'privacy')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toHaveLength(prior.length + 1)
  expect(after.items[prior[0]]).toMatchObject({ kind: 'tab', pages: [{ url: 'arc://settings' }] })
})
