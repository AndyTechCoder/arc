import { readFile } from 'node:fs/promises'
import { test, expect, mod } from './browser'

test('Delete browsing data scopes download history, protects files, and reopens with the last time chip selected', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("#file").click()')
  const latest = () =>
    p.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads[0])
  await expect.poll(async () => (await latest())?.state).toBe('completed')
  const file = await latest()
  expect(file.name).toBe('Rome.txt')
  const counts = () =>
    p.evaluate((profileId) => window.arc.request('browsingCounts', { profileId, since: 0 }), profileId)
  const before = await counts()
  expect(before.downloads).toBe(1)
  expect(before.pages).toBeGreaterThan(0)
  await d.open('chrome://settings/clearBrowserData')
  const panel = p.getByRole('dialog', { name: 'Delete browsing data' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await expect(panel.getByRole('button', { name: 'Last hour' })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('checkbox', { name: 'Cached images and files' })).not.toBeChecked()
  await expect(panel.getByRole('checkbox', { name: 'Download history' })).toHaveCount(0)
  const more = panel.getByRole('button', { name: 'More', exact: true })
  await more.click()
  await expect(panel.getByRole('menuitem', { name: 'Last 4 weeks' })).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await panel.getByRole('menuitem', { name: 'All time' }).click()
  await expect(panel.getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Last 15 minutes' }).click()
  await d.snap(info.outputPath('delete-browsing-data.png'))
  await panel.getByRole('button', { name: 'Show more' }).click()
  const downloads = panel.getByRole('checkbox', { name: 'Download history' })
  await expect(downloads).toBeFocused()
  await expect(panel).toContainText('1 entry.')
  const remove = panel.getByRole('button', { name: 'Delete data' })
  await panel.getByRole('checkbox', { name: 'Browsing history' }).uncheck()
  await expect(remove).toBeDisabled()
  await downloads.check()
  await d.snap(info.outputPath('delete-download-history.png'))
  await remove.click()
  await expect(panel).toHaveCount(0)
  await expect(p.locator('.web-settings')).toHaveAttribute('data-route', 'privacy')
  expect(await counts()).toMatchObject({ downloads: 0, pages: before.pages })
  expect(await latest()).toBeUndefined()
  expect(await readFile(file.path, 'utf8')).toBe('Travel journal')
  await d.restart()
  await d.open('arc://settings/clearBrowserData')
  const again = d.page.getByRole('dialog', { name: 'Delete browsing data' })
  await expect(again.getByRole('button', { name: 'Last 15 minutes' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.page.keyboard.press('Escape')
  await expect(again).toHaveCount(0)
})

test('resetting site settings from a Profile sheet leaves browsing history and the default policy alone', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open('arc://settings/content/notifications')
  const web = d.page.locator('.web-settings')
  const pattern = 'https://[*.]concerts.example:*'
  await web.getByRole('button', { name: 'Add blocked site' }).click()
  await web.getByLabel('Site', { exact: true }).fill(pattern)
  await web.locator('form').getByRole('button', { name: 'Add' }).click()
  await expect(
    web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }),
  ).toBeVisible()
  const original = (await d.snapshot()).profiles[0]
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByText('Clear Browsing Data', { exact: true }).click()
  const dialog = settings.getByRole('dialog', { name: 'Clear Browsing Data' })
  await expect(dialog).toContainText('1 page.')
  await dialog.getByRole('combobox', { name: 'Time range' }).selectOption({ label: 'Last 15 minutes' })
  await dialog.getByRole('checkbox', { name: 'Browsing history' }).click()
  await dialog.getByRole('checkbox', { name: 'Site settings' }).click()
  await d.snap(info.outputPath('profile-clear.png'), settings)
  await dialog.getByRole('button', { name: 'Clear Data' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(
    web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }),
  ).toHaveCount(0)
  const after = (await d.snapshot()).profiles[0]
  expect(after.blockedSitePatterns).toBeUndefined()
  expect(after.blockedPermissions).toEqual(original.blockedPermissions)
  const profileId = original.id
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('browsingCounts', { profileId, since: 0 }),
      profileId,
    ),
  ).toMatchObject({ pages: 1 })
})

test('the time picker keeps the selection visible as the Settings pane narrows and Escape returns to Privacy', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/privacy')
  const web = p.locator('.web-settings')
  await web.getByRole('button', { name: 'Delete browsing data' }).click()
  const picker = web.getByRole('group', { name: 'Time range' })
  const selected = picker.getByRole('button', { pressed: true })
  const chips = picker.locator('.ws-chip')
  await expect(chips).toHaveCount(5)
  await picker.getByRole('button', { name: 'More', exact: true }).click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await expect(selected).toHaveText('All time')
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(582, 480))
  await expect.poll(() => chips.count()).toBeLessThan(5)
  await expect(selected).toHaveText('All time')
  await expect.poll(() => picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await d.snap(info.outputPath('narrow-time-picker.png'))
  await win.evaluate((w) => w.setContentSize(982, 640))
  await win.dispose()
  await expect(chips).toHaveCount(5)
  await expect(selected).toHaveText('All time')
  await p.keyboard.press('Escape')
  await expect(web).toHaveAttribute('data-route', 'privacy')
  await expect(picker).toHaveCount(0)
  await expect(web.getByRole('button', { name: 'Delete browsing data' })).toBeEnabled()
})
