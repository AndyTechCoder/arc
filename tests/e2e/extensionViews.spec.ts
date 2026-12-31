import type { ExtensionView } from '../../src/shared/bridge'
import { test, expect, type Desktop } from './browser'
import { notebook, installNotebook } from './notebook'
import { focusNativeWindow, pick } from './nativeMenu'

function inspectTargets(d: Desktop, profileId: string) {
  const list = () =>
    d.page.evaluate((profileId) => window.arc.request('extensionViews', { profileId }), profileId)
  const blocked = (view: ExtensionView) =>
    d.page.evaluate(
      async ({ profileId, view }) => {
        try {
          await window.arc.request('extensionViews', {
            profileId,
            inspect: { id: view.id, key: view.key },
          })
          return false
        } catch {
          return true
        }
      },
      { profileId, view },
    )
  return { list, blocked }
}

test('Inspect views follows live extension documents, revokes replaced keys and never selects a different Profile', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110000)
  const options = await notebook(d, true)
  const id = await options.evaluate(() => chrome.runtime.id)
  const [first, other] = (await d.snapshot()).profiles
  const owner = inspectTargets(d, first.id)
  const second = inspectTargets(d, other.id)
  expect(await owner.list()).toEqual([])
  await options.evaluate(() =>
    chrome.tabs.create({ url: 'start.html?view=board#personal', active: true }),
  )
  await d.ready('Notebook welcome')
  await focusNativeWindow(d, d.page)
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions:visible')
  const dev = web.getByRole('switch', { name: 'Developer mode' })
  await expect(web.getByRole('heading', { name: 'Notebook' })).toBeVisible()
  await expect(web.locator('.ex-inspect')).toHaveCount(0)
  await dev.click()
  await expect(web.locator('.ex-inspect-row')).toContainText('Inspect views')
  await expect(web.getByRole('button', { name: '1 more…' })).toBeVisible()
  const all = await owner.list()
  expect(all.map((v) => [v.id, v.kind, v.path])).toEqual([
    [id, 'options', 'options.html'],
    [id, 'tab', 'start.html'],
  ])
  expect(JSON.stringify(all)).not.toMatch(/board|personal|\.html\?/)
  expect(await second.list()).toEqual([])
  expect(await second.blocked(all[0])).toBe(true)
  expect(await owner.blocked({ ...all[1], id: 'o'.repeat(32) })).toBe(true)
  await web.screenshot({ path: info.outputPath('extension-views.png'), animations: 'disabled' })
  await web.getByRole('button', { name: '1 more…' }).click()
  const views = web.locator('[data-section="Inspect views"]')
  await expect(views.getByRole('button')).toHaveCount(2)
  await expect(views).not.toContainText('personal')
  await web.screenshot({ path: info.outputPath('extension-inspection.png'), animations: 'disabled' })
  const tools = () =>
    d.app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((w) => !w.isDestroyed() && w.isDevToolsOpened())
        .map((w) => new URL(w.getURL()).pathname),
    )
  const close = () =>
    d.app.evaluate(({ webContents }) => {
      for (const w of webContents.getAllWebContents())
        if (!w.isDestroyed() && w.isDevToolsOpened()) w.closeDevTools()
    })
  expect(await tools()).toEqual([])
  await views.getByRole('button', { name: /Inspect start.html/ }).click()
  await expect.poll(tools).toEqual(['/start.html'])
  await close()
  await expect.poll(tools).toEqual([])
  await options.reload()
  await expect(options.getByText('Notebook settings')).toBeVisible()
  await expect
    .poll(async () => (await owner.list()).some((v) => v.kind === 'options' && v.key !== all[0].key))
    .toBe(true)
  expect(await owner.blocked(all[0])).toBe(true)
  expect(await tools()).toEqual([])
  await focusNativeWindow(d, d.page)
  await views.getByRole('button', { name: /Inspect options.html/ }).click()
  await expect.poll(tools).toEqual(['/options.html'])
  await close()
  await expect.poll(tools).toEqual([])
  const current = (await owner.list()).find((v) => v.kind === 'options')!
  await options.close()
  await expect(views.getByRole('button')).toHaveCount(1)
  expect(await owner.blocked(current)).toBe(true)
  await focusNativeWindow(d, d.page)
  await web.getByLabel('Back to extensions').click()
  await expect(web.getByRole('button', { name: /Inspect start.html/ })).toBeVisible()
  await expect(web.getByRole('button', { name: /more…/ })).toHaveCount(0)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect.poll(() => owner.list()).toEqual([])
  expect(await owner.blocked(all[1])).toBe(true)
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(web.getByRole('button', { name: /Inspect start.html/ })).toBeVisible()
  expect((await owner.list())[0].key).toBe(all[1].key)
  await dev.click()
  await expect(web.locator('.ex-inspect')).toHaveCount(0)
  expect(await owner.list()).toEqual([])
  expect(await owner.blocked(all[1])).toBe(true)
  expect(await tools()).toEqual([])
})

test('Developer cards, details and shortcuts align at the Extensions drawer breakpoint and on wide displays', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110000)
  await d.skip()
  const page = d.page
  await d.open('arc://extensions')
  const options = await installNotebook(d, { popup: true })
  await focusNativeWindow(d, page)
  const web = page.locator('.web-extensions:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await page.context().newCDPSession(page)
  const deviceScaleFactor = await page.evaluate(() => window.devicePixelRatio)
  const resize = async (width: number) => {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: width + gap[0],
      height: 840 + gap[1],
      deviceScaleFactor,
      mobile: false,
    })
    await expect(web).toHaveAttribute('data-compact', String(width <= 1000))
    await expect.poll(() => web.evaluate((e) => e.clientWidth)).toBe(width)
  }
  const box = (selector: string) =>
    web.evaluate((root, selector) => {
      const b = root.querySelector(selector)?.getBoundingClientRect()
      if (!b) return []
      return [
        b.x - root.getBoundingClientRect().x,
        b.y - root.getBoundingClientRect().y,
        b.width,
        b.height,
      ].map((n) => Math.round(n * 4) / 4)
    }, selector)
  try {
    await resize(1266)
    await web.getByRole('switch', { name: 'Developer mode' }).click()
    await expect(web.locator('.ex-inspect-row')).toBeVisible()
    await expect.poll(() => box('.extension-row')).toEqual([340, 203, 400, 208])
    expect((await box('.ex-id')).slice(0, 2)).toEqual([432, 307])
    expect((await box('.ex-inspect-row')).slice(0, 2)).toEqual([432, 327])
    await web.screenshot({ path: info.outputPath('extension-views-wide.png'), animations: 'disabled' })
    for (const [width, left] of [
      [1000, 94],
      [1001, 428.5],
      [1188, 316],
      [1266, 340],
      [1650, 341],
      [2048, 442],
      [2560, 668],
    ]) {
      await resize(width)
      expect((await box('.extension-row'))[0]).toBe(left)
    }
    await resize(1266)
    await web.getByRole('button', { name: 'Details', exact: true }).click()
    await expect(web.locator('.ex-details')).toBeVisible()
    await web.screenshot({ path: info.outputPath('extension-details-wide.png'), animations: 'disabled' })
    expect((await box('.ex-detail-title .ex-icon')).slice(0, 2)).toEqual([398.5, 130])
    for (const label of ['Inspect views', 'Permissions']) {
      const row = '[data-section="' + label + '"]'
      const [x, y] = await box(row + ' h3')
      const [left, top] = await box(row + ' li')
      expect([left - x, top - y]).toEqual([20, 20])
    }
    for (const route of ['.ex-details', '.ex-commands']) {
      if (route === '.ex-commands') {
        await resize(1266)
        await web.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).first().click()
        await expect(web.locator('.ex-command')).toBeVisible()
        await web.screenshot({
          path: info.outputPath('extension-shortcuts-wide.png'),
          animations: 'disabled',
        })
      }
      for (const [width, left] of [
        [786, 53],
        [1000, 160],
        [1001, 272.25],
        [1024, 278],
        [1188, 319],
        [1266, 338.5],
        [1440, 382],
        [1600, 460],
        [2048, 684],
      ]) {
        await resize(width)
        const [x, , size] = await box(route)
        expect([width, x, size]).toEqual([width, left, 680])
      }
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
    await options.close()
  }
})

test('a toolbar popup can inspect itself without targeting an options window with the same package path', async ({
  desktop: d,
}) => {
  test.setTimeout(110000)
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const options = await installNotebook(d, { popup: true, openPage: true })
  const id = await options.evaluate(() => chrome.runtime.id)
  const settings = await d.app.browserWindow(options)
  try {
    await settings.evaluate((w) => w.hide())
    await focusNativeWindow(d, d.page)
    await d.open('arc://extensions')
    const web = d.page.locator('.web-extensions:visible')
    await web.getByRole('switch', { name: 'Developer mode' }).click()
    await expect(web.getByRole('button', { name: /Inspect options.html/ })).toBeVisible()
    await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
    await d.ready('Hotel de Russie')
    const tabId = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id!)
    const opening = d.app.waitForEvent('window')
    await d.page.evaluate(({ profileId, id, tabId }) => window.arc.runExtension(profileId, id, tabId), {
      profileId,
      id,
      tabId,
    })
    const popup = await opening
    await expect(popup.getByText('Notebook settings')).toBeVisible()
    expect(popup.url()).toEqual(options.url())
    const live = inspectTargets(d, profileId)
    const all = await live.list()
    expect(all.map((v) => [v.path, v.kind])).toEqual([
      ['options.html', 'options'],
      ['options.html', 'popup'],
    ])
    const action = await d.app.browserWindow(popup)
    try {
      await popup.evaluate(() => {
        const input = document.createElement('textarea')
        input.value = 'Shared journal'
        input.style.cssText = 'width:310px;height:80px'
        document.body.append(input)
        input.focus()
      })
      const field = popup.getByRole('textbox')
      await expect(field).toBeVisible()
      await pick(d, field, ['Select All'])
      await expect
        .poll(() =>
          field.evaluate((input) => {
            const t = input as HTMLTextAreaElement
            return t.value.slice(t.selectionStart, t.selectionEnd)
          }),
        )
        .toBe('Shared journal')
      await pick(d, popup.getByText('Notebook settings'), ['Inspect'])
      await expect
        .poll(() => action.evaluate((w) => !w.isDestroyed() && w.webContents.isDevToolsOpened()))
        .toBe(true)
      expect(await settings.evaluate((w) => w.webContents.isDevToolsOpened())).toBe(false)
      await action.evaluate((w) => w.close())
      await expect.poll(async () => (await live.list()).map((v) => v.kind)).toEqual(['options'])
      expect(await live.blocked(all[1])).toBe(true)
      expect(await settings.evaluate((w) => w.webContents.isDevToolsOpened())).toBe(false)
    } finally {
      await action.dispose()
    }
  } finally {
    await settings.dispose()
  }
})
