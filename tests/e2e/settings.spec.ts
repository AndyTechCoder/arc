import { test, expect, mod, type Desktop } from './browser'

// The window may disappear on key down before Chromium acknowledges key up.
async function closeWith(page: Desktop['page'], key: string) {
  const closed = page.waitForEvent('close')
  await page.keyboard.press(key).catch((e) => {
    if (!String(e).includes('Target page, context or browser has been closed')) throw e
  })
  await closed
}

async function open(d: Desktop) {
  await d.skip()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  settings.setDefaultTimeout(6000)
  await expect(settings.getByRole('tab', { name: 'Account' })).toHaveAttribute('aria-selected', 'true')
  await settings.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
  return settings
}

test('Settings uses a fixed frame, precise cards, independent Profiles and immediate saves', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([684, 650])
  await page.getByRole('tab', { name: 'General' }).click()
  const card = page.locator('.pref-card').first()
  await expect(card).toBeVisible()
  expect(await card.boundingBox()).toMatchObject({ x: 64, y: 108, width: 556 })
  for (const name of ['Warn before quitting', 'Block Cookie Banners']) {
    expect(await card.getByRole('switch', { name }).boundingBox()).toMatchObject({
      width: 36,
      height: 16,
    })
  }
  await page.getByRole('button', { name: 'Previews Settings…' }).click()
  await page.getByRole('checkbox', { name: 'Arc Folders' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.settings-window')).toBeVisible()
  await page.getByRole('tab', { name: 'Profiles' }).click()
  await page.screenshot({ path: info.outputPath('profiles.png') })
  await page.getByRole('button', { name: 'Add Profile' }).click()
  await page.getByRole('textbox', { name: 'Profile name' }).fill('Travel')
  await page.getByRole('button', { name: 'Create Profile' }).click()
  await page.getByLabel('Search engine', { exact: true }).selectOption('DuckDuckGo')
  await page.getByLabel('Archive tabs after').selectOption('168')
  await page.getByRole('button', { name: 'Search Settings…' }).click()
  await page.getByRole('button', { name: 'Add Site Search' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Exchange')
  await page.getByRole('textbox', { name: 'Shortcut' }).fill('xc')
  await page.getByRole('textbox', { name: /URL with/ }).fill(d.url + '?q=%s')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Exchange', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: /Default —/ }).click()
  await expect(page.getByLabel('Archive tabs after')).toHaveValue('12')
  await expect(page.getByLabel('Search engine', { exact: true })).toHaveValue('Google')
  const data = await d.snapshot()
  expect(data.profiles[1]).toMatchObject({ name: 'Travel', engine: 'DuckDuckGo', archiveHours: 168 })
  expect(data.profiles[1].searches.at(-1)).toMatchObject({ keyword: 'xc', template: d.url + '?q=%s' })
  expect(data.settings.folderPreview).toBe(false)
  await closeWith(page, mod + '+w')
  await d.restart()
  expect((await d.snapshot()).profiles[1]).toEqual(data.profiles[1])
})

test('Link destinations, custom shortcuts, command dispatch and dark mode', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Links' }).click()
  await page.screenshot({ path: info.outputPath('links.png') })
  await page.getByRole('button', { name: 'Air Traffic Control…' }).click()
  await page.getByRole('button', { name: 'New Route' }).click()
  await page.getByLabel('Route pattern').last().fill('travel.test')
  await page.getByLabel('Match type').last().selectOption('equals')
  const second = (await d.snapshot()).spaces[1]
  await page.getByLabel('Open in', { exact: true }).last().selectOption(second.id)
  await page.getByLabel('Default destination').selectOption('current')
  await page.screenshot({ path: info.outputPath('routing.png') })
  await page.keyboard.press('Escape')
  const data = await d.snapshot()
  expect(data.settings.routes.at(-1)).toMatchObject({
    match: 'equals',
    pattern: 'travel.test',
    target: second.id,
  })
  expect(data.settings.littleArc).toBe(false)
  await page.getByRole('tab', { name: 'Shortcuts' }).click()
  await page.getByRole('searchbox').fill('Show/Hide Sidebar')
  await page.getByRole('button', { name: 'Record Show/Hide Sidebar' }).click()
  await page.keyboard.press(mod + '+Shift+u')
  expect((await d.snapshot()).settings.shortcuts.sidebar).toBe('Mod+Shift+U')
  await page.getByRole('searchbox').fill('')
  await page.screenshot({ path: info.outputPath('shortcuts.png') })
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(page.locator('.settings-window')).toHaveCSS('color', 'rgb(248, 248, 253)')
  await page.getByRole('tab', { name: 'Advanced' }).click()
  const cards = page.locator('.advanced-settings > .pref-card')
  const feedback = cards.first().getByRole('switch', { name: /Haptic feedback/ })
  if (process.platform === 'darwin') {
    await expect(feedback).toBeChecked()
    await feedback.click()
    expect((await d.snapshot()).settings.haptics).toBe(false)
    await feedback.click()
    await expect(feedback).toBeChecked()
  } else await expect(feedback).toHaveCount(0)
  const first = (await cards.first().boundingBox())!
  const switchCard = (await cards.nth(1).boundingBox())!
  expect(switchCard.y - first.y - first.height).toBe(9)
  const rows = cards.nth(1).locator('.pref-field.short')
  const heights = await rows.evaluateAll((items) =>
    items.map((row) => row.getBoundingClientRect().height),
  )
  expect(heights.length).toBeGreaterThanOrEqual(4)
  expect(heights).toEqual([36, ...heights.slice(1).map(() => 37)])
  await page.screenshot({ path: info.outputPath('advanced-dark.png') })
  await closeWith(page, 'Escape')
  await d.page.keyboard.press(mod + '+Shift+u')
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  await d.page.keyboard.press(mod + '+s')
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
})
