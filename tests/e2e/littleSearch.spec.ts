import { expect, mod, primary, test, type Desktop } from './browser'
import { transfers } from './transfers'
import { windowPixel } from './windowCapture'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { littleSearchFrame, expandedLittleFrame } from '../../src/shared/littleFrame'

async function openSearch(d: Desktop, fromPage = false) {
  const next = d.app.waitForEvent('window')
  if (fromPage) await d.guestKey('N', [primary, 'alt'])
  else await d.page.keyboard.press(mod + '+Alt+n')
  d.page = await next
  const field = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  await expect(field).toBeFocused()
  return field
}

test('empty Little Arc is a compact search card that grows into History without moving its top-right corner', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  await main.keyboard.press(mod + '+y')
  await expect(main.locator('.web-history')).toBeVisible()
  await applicationAction(d, 'dark')
  const visible = await d.snapshot()
  await main.evaluate(
    ({ url, profileId }) =>
      window.arc.request('visit', { profileId, page: { url, title: 'Museum' }, count: true }),
    { url: d.url + 'museum', profileId: visible.spaces[0].profileId },
  )
  const workArea = await d.app.evaluate(
    ({ screen }) => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
  )
  const card = littleSearchFrame(workArea)
  const field = await openSearch(d)
  const little = d.page
  const handle = await d.app.browserWindow(little)
  const bounds = () => handle.evaluate((w) => w.getBounds())
  try {
    await expect.poll(bounds).toEqual(card)
    await expect(little.locator('.little-toolbar')).not.toBeVisible()
    await field.fill('Museum')
    await expect(little.getByRole('option').first()).toContainText('museum')
    await expect(little.locator('.selected .result-history')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    )
    await expect.poll(async () => (await little.locator('.command').boundingBox())!.width).toBe(490)
    expect(await little.locator('.command-input').boundingBox()).toMatchObject({ height: 64 })
    await d.snap(info.outputPath('little-search.png'))
    // Watch the native frame too. The web page can miss intermediate
    // sizes when the UI thread is busy during the first layout.
    const transition = await handle.evaluateHandle((win) => {
      const frames = [win.getBounds()]
      const sample = () => frames.push(win.getBounds())
      win.on('resize', sample)
      return () => {
        win.removeListener('resize', sample)
        sample()
        return frames
      }
    })
    await little.keyboard.press(mod + '+y')
    await expect(little.locator('.web-history')).toBeVisible()
    const expected = expandedLittleFrame(workArea, card)
    await expect.poll(bounds).toEqual(expected)
    await expect(little.locator('.command')).toHaveCount(0)
    await little.keyboard.press(mod + '+y')
    await expect(little.locator('.web-history')).toHaveCount(1)
    expect(await bounds()).toEqual(expected)
    const frames = await transition.evaluate((stop) => stop())
    await transition.dispose()
    // Arc changes from the card to the full window between consecutive
    // frames. History should never be laid out at a succession of widths.
    for (const frame of frames) expect([card, expected], JSON.stringify(frames)).toContainEqual(frame)
    await d.snap(info.outputPath('little-history.png'))
    const address = little.locator('.little-address')
    await expect(address).toHaveText('history')
    const copy = address.getByRole('button', { name: 'Copy URL' })
    await copy.click()
    const clipboard = () => d.app.evaluate(({ clipboard }) => clipboard.readText())
    await expect.poll(clipboard).toBe('arc://history')
    await little.keyboard.press(mod + '+f')
    const search = little.locator('.web-history .ws-search input')
    await expect(search).toBeFocused()
    await search.fill('Museum')
    await search.press('Enter')
    await expect(little.locator('.little-back')).toBeVisible()
    await expect(address).toHaveText('history')
    await copy.click()
    await expect.poll(clipboard).toBe('arc://history/?q=Museum')
    await little.locator('.little-back').click()
    await expect(search).toHaveValue('')
    expect(await bounds()).toEqual(expected)
    expect((await d.snapshot()).spaces[0].today).toEqual(visible.spaces[0].today)
    await little.keyboard.press(mod + '+w').catch((error) => {
      if (!little.isClosed()) throw error
    })
    await expect.poll(() => little.isClosed()).toBe(true)
  } finally {
    await handle.dispose()
    d.page = main
  }
})

test('the card closes without a page or expands to a real website and keeps its first address', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  await openSearch(d)
  await d.page
    .getByRole('button', { name: 'Close Little Arc' })
    .click()
    .catch((error) => {
      if (!d.page.isClosed()) throw error
    })
  await expect.poll(() => d.page.isClosed()).toBe(true)
  d.page = main
  await focusNativeWindow(d, main)
  expect((await d.snapshot()).archive).toHaveLength(0)
  const field = await openSearch(d)
  await field.fill(d.url + 'next')
  await field.press('Enter')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.little-toolbar')).toBeVisible()
  await expect.poll(() => d.page.evaluate(() => innerWidth)).toBeGreaterThan(490)
  expect(await d.guest('location.href')).toBe(d.url + 'next')
})

test('View History from Incognito focuses an existing regular History without opening another tab', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  await main.keyboard.press(mod + '+y')
  await expect(main.locator('.web-history')).toBeVisible()
  await main.evaluate(() => window.arc.request('command', { id: 'duplicate' }))
  const rows = main.locator('.side-row').filter({ hasText: 'History' })
  await expect(rows).toHaveCount(2)
  await d.open()
  await d.ready('Hotel de Russie')
  await expect(rows).toHaveCount(2)
  const opened = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Shift+n')
  const privateWindow = await opened
  const bar = privateWindow.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill(d.url + 'next')
  await bar.press('Enter')
  await expect(privateWindow.locator('.side-row.current')).toContainText('Italian Gardens')
  await privateWindow.keyboard.press(mod + '+y')
  await expect(main.locator('.side-row.current')).toContainText('History')
  await d.waitForWindowFocus(main)
  await expect(rows).toHaveCount(2)
  await expect(privateWindow.locator('.web-history')).toHaveCount(0)
  await expect(privateWindow.locator('.side-row.current')).toContainText('Italian Gardens')
  await expect(main.locator('.web-history')).not.toContainText('Italian Gardens')
})
test('Little Arc accepts a shortcut and stays focused while another window downloads', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const main = d.page
    const download = main.locator('.download-bin')
    await d.guestClick('#file')
    await expect(download).toHaveAttribute('data-state', 'progressing')
    // After the link click the site owns focus. Exercise Electron's actual
    // input routing here, including when the page is an embedded guest.
    const field = await openSearch(d, true)
    try {
      await field.fill(d.url + 'next')
      await field.press('Enter')
      await d.ready('Italian Gardens')
      await expect(d.page.locator('.floating-download, .little-transfer')).toHaveCount(0)
      await d.guestClick('input')
      await d.guest("document.querySelector('input').value = 'Lunch in Rome'")
      await expect(download).toHaveAttribute('data-state', 'progressing')
      finish()
      await expect(download).toHaveAttribute('data-file', 'Guide.txt', { timeout: 25000 })
      expect(requests()).toBe(1)
      await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
      expect(await d.guest('document.activeElement.value')).toBe('Lunch in Rome')
      expect(await d.guest('location.href')).toBe(d.url + 'next')
    } finally {
      d.page = main
    }
  })
})

test('switching windows dismisses the shortcut card and preserves a loaded Little Arc', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const field = await openSearch(d)
  await field.fill('unfinished search')
  const empty = d.page
  await focusNativeWindow(d, main)
  await expect.poll(() => empty.isClosed()).toBe(true)
  d.page = main
  expect((await d.snapshot()).archive).toHaveLength(0)
  const search = await openSearch(d)
  await search.fill(d.url + 'next')
  await search.press('Enter')
  await d.ready('Italian Gardens')
  const site = d.page
  await focusNativeWindow(d, main)
  await expect(site.locator('.app')).toHaveClass(/inactive/)
  expect(await d.guest('location.href')).toBe(d.url + 'next')
})

test('typing in the shortcut card reveals the window gradient without exposing an empty page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  await applicationAction(d, 'dark')
  const field = await openSearch(d)
  const card = d.page
  const bar = card.getByRole('dialog', { name: 'Command Bar' })
  const box = () => bar.boundingBox()
  await expect.poll(box).toEqual({ x: 0, y: 0, width: 490, height: 329 })
  await field.fill('qzxqzx')
  await expect(card.getByRole('option')).toHaveCount(1)
  await expect.poll(box).toEqual({ x: 0, y: 0, width: 490, height: 128 })
  await expect(card.getByRole('option')).toContainText('qzxqzx')
  await expect
    .poll(() => card.getByRole('option').boundingBox())
    .toEqual({ x: 10, y: 70, width: 470, height: 46 })
  await expect
    .poll(() => card.getByRole('button', { name: 'Close Little Arc' }).boundingBox())
    .toEqual({ x: 444, y: 20, width: 24, height: 24 })
  const ink = await windowPixel(d, 40, 277)
  expect(Math.max(...ink.map((x, i) => Math.abs(x - [18, 14, 31][i])))).toBeLessThan(12)
  await d.snap(info.outputPath('little-search-query.png'))
  await card.mouse.click(100, 239)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('qzxqzx')
  await expect(card.locator('.little-toolbar')).not.toBeVisible()
  await field.fill('')
  await expect.poll(box).toEqual({ x: 0, y: 0, width: 490, height: 329 })
  await card.keyboard.press('Escape').catch((error) => {
    if (!card.isClosed()) throw error
  })
  await expect.poll(() => card.isClosed()).toBe(true)
  d.page = main
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('copying a calculator result closes only an empty shortcut card', async ({ desktop: d }) => {
  await d.skip()
  const main = d.page
  const field = await openSearch(d)
  const card = d.page
  await field.fill('134*7')
  await expect(card.getByRole('option').first()).toContainText('938')
  await field.press('Enter').catch((error) => {
    if (!card.isClosed()) throw error
  })
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('938')
  await expect.poll(() => card.isClosed()).toBe(true)
  d.page = main
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('a late calculator copy cannot close a site opened from the shortcut card', async ({
  desktop: d,
}) => {
  await d.skip()
  const field = await openSearch(d)
  const pending = await d.app.evaluateHandle(({ clipboard }) => {
    const original = clipboard.writeText
    let received = ''
    let finish: () => void = () => {}
    clipboard.writeText = async (text) => {
      received = text
      await new Promise<void>((resolve) => {
        finish = resolve
      })
    }
    return {
      get: () => received,
      release: () => {
        clipboard.writeText = original
        finish()
      },
    }
  })
  try {
    await field.fill('134*7')
    await expect(d.page.getByRole('option').first()).toContainText('938')
    await field.press('Enter')
    await expect.poll(() => pending.evaluate((p) => p.get())).toBe('938')
    await field.fill(d.url + 'next')
    await field.press('Enter')
    await d.ready('Italian Gardens')
  } finally {
    await pending.evaluate((p) => p.release())
    await pending.dispose()
  }
  await expect(d.page.getByText('Copied Answer', { exact: true })).toBeVisible()
  expect(await d.guest('location.href')).toBe(d.url + 'next')
})
