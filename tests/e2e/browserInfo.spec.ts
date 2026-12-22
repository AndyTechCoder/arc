import { test, expect, mod } from './browser'

test('Arc URLs opens the live version in place, copies just the version and preserves navigation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const runtime = await d.app.evaluate(({ app }) => ({
    version: app.getVersion(),
    chromium: process.versions.chrome,
    electron: process.versions.electron,
    v8: process.versions.v8,
  }))
  const profile = (await d.snapshot()).profiles[0]
  await d.open('chrome://about/')
  const directory = p.frameLocator('iframe[title="Arc URLs"]')
  await expect(directory.getByRole('heading', { name: 'List of Arc URLs' })).toBeVisible()
  expect(await directory.locator('a').count()).toBeGreaterThan(10)
  const link = directory.getByRole('link', { name: 'arc://version', exact: true })
  await link.click()
  const version = p.frameLocator('iframe[title="About Version"]')
  const rows = version.getByRole('table')
  await expect(rows).toContainText(runtime.version)
  await expect(rows).toContainText(runtime.chromium)
  await expect(rows).toContainText(runtime.electron)
  await expect(rows).toContainText(runtime.v8)
  await expect(rows).toContainText(profile.id)
  await expect(rows).not.toContainText('Command Line')
  await expect(version.locator('script')).toHaveCount(0)
  await expect
    .poll(() => version.locator('img').evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBeGreaterThan(0)
  await d.snap(info.outputPath('about-version.png'))
  const number = await version.locator('#number').innerText()
  const copy = version.getByRole('button', { name: 'Copy version string' })
  await copy.click()
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(number)
  await expect(version.getByRole('status')).toHaveText('Copied version string to clipboard')
  await copy.press(mod + '+f')
  const search = p.getByRole('search', { name: 'Find in page' })
  await search.locator('input').fill('User Agent')
  await expect(search.getByRole('status')).toHaveText('1/1')
  await search.locator('input').press('Escape')
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect(link).toBeVisible()
  await p.getByRole('button', { name: 'Forward', exact: true }).first().click()
  await expect(rows).toBeVisible()
  await expect(p.locator('.side-row.current')).toContainText('About Version')
})

test('the version page never exposes a regular Profile path in a private window', async ({
  desktop: d,
}) => {
  await d.skip()
  const win = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const privateWindow = await win
  const bar = privateWindow.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill('arc://version')
  await bar.press('Enter')
  const table = privateWindow.frameLocator('iframe[title="About Version"]').getByRole('table')
  await expect(table).toContainText('Chromium')
  await expect(table).not.toContainText('Profile Path')
  await expect(table).not.toContainText((await d.snapshot()).profiles[0].id)
})
