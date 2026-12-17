import { test, expect, mod, primary, type Desktop } from './browser'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

async function start(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.dev-toolbar')).toBeVisible()
}

test('Developer bar, site preferences, split controls and zoom follow the active page', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  const developer = p.locator('.dev-toolbar')
  expect(await developer.boundingBox()).toMatchObject({ height: 40 })
  const field = developer.getByRole('combobox')
  await field.click()
  await field.fill(d.url + 'next')
  await expect(field).toBeFocused()
  await p.keyboard.press('Enter')
  await d.ready('Italian Gardens')
  await developer.getByLabel('Site Settings').click()
  const card = p.locator('.site-card')
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('site-controls.png'))
  const anchor = await p.locator('.sidebar .site-trigger').boundingBox()
  const box = (await card.boundingBox())!
  expect(box.width).toBe(262)
  expect(box.x + box.width / 2).toBeCloseTo(anchor!.x + anchor!.width / 2, 1)
  expect(box.y).toBeCloseTo(anchor!.y + anchor!.height + 10, 1)
  await expect(card.locator('.popover-tip')).toBeVisible()
  expect(await card.locator('.site-tools button').first().boundingBox()).toMatchObject({
    width: 48,
    height: 32,
  })
  const dev = card.getByRole('switch', { name: 'Developer Mode' })
  await expect(dev).toHaveAttribute('aria-checked', 'true')
  await dev.click()
  await expect(developer).toHaveCount(0)
  await card.getByRole('switch', { name: 'Automatic Picture-In-Picture' }).click()
  await card.getByRole('button', { name: 'Not Secure' }).click()
  await card.getByLabel('Notifications').selectOption('deny')
  await card.getByLabel('Zoom In').click()
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeGreaterThan(1)
  await p.keyboard.press('Escape')
  const prefs = (await d.snapshot()).profiles[0].sites[new URL(d.url).origin]
  expect(prefs).toMatchObject({
    developer: false,
    pictureInPicture: false,
    permissions: { notifications: 'deny' },
  })
  await d.guestKey('D', [primary, 'shift'])
  const toolbar = p.locator('.normal-toolbar').first()
  await expect(toolbar).toBeVisible()
  expect((await toolbar.boundingBox())!.height).toBe(32)
  await toolbar.getByRole('button', { name: 'Split View Menu' }).click()
  await p.getByRole('button', { name: /Add Horizontal Split/ }).click()
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await p.locator('.page-frame.active').getByLabel('Split View Menu').click()
  await p.getByText('Convert to Vertical Split View').click()
  const boxes = await p
    .locator('.page-frame.visible')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))
  expect(boxes[1].y - boxes[0].y).toBeGreaterThan(300)
  await d.snap(info.outputPath('vertical-split.png'))
  await p.locator('.page-frame.active').getByLabel('Close Split View Pane').click()
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  await d.ready('Italian Gardens')
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.normal-toolbar')).toBeVisible()
})

test('a rectangular capture can be edited and saved at the native dimensions', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  await p.locator('.dev-toolbar').getByRole('button', { name: 'Capture', exact: true }).click()
  const field = p.locator('.capture-field')
  await expect(field).toBeVisible()
  const box = (await field.boundingBox())!
  const scale = await p
    .locator('.cap-dim')
    .evaluate((img: HTMLImageElement) => img.naturalWidth / img.clientWidth)
  await p.mouse.move(box.x + 35, box.y + 100)
  await d.snap(info.outputPath('capture-lens.png'))
  await p.mouse.down()
  await p.mouse.move(box.x + 315, box.y + 266, { steps: 12 })
  await p.mouse.up()
  await expect(p.getByRole('menu', { name: 'Capture actions' })).toBeVisible()
  await d.snap(info.outputPath('capture-menu.png'))
  const menu = p.locator('.capture-menu')
  const original = await p.getByAltText('Selected area').getAttribute('src')
  await menu.getByText('Edit').click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  await editor.getByLabel('Rectangle').click()
  const art = (await editor.locator('canvas').boundingBox())!
  await p.mouse.move(art.x + 18, art.y + 18)
  await p.mouse.down()
  await p.mouse.move(art.x + 124, art.y + 70, { steps: 6 })
  await p.mouse.up()
  await d.snap(info.outputPath('capture-edit.png'))
  await editor.getByLabel('Done').click()
  await expect(editor).toHaveCount(0)
  expect(await p.getByAltText('Selected area').getAttribute('src')).not.toBe(original)
  await menu.getByText('Save to Library').click()
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  const media = (await d.snapshot()).media[0]
  const file = join(d.profile, 'Captures', media.id + '.png')
  const bytes = await readFile(file)
  expect(bytes.readUInt32BE(16)).toBe(Math.round(280 * scale))
  expect(bytes.readUInt32BE(20)).toBe(Math.round(166 * scale))
  await menu.getByText('New Easel').click()
  await expect(p.locator('.easel-editor canvas')).toHaveCount(1)
  const doc = Object.values((await d.snapshot()).docs).find((d) => d.type === 'easel')
  expect(doc?.objects[0]).toMatchObject({ kind: 'image', href: expect.stringMatching(/^arc-media:/) })
  await d.restart()
  expect((await d.snapshot()).media[0]).toEqual(media)
})

test('full-page and portrait captures use real Chromium pixels', async ({ desktop: d }, info) => {
  await start(d)
  const p = d.page
  await d.guest('document.body.style.minHeight="1900px"')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByLabel('Capture the full page').click()
  const selected = p.getByAltText('Selected area')
  await expect(selected).toBeVisible()
  expect(await selected.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBeGreaterThanOrEqual(
    1900,
  )
  await p.getByRole('menuitem', { name: 'Copy' }).click()
  await expect(p.getByText('Screenshot Copied to Clipboard')).toBeVisible()
  await p.getByLabel('Capture Window').click()
  await expect(p.locator('.portrait-sample')).toBeVisible()
  await p.getByLabel('Watermark').click()
  await p.getByLabel('Use Space Theme').click()
  await d.snap(info.outputPath('portrait.png'))
  expect(
    await p
      .locator('.portrait')
      .evaluate((el) => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth),
  ).toBe(true)
  await p.getByRole('button', { name: 'Capture in Portrait Mode' }).click()
  await expect(p.locator('.portrait')).toHaveCount(0, { timeout: 15000 })
  const width = await d.app.evaluate(async ({ clipboard, nativeImage }) => {
    const [item] = await clipboard.read()
    const blob = await item.getType('image/png')
    return nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).getSize().width
  })
  expect(width).toBe(5088)
  expect((await d.snapshot()).settings.portrait).toMatchObject({ watermark: false, mode: 'theme' })
})
test('Incognito captures cannot be saved into the normal Library', async ({ desktop: d }) => {
  await d.skip()
  const privateWindow = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const page = await privateWindow
  const bar = page.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill(d.url)
  await bar.press('Enter')
  await expect(page.locator('.dev-toolbar')).toBeVisible()
  await expect
    .poll(() => page.locator('webview').evaluate((el) => (el as Electron.WebviewTag).getTitle()))
    .toBe('Hotel de Russie')
  await page.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const box = (await page.locator('.capture-field').boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 45)
  await page.mouse.down()
  await page.mouse.move(box.x + 290, box.y + 185)
  await page.mouse.up()
  const menu = page.getByRole('menu', { name: 'Capture actions' })
  await expect(menu).toBeVisible()
  await expect(menu.getByText('Save to Library')).toHaveCount(0)
  await expect(menu.getByText('New Easel')).toHaveCount(0)
  await page.evaluate(() => window.arc.request('window', 'close')).catch(() => {})
  await expect.poll(() => page.isClosed()).toBe(true)
  expect((await d.snapshot()).media).toEqual([])
  const db = await d.snapshot()
  expect(
    await d.page.evaluate((id) => window.arc.request('history', { profileId: id }), db.profiles[0].id),
  ).toEqual([])
})

test('Capture focuses Send To, fits its current destinations and keyboard-selects an open Easel', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  for (const title of ['Travel list', 'Travel plans']) {
    await p.evaluate(() => window.arc.request('command', { id: 'newEasel' }))
    const heading = p.locator('.page-frame.active .easel-title')
    await heading.fill(title)
    await heading.press('Enter')
  }
  await d.open()
  await d.ready('Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const area = p.locator('.capture-field')
  await expect(area).toBeVisible()
  const r = (await area.boundingBox())!
  await p.mouse.move(r.x + 44, r.y + 62)
  await p.mouse.down()
  await p.mouse.move(r.x + 334, r.y + 203, { steps: 6 })
  await p.mouse.up()
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  const field = menu.getByRole('searchbox', { name: 'Send To' })
  await expect(field).toBeFocused()
  await d.snap(info.outputPath('capture-destinations.png'))
  const box = (await menu.boundingBox())!,
    input = (await field.boundingBox())!
  expect(box.width).toBe(273)
  expect(box.height).toBe(process.platform === 'darwin' ? 433 : 393)
  expect(input.x - box.x).toBe(10)
  expect(input.y - box.y).toBe(12)
  expect(input.height).toBe(30)
  const rows = menu.getByRole('menuitem')
  const first = (await rows.first().boundingBox())!,
    second = (await rows.nth(1).boundingBox())!
  expect(first.y - input.y - input.height).toBe(7.5)
  expect(second.y - first.y).toBe(40)
  const library = menu.getByText('Save to Library')
  await library.click()
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  const media = (await d.snapshot()).media[0]
  await library.click()
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(0)
  await library.click()
  await expect.poll(async () => (await d.snapshot()).media).toEqual([media])
  await field.fill('travel')
  await expect(rows).toHaveText(['Travel plans', 'Travel list'])
  await field.press('ArrowUp')
  await expect(menu.locator('.cap-option.chosen')).toHaveText('Travel list')
  await field.press('Enter')
  await expect(menu).toHaveCount(0)
  const doc = Object.values((await d.snapshot()).docs).find((o) => o.title === 'Travel list')
  expect(doc?.type === 'easel' && doc.objects).toHaveLength(1)
  await p.locator('.side-row.tab').filter({ hasText: 'Travel list' }).click()
  const canvas = p.locator('.page-frame.active .easel-editor canvas')
  await expect(canvas).toBeVisible()
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const dpr = devicePixelRatio
        return el.getContext('2d')!.getImageData(el.width / 2, dpr * 144, 1, 1).data[3]
      }),
    )
    .toBe(255)
})
