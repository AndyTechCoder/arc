import { captureNative } from './windowCapture'
import { test, expect, mod } from './browser'
import { applicationAction, focusNativeWindow } from './nativeMenu'

test('About has its own fixed-size window, live version, icon and three licensing links', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const created = d.app.waitForEvent('window')
  await applicationAction(d, 'about')
  const panel = await created
  await expect(panel.getByRole('heading', { name: 'Arc Rebuilt' })).toBeVisible()
  const win = await d.app.browserWindow(panel)
  const { version, engine } = await d.app.evaluate(({ app }) => ({
    version: app.getVersion(),
    engine: process.versions.chrome,
  }))
  await expect(panel.locator('#version')).toContainText('Version ' + version + ' (')
  await expect(panel.locator('#engine')).toHaveText('Chromium Engine Version ' + engine)
  await expect(panel.getByRole('link')).toHaveCount(3)
  await expect(panel.locator('img')).toHaveJSProperty('complete', true)
  await expect(panel.locator('img')).toHaveAttribute('src', 'icon.png')
  await focusNativeWindow(d, panel)
  try {
    expect(await win.evaluate((w) => w.isResizable())).toBe(false)
    expect(await win.evaluate((w) => w.getContentSize())).toEqual([360, 230])
    const frames = await panel.evaluate(() =>
      ['img', 'h1', '#version', '.creator', '.credits'].map((selector) => {
        const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect()
        return [x, y, width, height]
      }),
    )
    expect(frames[0]).toEqual([147, 15, 66, 66])
    expect(frames.slice(1).map((f) => f[1])).toEqual([87, 111, 147, 170])
    expect(frames[4][3]).toBeLessThanOrEqual(52)
    await panel.screenshot({ path: info.outputPath('about.png') })
    if (process.platform === 'darwin')
      await captureNative(win, info.outputPath('about-native.png'), true)
    await d.app.evaluate(({ nativeTheme }) => {
      nativeTheme.themeSource = 'dark'
    })
    await expect(panel.locator('html')).toHaveClass('dark')
    await panel.screenshot({ path: info.outputPath('about-dark.png') })
    await d.app.evaluate(({ nativeTheme }) => {
      nativeTheme.themeSource = 'light'
    })
    await panel.locator('[data-page=credits]').click()
    await expect(p.frameLocator('iframe[title="Credits"]').locator('.page-title')).toHaveText('Credits')
    await applicationAction(d, 'about')
    await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
    expect(d.app.windows().filter((w) => w.url().endsWith('/about.html'))).toHaveLength(1)
    await panel.locator('[data-page=acknowledgements]').click()
    await expect(p.frameLocator('iframe[title="Acknowledgements"]').locator('h1')).toHaveText(
      'Acknowledgements',
    )
    const profileId = (await d.snapshot()).profiles[0].id
    await d.app.evaluate(({ session }, profileId) => {
      session.fromPartition('persist:arc-' + profileId).protocol.handle(
        'https',
        (req) =>
          new Response('<title>' + new URL(req.url).hostname + '</title>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      )
    }, profileId)
    await focusNativeWindow(d, panel)
    await panel.getByRole('link', { name: 'Chromium', exact: true }).click()
    await d.ready('www.chromium.org')
    await focusNativeWindow(d, panel)
    const closed = panel.waitForEvent('close', { timeout: 6500 })
    await panel.keyboard.press(mod + '+w').catch(() => {})
    await closed
    await d.ready('www.chromium.org')
  } finally {
    await win.dispose()
  }
})

test('credits during setup leave the unfinished regular window alone', async ({ desktop: d }) => {
  const created = d.app.waitForEvent('window')
  await applicationAction(d, 'about')
  const panel = await created
  await focusNativeWindow(d, panel)
  const next = d.app.waitForEvent('window')
  await panel.locator('[data-page=acknowledgements]').click()
  const secondary = await next
  await expect(secondary.frameLocator('iframe[title="Acknowledgements"]').locator('h1')).toHaveText(
    'Acknowledgements',
  )
  expect((await d.snapshot()).onboarded).toBe(false)
  expect((await secondary.evaluate(() => window.arc.request('bootstrap', undefined))).options.mode).toBe(
    'blank',
  )
})
