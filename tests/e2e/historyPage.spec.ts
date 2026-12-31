import { test, expect, mod, type Desktop } from './browser'

const samples = [
  ['A journal of Rome', 'rome.example'],
  ['Italian Gardens', 'rome.example'],
  ['Two days in Naples', 'tuscany.example'],
  ['Three days in Tuscany', 'tuscany.example'],
  ['Hotel de Russie', 'rome.example'],
  ['Around Rome', 'rome.example'],
  ['Trastevere at Night', 'rome.example'],
  ['Day Trip to Siena', 'tuscany.example'],
]
async function seed(d: Desktop, items = samples) {
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    async ({ items, profileId }) => {
      for (const [title, domain] of items) {
        const url = domain.startsWith('http:')
          ? domain
          : 'https://' + domain + '/visits?title=' + encodeURIComponent(title)
        await window.arc.request('visit', { profileId, page: { url, title }, count: true })
        await new Promise((r) => setTimeout(r, 2))
      }
    },
    { items, profileId },
  )
}
async function showHistory(d: Desktop) {
  await d.page.keyboard.press(mod + '+y')
  const web = d.page.locator('.web-history')
  await expect(web).toHaveAttribute('data-view', 'date')
  return web
}

test('View History opens the Profile history with 36px rows, a compact drawer and exact width breakpoint', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const web = await showHistory(d)
  await expect(web.getByText('Your browsing history appears here')).toBeVisible()
  await seed(d)
  const rows = web.getByRole('row')
  await expect(rows).toHaveCount(8)
  const rect = (await web.boundingBox())!
  expect(await rows.first().boundingBox()).toMatchObject({ height: 36, x: rect.x + 24, y: rect.y + 197 })
  expect(await web.getByRole('checkbox').first().boundingBox()).toMatchObject({ width: 32, height: 32 })
  await d.snap(info.outputPath('history-compact.png'))
  await web.getByRole('button', { name: 'Main menu' }).click()
  await expect(web.locator('.ws-drawer')).toBeVisible()
  // A compositor transform can give a subpixel width during the slide.
  // Check the card's exact width and final resting edge after it settles.
  await expect(web.locator('.ws-drawer')).toHaveCSS('width', '256px')
  await expect
    .poll(() => web.locator('.ws-drawer').boundingBox())
    .toMatchObject({ x: rect.x, width: 256 })
  await web.getByRole('button', { name: 'Tabs from other devices' }).click()
  await expect(web).toHaveAttribute('data-view', 'syncedTabs')
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect(rows).toHaveCount(8)
  await web.getByRole('tab', { name: 'By group' }).click()
  await expect(web.getByRole('grid')).toHaveCount(2)
  await expect(web.getByRole('grid', { name: 'tuscany.example' }).getByRole('row')).toHaveCount(3)
  await p.keyboard.press(mod + '+y')
  await expect(web).toHaveAttribute('data-view', 'date')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  // The hosted Mac screen is only 1024 points wide, including the sidebar.
  // Constrain the pane directly for the two sizes too wide for that display.
  for (const width of [1023, 1024]) {
    await web.evaluate((el, width) => {
      el.style.width = width + 'px'
      el.style.flexShrink = '0'
    }, width)
    await expect.poll(() => web.evaluate((el) => el.clientWidth)).toBe(width)
    await expect(web).toHaveAttribute('data-compact', String(width < 1024))
  }
  expect(await web.getByRole('navigation').boundingBox()).toMatchObject({ width: 256 })
  expect(await rows.first().boundingBox()).toMatchObject({ x: rect.x + 280 })
  await web.evaluate((el) => {
    el.style.removeProperty('width')
    el.style.removeProperty('flex-shrink')
  })
  if (process.platform !== 'darwin') {
    const win = await d.app.browserWindow(p)
    await win.evaluate((w) => w.setContentSize(1418, 820))
    await win.dispose()
    await expect.poll(() => web.evaluate((el) => el.clientWidth)).toBe(1180)
    await d.snap(info.outputPath('history-wide.png'))
  }
})

test('Find in History, More from this site and matching URLs remain local', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await seed(d)
  const p = d.page
  const web = await showHistory(d)
  const rows = web.getByRole('row')
  await expect(rows).toHaveCount(8)
  await p.keyboard.press(mod + '+f')
  const search = web.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.press('Escape')
  await rows.first().getByRole('checkbox').click()
  await expect(web.getByRole('status')).toHaveText('1 selected')
  await p.keyboard.press(mod + '+f')
  await expect(search).toBeFocused()
  await search.fill('rome')
  await expect(web.getByText("Found 5 search results for 'rome'")).toBeVisible()
  await expect(rows).toHaveCount(5)
  await d.snap(info.outputPath('history-search.png'))
  await search.fill('no matches at all')
  await expect(web.getByText('No search results')).toBeVisible()
  await search.press('Escape')
  await expect(rows).toHaveCount(8)
  await rows.first().getByRole('button', { name: 'Actions' }).click()
  await d.snap(info.outputPath('history-menu.png'))
  await web.getByRole('menuitem', { name: 'More from this site' }).click()
  await expect(search).toHaveValue('host:tuscany.example')
  await expect(rows).toHaveCount(3)
  await web.getByRole('button', { name: 'Clear search' }).click()
  await expect(rows).toHaveCount(8)
  await rows.first().getByRole('button', { name: 'Actions' }).click()
  await web.getByRole('menuitem', { name: 'Delete from history' }).click()
  await expect(rows).toHaveCount(7)
  await expect(web.getByRole('link', { name: 'Day Trip to Siena' })).toHaveCount(0)
  expect(await p.locator('webview').count()).toBe(0)
  expect(JSON.stringify((await d.snapshot()).items)).not.toContain('no matches at all')
})

test('range selection can be canceled, deleted and restored as a visible set of tabs in one undo step', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const urls = ['postcard', 'next', 'elsewhere', '?4', '?5', '?6', ''].map((path) => d.url + path)
  await seed(
    d,
    urls.map((url, i) => ['Local visit ' + (i + 1), url]),
  )
  const web = await showHistory(d)
  const checks = web.getByRole('checkbox')
  await expect(checks).toHaveCount(7)
  await checks.nth(1).click()
  await checks.nth(4).click({ modifiers: ['Shift'] })
  await expect(web.getByRole('status')).toHaveText('4 selected')
  await d.snap(info.outputPath('history-range.png'))
  await p.keyboard.press('Delete')
  const dialog = web.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await d.snap(info.outputPath('history-delete.png'))
  await p.locator('.wh-shade').click({ position: { x: 8, y: 8 } })
  await expect(dialog).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(web.getByRole('status')).toHaveText('4 selected')
  await expect(checks.nth(4)).toBeFocused()
  await expect(checks).toHaveCount(7)
  await web.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(checks).toHaveCount(3)
  expect(await web.getByRole('link').allTextContents()).toEqual([
    'Local visit 7',
    'Local visit 2',
    'Local visit 1',
  ])
  await checks.last().click()
  await checks.first().click({ modifiers: ['Shift'] })
  await expect(web.getByRole('status')).toHaveText('3 selected')
  await web.getByRole('button', { name: 'Open', exact: true }).click()
  await d.ready('Hotel de Russie')
  const state = await d.snapshot()
  const { today, activeId } = state.spaces[0]
  expect(activeId).toBe(today[1])
  expect(today.map((id) => state.items[id]).map((t) => t.kind === 'tab' && t.pages[0].url)).toEqual([
    'arc://history',
    urls[6],
    urls[1],
    urls[0],
  ])
  await expect(p.locator('webview')).toHaveCount(1)
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect(web).toBeVisible()
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual([today[0]])
})

test('a second page of History is loaded on scroll and Select All confirms a large set', async ({
  desktop: d,
}) => {
  await d.skip()
  await seed(
    d,
    Array.from({ length: 137 }, (_, i) => ['Record ' + (i + 1), 'pagination.example']),
  )
  const web = await showHistory(d)
  await expect(web.getByRole('row')).toHaveCount(125)
  await web.locator('main').evaluate((e) => (e.scrollTop = e.scrollHeight))
  await expect(web.getByRole('row')).toHaveCount(137)
  await expect(web.getByRole('link').last()).toHaveText('Record 1')
  const last = web.getByRole('checkbox').last()
  await last.click()
  const before = (await last.boundingBox())!.y
  await seed(d, [['New visit', 'pagination.example']])
  await expect(web.getByRole('row')).toHaveCount(138)
  await expect(last).toHaveAttribute('aria-checked', 'true')
  await expect(last).toBeFocused()
  await expect.poll(async () => (await last.boundingBox())!.y).toBeCloseTo(before, 1)
  await d.page.keyboard.press(mod + '+a')
  await expect(web.getByRole('status')).toHaveText('138 selected')
  await web.getByRole('button', { name: 'Open', exact: true }).click()
  const question = web.getByRole('dialog', { name: 'Open 138 tabs?' })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Cancel' }).click()
  await web.getByRole('button', { name: 'Clear selection' }).click()
  await expect(web.getByRole('checkbox', { checked: true })).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})
test('History search links, site terms and fast edits stay in this window’s navigation stack', async ({
  desktop: d,
}) => {
  await d.skip()
  await seed(d)
  const p = d.page
  const web = p.locator('.web-history')
  const rows = web.getByRole('row')
  const field = web.getByRole('searchbox')
  const bar = p.getByRole('combobox', { name: /Search or Enter URL/ })
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  const next = p.getByRole('button', { name: 'Forward', exact: true }).first()
  await d.open('chrome://history/?q=host%3Atuscany.example+Siena')
  await expect(field).toHaveValue('host:tuscany.example Siena')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Day Trip to Siena')
  await p.keyboard.press(mod + '+l')
  await expect(bar).toHaveValue('arc://history/?q=host%3Atuscany.example+Siena')
  await bar.press('Escape')
  await field.fill('ro')
  await field.pressSequentially('me')
  await expect(rows).toHaveCount(5)
  await web.getByRole('tab', { name: 'By group' }).click()
  await expect(field).toHaveValue('rome')
  await expect(rows).toHaveCount(5)
  await back.click()
  await expect(web).toHaveAttribute('data-view', 'date')
  await expect(field).toHaveValue('rome')
  await back.click()
  await expect(field).toHaveValue('host:tuscany.example Siena')
  await expect(rows).toHaveCount(1)
  await expect(back).toBeDisabled()
  await next.click()
  await expect(field).toHaveValue('rome')
  await field.fill('private test + ☕')
  await expect(next).toBeDisabled()
  await p.keyboard.press(mod + '+l')
  await expect(bar).toHaveValue('arc://history/?q=private+test+%2B+%E2%98%95')
  await bar.press('Escape')
  await p.keyboard.press(mod + '+r')
  await expect(field).toHaveValue('private test + ☕')
  const saved = JSON.stringify(await d.snapshot())
  expect(saved).not.toContain('private+test')
  expect(saved).not.toContain('tuscany.example')
  expect(saved).not.toContain('arc://history/?')
  await d.restart()
  await expect(d.page.locator('.web-history').getByRole('row')).toHaveCount(8)
})

test('Settings searches restore the right results from Back and clear on a new branch', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const web = p.locator('.web-settings')
  const field = web.locator('input[aria-label="Search settings"]')
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  const next = p.getByRole('button', { name: 'Forward', exact: true }).first()
  await d.open('chrome://settings/?search=memory')
  await expect(field).toHaveValue('memory')
  await web.getByRole('button', { name: 'Performance' }).click()
  await expect(web).toHaveAttribute('data-route', 'performance')
  await back.click()
  await expect(field).toHaveValue('memory')
  await expect(web.getByRole('button', { name: 'Performance' })).toBeVisible()
  await field.fill('dns')
  await expect(next).toBeDisabled()
  await web.getByRole('button', { name: 'Security', exact: true }).click()
  await expect(web).toHaveAttribute('data-route', 'security')
  await p.keyboard.press(mod + '+f')
  await field.fill('zoom')
  await expect(field).toHaveValue('zoom')
  await expect(web.locator('main')).toContainText('Search results')
  await back.click()
  await expect(web).toHaveAttribute('data-route', 'security')
  await expect(field).toHaveValue('')
  await next.click()
  await expect(field).toHaveValue('zoom')
  expect(JSON.stringify((await d.snapshot()).items)).not.toContain('search=')
})
