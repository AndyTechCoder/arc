import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

const read = (d: Desktop, name = 'palette-background', selector?: string) =>
  d.guest<string>(
    "getComputedStyle(document.documentElement).getPropertyValue('--arc-" + name + "').trim()",
    selector,
  )
async function change(d: Desktop, on: boolean) {
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('command', { id: 'settings' }))
  const prefs = await next
  await prefs.getByRole('tab', { name: 'Advanced' }).click()
  const option = prefs.getByRole('switch', { name: 'Allow websites to get your theme data' })
  await expect(option).toHaveAttribute('aria-checked', String(!on))
  await option.click()
  await expect.poll(async () => (await d.snapshot()).settings.shareTheme).toBe(on)
  const win = await d.app.browserWindow(prefs)
  await win.evaluate((w) => w.close())
  await win.dispose()
}

test('Space color opt-in updates untouched page markup and live Peeks, and is reversible without a reload', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'palette')
  await d.ready('Color sample')
  expect(await read(d)).toBe('')
  expect(await d.guest('initial')).toBe('')
  await d.guest('document.querySelector("input").value="keep it"')
  await change(d, true)
  const theme = (await d.snapshot()).spaces[0].theme
  await expect
    .poll(() => read(d, 'background-gradient-color0'))
    .toBe(theme.colors[0].toUpperCase() + 'FF')
  expect(await read(d)).toMatch(/^#[A-F0-9]{6}FF$/)
  expect(
    await d.guest(
      '[document.documentElement.getAttribute("style"),document.querySelectorAll("style").length]',
    ),
  ).toEqual([null, 0])
  const p = d.page
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await p.getByLabel('Preset 4').click()
  await p.keyboard.press('Escape')
  await expect.poll(() => read(d, 'background-gradient-color0')).toBe('#F25E6BFF')
  expect(await read(d, 'background-gradient-color1')).toBe('')
  const changed = await read(d)
  await d.guestClick('#link', ['shift'])
  const peek = '.page-frame.visible.peek webview'
  await expect.poll(() => d.guest('document.title', peek)).toBe('Italian Gardens')
  await expect.poll(() => read(d, 'palette-background', peek)).toBe(changed)
  await d.guestKey('Escape', [], peek)
  await expect(p.locator(peek)).toHaveCount(0)
  await change(d, false)
  await expect.poll(() => read(d)).toBe('')
  expect(await read(d, 'background-gradient-color0')).toBe('')
  expect(await d.guest('document.querySelector("input").value')).toBe('keep it')
})

test('a new page and Little Arc have color at first script, an Incognito page has none', async ({
  desktop: d,
}) => {
  await d.skip()
  await change(d, true)
  await d.restart()
  const main = d.page
  await d.open(d.url + 'palette')
  await d.ready('Color sample')
  const background = await read(d)
  expect(background).toMatch(/^#[A-F0-9]{6}FF$/)
  expect(await d.guest('initial')).toBe(background)
  for (const privateWindow of [false, true]) {
    const next = d.app.waitForEvent('window')
    await main.evaluate(
      (incognito) => window.arc.request('openWindow', { mode: incognito ? 'incognito' : 'little' }),
      privateWindow,
    )
    d.page = await next
    await d.enter(d.url + 'palette')
    await d.ready('Color sample')
    const expected = privateWindow ? '' : background
    expect(await d.guest('initial')).toBe(expected)
    expect(await read(d)).toBe(expected)
    const handle = await d.app.browserWindow(d.page)
    await handle.evaluate((w) => w.close())
    await handle.dispose()
    d.page = main
  }
})
