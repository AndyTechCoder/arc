import { sidebarFill, test, expect, mod } from './browser'
import { resizeSidebar } from './resizeSidebar'
import { applicationAction } from './nativeMenu'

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
    // Bare Xvfb can send a second configure event during the slide.
    // Compare the card, toolbar and viewport in a single layout sample.
    await expect
      .poll(() =>
        p.evaluate(() => {
          const page = document.querySelector('.empty-lift')?.getBoundingClientRect()
          const bar = document.querySelector('.empty-toolbar')?.getBoundingClientRect()
          return {
            page: page && [page.left, page.top, innerWidth - page.right, innerHeight - page.bottom],
            toolbar: bar && [bar.left, bar.top, innerWidth - bar.right, bar.height],
          }
        }),
      )
      .toEqual({ page: [0, 0, 0, 0], toolbar: [0, 0, 0, 33] })
    if (process.env.ARC_TEST_WINDOW_MANAGER === '1') {
      await expect
        .poll(() => p.evaluate(() => [innerWidth, innerHeight]))
        .toEqual(await p.evaluate(() => [screen.width, screen.height]))
    }
    await d.snap(info.outputPath('private-hidden.png'), p)
    await address.click()
    await expect(bar).toBeFocused()
    await expect(p.locator('.command-layer')).toHaveClass(/bar-dark/)
    const first = p.getByRole('option').first()
    await expect(first).toContainText('Contact the Team')
    await expect(first).toHaveCSS('background-color', 'rgb(65, 72, 215)')
    await sidebarFill(panel.locator('.new-tab')).toBe('rgba(255, 255, 255, 0.196)')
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

test('Shift-click in Incognito keeps Peek and its expanded tab in the private window', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("localStorage.setItem('area','public')")
  const baseline = (await d.snapshot()).spaces[0].today
  const created = d.app.waitForEvent('window')
  await applicationAction(d, 'incognito')
  const privateWindow = await created
  d.page = privateWindow
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  expect(await d.guest("localStorage.getItem('area')")).toBeNull()
  await d.guest("localStorage.setItem('area','private')")
  // Electron also reports native page views, including the live Peek.
  const windows = () => d.app.windows().filter((w) => w.url() === main.url())
  expect(windows()).toHaveLength(2)
  await d.guestClick('#link', ['shift'])
  const peek = privateWindow.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  await d.ready('Italian Gardens')
  expect(await d.guest("localStorage.getItem('area')")).toBe('private')
  await d.guest("document.querySelector('input').value='secret draft'")
  await expect(privateWindow.locator('.private-badge')).toBeVisible()
  await d.snap(info.outputPath('private-peek.png'))
  await privateWindow.getByLabel('Expand Peek', { exact: true }).click()
  await expect(peek).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('secret draft')
  await expect(privateWindow.locator('.side-row.tab')).toHaveCount(2)
  expect(windows()).toHaveLength(2)
  d.page = main
  const data = await d.snapshot()
  expect(data.spaces[0].today).toEqual(baseline)
  const visited = await main.evaluate(
    (profileId) => window.arc.request('history', { profileId }),
    data.profiles[0].id,
  )
  expect(visited.map((entry) => entry.url)).not.toContain(d.url + 'next')
  expect(await d.guest("localStorage.getItem('area')")).toBe('public')
})
