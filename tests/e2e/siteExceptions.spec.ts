import { test, expect, mod, type Desktop } from './browser'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

const first = 'https://example.test'
const second = 'https://second.test:8443'
const url = 'arc://settings/content/images'
async function start(d: Desktop) {
  await d.skip()
  await d.open(url)
  const web = d.page.locator('.web-settings:visible')
  const add = async (site: string, allow = false) => {
    await web.getByRole('button', { name: allow ? 'Add allowed site' : 'Add blocked site' }).click()
    const value = web.getByRole('dialog', { name: 'Add a site' }).getByLabel('Site', { exact: true })
    await value.fill(site)
    await value.press('Enter')
    await expect(web.getByRole('dialog')).toHaveCount(0)
  }
  const row = (site: string) => web.getByRole('group', { name: 'Permission for ' + site, exact: true })
  const dots = (site: string) => row(site).getByRole('button', { name: 'More actions for ' + site })
  const menu = web.getByRole('menu')
  const profile = async () => (await d.snapshot()).profiles[0]
  return { web, add, row, dots, menu, profile }
}

test('the site actions menu follows the rule, edits its address and opens details with a working Back button', async ({
  desktop: d,
}, info) => {
  const { web, add, row, dots, menu, profile } = await start(d)
  const p = d.page
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 840 + gap[1],
    deviceScaleFactor: await p.evaluate(() => window.devicePixelRatio),
    mobile: false,
  })
  try {
    await add(first)
    await expect(row(first)).toHaveAccessibleDescription('Not allowed to show images')
    const geometry = await row(first).evaluate((el) => {
      const card = el.closest('.ws-card')!.getBoundingClientRect()
      const origin = el.getBoundingClientRect()
      const rect = (selector: string) => {
        const r = el.querySelector(selector)!.getBoundingClientRect()
        return [r.left - origin.left, r.top - origin.top, r.width, r.height].map(Math.round)
      }
      return {
        row: [origin.x - card.x, origin.width, origin.height].map(Math.round),
        icon: rect('.ws-exception-icon'),
        more: rect('.ws-round'),
        title: rect('bdi'),
      }
    })
    expect(geometry).toMatchObject({ row: [60, 600, 48], icon: [0, 16, 16, 16], more: [564, 8, 32, 32] })
    expect(geometry.title[0]).toBe(32)
    await dots(first).click()
    await expect(menu.getByRole('menuitem')).toHaveText(['Allow', 'Edit', 'Remove'])
    const anchor = (await dots(first).boundingBox())!
    const popup = (await menu.boundingBox())!
    expect(popup.width).toBe(128)
    expect(popup.height).toBe(124)
    const pane = (await web.boundingBox())!
    expect((popup.x - pane.x) % 1).toBe(0)
    expect((popup.y - pane.y) % 1).toBe(0)
    expect(Math.abs(popup.x + 128 - anchor.x - 32)).toBeLessThan(1)
    expect(Math.abs(popup.y - anchor.y)).toBeLessThan(1)
    await web.screenshot({ path: info.outputPath('site-actions-menu.png') })
    await expect(menu.getByText('Allow', { exact: true })).toBeFocused()
    await p.keyboard.press('ArrowUp')
    await expect(menu.getByText('Remove', { exact: true })).toBeFocused()
    await p.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(dots(first)).toBeFocused()
    await dots(first).press('Enter')
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('Enter')
    const dialog = web.getByRole('dialog', { name: 'Edit site' })
    const field = dialog.getByLabel('Site', { exact: true })
    await expect(field).toHaveValue(first)
    await web.screenshot({ path: info.outputPath('site-actions-edit.png') })
    await field.fill(second)
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(row(first)).toHaveCount(0)
    await expect(row(second)).toHaveAccessibleDescription('Not allowed to show images')
    expect((await profile()).sites[first]).toBeUndefined()
    const filter = web.getByRole('searchbox', { name: 'Filter sites on page' })
    await filter.fill('second')
    await row(second)
      .getByRole('button', { name: 'View site details for ' + second })
      .click()
    await expect(web.locator('.ws-site-details').getByLabel('Images', { exact: true })).toHaveValue(
      'deny',
    )
    await web.getByRole('button', { name: 'Back to Images' }).click()
    await expect(filter).toHaveValue('')
    await dots(second).click()
    await menu.getByRole('menuitem', { name: 'Allow' }).click()
    await expect(row(second)).toHaveAccessibleDescription('Allowed to show images')
    await dots(second).click()
    await expect(menu.getByRole('menuitem')).toHaveText(['Block', 'Edit', 'Remove'])
    await menu.getByRole('menuitem', { name: 'Remove' }).click()
    await expect(row(second)).toHaveCount(0)
    expect((await profile()).sites[second]).toBeUndefined()
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('broad site exceptions can be narrowed without granting access to the other sites', async ({
  desktop: d,
}) => {
  const { web, add, row, dots, menu, profile } = await start(d)
  await add('[*.]example.test')
  const pattern = '*://[*.]example.test:*'
  await dots(pattern).click()
  await expect(menu.getByRole('menuitem')).toHaveText(['Edit', 'Remove'])
  await menu.getByRole('menuitem', { name: 'Edit' }).click()
  const field = web.getByRole('dialog', { name: 'Edit site' }).getByLabel('Site', { exact: true })
  await expect(field).toHaveValue(pattern)
  await field.fill(first)
  await field.press('Enter')
  await expect(row(first)).toHaveAccessibleDescription('Not allowed to show images')
  expect((await profile()).blockedSitePatterns).toBeUndefined()
  await add(second, true)
  await dots(first).click()
  await menu.getByRole('menuitem', { name: 'Edit' }).click()
  await field.fill(second)
  await expect(web.getByRole('alert')).toHaveText('This site already has a rule.')
  await expect(web.getByRole('button', { name: 'Save' })).toBeDisabled()
  await field.press('Escape')
  expect((await profile()).sites[first].permissions?.images).toBe('deny')
  expect((await profile()).sites[second].permissions?.images).toBe('allow')
  await d.open(siteSettingsEntry(first).url)
  await web.locator('.ws-site-details').getByLabel('Camera', { exact: true }).selectOption('deny')
  await d.open('arc://settings/content/camera')
  await expect(dots(first)).toHaveCount(0)
  await row(first)
    .getByRole('button', { name: 'Remove ' + first })
    .click()
  await expect(row(first)).toHaveCount(0)
  expect((await profile()).sites[first].permissions).toEqual({ images: 'deny' })
})

test('a different window changing the rule stops a stale site edit without overwriting either site', async ({
  desktop: d,
}) => {
  const { web, add, row, dots, menu, profile } = await start(d)
  await add(first)
  await dots(first).click()
  await menu.getByRole('menuitem', { name: 'Edit' }).click()
  const dialog = web.getByRole('dialog', { name: 'Edit site' })
  const input = dialog.getByLabel('Site', { exact: true })
  await input.fill(second)
  const save = dialog.getByRole('button', { name: 'Save' })
  await expect(save).toBeEnabled()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+n')
  const other = await wait
  const bar = other.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill(url)
  await bar.press('Enter')
  const panel = other.locator('.web-settings:visible')
  await panel.getByLabel('More actions for ' + first).click()
  await panel.getByRole('menuitem', { name: 'Allow' }).click()
  await expect(dialog.getByRole('alert')).toContainText('This rule changed')
  await expect(save).toBeDisabled()
  const owner = await d.app.browserWindow(d.page)
  await owner.evaluate((win) => win.focus())
  await owner.dispose()
  await d.page.bringToFront()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(row(first)).toHaveAccessibleDescription('Allowed to show images')
  const data = await profile()
  expect(data.sites[first].permissions?.images).toBe('allow')
  expect(data.sites[second]).toBeUndefined()
})
