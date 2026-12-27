import { test, expect, mod, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'

async function place(d: Desktop, text: string) {
  await d.page.evaluate((text) => window.arc.request('clipboard', { text }), text)
}

test('the explicit Paste URL as New Tab command accepts a link and only edits non-URLs', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await place(d, 'Map of the gardens')
  await p.keyboard.press(mod + '+Alt+v')
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await expect(field).toHaveValue('Map of the gardens')
  await field.press('Escape')
  await place(d, d.url + 'next')
  await p.keyboard.press(mod + '+Alt+v')
  await d.ready('Italian Gardens')
})

test.describe('Paste and Go on Mac', () => {
  test.skip(process.platform !== 'darwin', 'AppKit detects likely URLs without reading copied text')
  test.beforeEach(async ({ desktop: d }) => {
    const version = await d.app.evaluate(() => process.getSystemVersion())
    const [major, minor] = version.split('.').map(Number)
    test.skip(major < 15 || (major === 15 && minor < 4), 'Plain text URL detection needs macOS 15.4')
    await d.skip()
    await focusNativeWindow(d, d.page)
  })
  test('holding Command over New Tab offers a copied link and releasing it restores New Tab', async ({
    desktop: d,
  }, info) => {
    const p = d.page
    const row = p.locator('.side-row.new-tab').first()
    await place(d, d.url + 'next')
    await row.hover()
    await expect(row).toHaveAccessibleName('New Tab')
    await p.keyboard.down('Meta')
    await expect(row).toHaveAccessibleName('Paste and Go')
    await d.snap(info.outputPath('paste-new-tab.png'))
    await p.keyboard.up('Meta')
    await expect(row).toHaveAccessibleName('New Tab')
    await p.mouse.move(3, 5)
    await p.keyboard.down('Meta')
    await row.hover()
    await expect(row).toHaveAccessibleName('Paste and Go')
    await row.click()
    await p.keyboard.up('Meta')
    await d.ready('Italian Gardens')
  })

  test('the empty Command Bar offers Paste and Go without disclosing or selecting the link', async ({
    desktop: d,
  }, info) => {
    const p = d.page
    await place(d, d.url + 'next')
    await p.keyboard.press('Meta+t')
    const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
    const row = p.getByRole('option').filter({ hasText: 'Paste and Go' })
    await expect(row).toHaveAttribute('aria-posinset', '2')
    await expect(row).toHaveAttribute('aria-selected', 'false')
    await expect(p.locator('.command')).not.toContainText(new URL(d.url).host)
    await expect(field).toHaveValue('')
    await d.snap(info.outputPath('paste-command.png'))
    await field.fill('folder')
    await expect(row).toHaveCount(0)
    await field.fill('')
    await expect(row).toBeVisible()
    await row.click()
    await d.ready('Italian Gardens')
  })

  test('a clipboard replacement cannot turn the offered paste into another navigation', async ({
    desktop: d,
  }) => {
    const p = d.page
    await place(d, 'This is not a URL')
    expect(await p.evaluate(() => window.arc.request('pasteURLHint', undefined))).toBe(null)
    await place(d, d.url + 'next')
    const change = await p.evaluate(() => window.arc.request('pasteURLHint', undefined))
    expect(change).not.toBeNull()
    await p.keyboard.press('Meta+t')
    const row = p.getByRole('option').filter({ hasText: 'Paste and Go' })
    await expect(row).toBeVisible()
    await place(d, d.url + 'elsewhere')
    await row.click()
    await expect(p.getByText('The copied link is no longer available.')).toBeVisible()
    await expect(p.getByRole('combobox', { name: /Search or Enter URL/ })).toHaveValue('')
    expect(await p.evaluate((change) => window.arc.request('pasteURL', { change }), change!)).toBe(null)
    expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
  })
})
