import { openSiteCard, serveSites } from './siteOrigin'
import { pick } from './nativeMenu'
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
  await expect(p.locator('.developer .command input')).toBeFocused()
  // Return transfers focus to the live page. Dispatch the full keystroke
  // to the focused window before the guest can take the key-up from CDP.
  const win = await d.app.browserWindow(p)
  try {
    await win.evaluate((w) => {
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
    })
  } finally {
    await win.dispose()
  }
  await d.ready('Italian Gardens')
  await developer.getByLabel('Site Settings').click()
  const card = p.locator('.site-card')
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('site-controls.png'))
  const anchor = await p.locator('.sidebar .site-trigger').boundingBox()
  const box = (await card.boundingBox())!
  expect(box.width).toBe(236)
  expect(box.height).toBe(297)
  expect(box.x + box.width / 2).toBeCloseTo(anchor!.x + anchor!.width / 2, 1)
  expect(box.y).toBeCloseTo(anchor!.y + anchor!.height + 12, 1)
  await expect(card.locator('.site-material')).toHaveAttribute('data-tip-x', '118')
  expect(await card.locator('.site-tools button').first().boundingBox()).toMatchObject({
    width: 48,
    height: 32,
  })
  const dev = card.getByRole('switch', { name: 'Developer Mode' })
  await expect(dev).toHaveAttribute('aria-checked', 'true')
  await dev.click()
  await expect(developer).toHaveCount(0)
  await expect(card.getByRole('switch', { name: 'Automatic Picture-In-Picture' })).toHaveCount(0)
  const insecure = card.getByRole('button', { name: 'Insecure', exact: true })
  expect(await insecure.boundingBox()).toMatchObject({ width: 92, height: 32 })
  await expect(insecure).toHaveCSS('color', 'rgb(204, 64, 17)')
  await insecure.click()
  await expect(card.locator('.site-security')).toContainText('Local connection (HTTP)')
  await card.getByLabel('Notifications').selectOption('deny')
  await card.getByLabel('Zoom In').click()
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeGreaterThan(1)
  await p.keyboard.press('Escape')
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.developerHosts).toEqual({ '127.0.0.1': false })
  const prefs = profile.sites[new URL(d.url).origin]
  expect(prefs.developer).toBeUndefined()
  expect(prefs.pictureInPicture).toBeUndefined()
  expect(prefs).toMatchObject({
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
  await p.mouse.move(box.x + 375, box.y + 266, { steps: 12 })
  await p.mouse.up()
  await expect(p.getByRole('menu', { name: 'Capture actions' })).toBeVisible()
  await d.snap(info.outputPath('capture-menu.png'))
  const menu = p.locator('.capture-menu')
  const original = await p.getByAltText('Selected area').getAttribute('src')
  await menu.getByText('Edit').click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  const toolbar = editor.getByRole('toolbar', { name: 'Capture tools' })
  await expect(toolbar.getByRole('button')).toHaveCount(7)
  await expect(toolbar.getByLabel('Text')).toHaveAttribute('aria-pressed', 'true')
  await editor.locator('.capture-edit-card').evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
  })
  const art = (await editor.locator('canvas').boundingBox())!
  expect(art.width).toBeCloseTo(340 * scale, 0)
  expect(art.height).toBeCloseTo(166 * scale, 0)
  expect(await toolbar.boundingBox()).toMatchObject({
    width: 272,
    height: 44,
    x: art.x + 12,
    y: art.y + art.height - 56,
  })
  await toolbar.getByLabel('Rectangle').click()
  await p.mouse.move(art.x + 18, art.y + 18)
  await p.mouse.down()
  await p.mouse.move(art.x + 124, art.y + 70, { steps: 6 })
  await p.mouse.up()
  await expect(toolbar.getByLabel('Pointer')).toHaveAttribute('aria-pressed', 'true')
  const colors = editor.getByRole('group', { name: 'Drawing Color' })
  await expect(colors.getByLabel('Light Green')).toHaveAttribute('aria-pressed', 'true')
  await d.snap(info.outputPath('capture-edit.png'))
  await colors.getByLabel('Purple').click()
  await expect(colors.getByLabel('Purple')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press(mod + '+z')
  await p.mouse.click(art.x + 36, art.y + 44)
  await expect(colors.getByLabel('Light Green')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press(mod + '+Shift+z')
  await p.mouse.click(art.x + 36, art.y + 44)
  await expect(colors.getByLabel('Purple')).toHaveAttribute('aria-pressed', 'true')
  await colors.getByLabel('Light Green').click()
  await p.keyboard.press('t')
  await p.mouse.click(art.x + 165, art.y + 41)
  const note = editor.getByLabel('Annotation')
  await note.fill('Rome')
  await note.press('Enter')
  await p.mouse.dblclick(art.x + 181, art.y + 41)
  await expect(note).toHaveValue('Rome')
  await note.fill('Roma')
  await note.press('Enter')
  await p.keyboard.press('a')
  await p.mouse.move(art.x + 248, art.y + 92)
  await p.mouse.down()
  await p.mouse.move(art.x + 141, art.y + 47, { steps: 4 })
  await p.mouse.up()
  await expect(editor.locator('.easel-frame.arrow [data-handle]')).toHaveCount(2)
  await p.keyboard.press('Escape')
  await expect(editor).toBeVisible()
  await editor.click({ position: { x: 24, y: 24 } })
  await expect(editor).toHaveCount(0)
  expect(await p.getByAltText('Selected area').getAttribute('src')).not.toBe(original)
  await menu.getByText('Save to Library').click()
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  const media = (await d.snapshot()).media[0]
  const file = join(d.profile, 'Captures', media.id + '.png')
  const bytes = await readFile(file)
  expect(bytes.readUInt32BE(16)).toBe(Math.round(340 * scale))
  expect(bytes.readUInt32BE(20)).toBe(Math.round(166 * scale))
  const stroke = await p.evaluate(
    async (url) => {
      const img = new Image()
      img.src = url
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [...ctx.getImageData(18, 44, 1, 1).data]
    },
    'data:image/png;base64,' + bytes.toString('base64'),
  )
  expect(stroke).toEqual([52, 232, 149, 255])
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
  await expect(p.getByText('Copied Image', { exact: true })).toBeVisible()
  await expect(selected).toBeVisible()
  const fullMenu = p.getByRole('menu', { name: 'Capture actions' })
  await expect(fullMenu).toBeVisible()
  await expect(fullMenu.getByLabel('Send To')).toBeFocused()
  const viewport = (await p.locator('.capture-field').boundingBox())!
  await p.mouse.click(viewport.x + viewport.width - 12, viewport.y + viewport.height - 10)
  await expect(fullMenu).toHaveCount(0)
  await p.getByLabel('Capture Window').click()
  await expect(p.locator('.portrait-sample')).toBeVisible()
  await expect(p.locator('.toast')).toHaveCount(0)
  const portrait = p.locator('.portrait')
  await expect(portrait.locator('.popover-tip')).toBeVisible()
  await expect(portrait).toHaveCSS('width', '260px')
  await expect(portrait).toHaveCSS('height', '220px')
  await p.getByLabel('Watermark').click()
  if (process.platform === 'darwin') {
    await expect(p.getByLabel('Use Desktop Wallpaper')).toBeVisible()
    await p.getByLabel('Portrait Color').press('ArrowRight')
  } else await p.getByLabel('Use Space Theme').click()
  await d.snap(info.outputPath('portrait.png'))
  const content = (await portrait.boundingBox())!
  expect(await portrait.locator('.portrait-copy').boundingBox()).toMatchObject({
    x: content.x + 10,
    y: content.y + 10,
    width: 240,
    height: 32,
  })
  expect(await portrait.locator('.portrait-sample').boundingBox()).toMatchObject({
    x: content.x + 10,
    y: content.y + 50,
    width: 240,
    height: 128,
  })
  expect(
    await p
      .locator('.portrait')
      .evaluate((el) => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth),
  ).toBe(true)
  const file = join(d.profile, 'portrait-output.png')
  await d.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, file)
  await p.getByRole('button', { name: 'Capture in Portrait Mode' }).click()
  await expect(p.locator('.portrait')).toHaveCount(0, { timeout: 15000 })
  await p.locator('.toast').getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(async () => {
      const png = await readFile(file).catch(() => undefined)
      return png?.subarray(-8, -4).toString()
    })
    .toBe('IEND')
  const portraitResult = await d.app.evaluate(async ({ clipboard, nativeImage }, path) => {
    const [item] = await clipboard.read()
    const blob = await item.getType('image/png')
    const photo = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
    const fileImage = nativeImage.createFromPath(path)
    const a = photo.resize({ width: 64 }).toBitmap()
    const b = fileImage.resize({ width: 64 }).toBitmap()
    const error = a.reduce((sum, byte, i) => sum + Math.abs(byte - b[i]), 0)
    return { copied: photo.getSize(), saved: fileImage.getSize(), error: error / a.length }
  }, file)
  expect(portraitResult.copied.width).toBe(5088)
  expect(portraitResult.copied).toEqual(portraitResult.saved)
  expect(portraitResult.error).toBeLessThan(2)
  expect((await d.snapshot()).settings.portrait).toMatchObject({
    watermark: false,
    mode: process.platform === 'darwin' ? 'color' : 'theme',
  })
})
test('Incognito captures cannot be saved into the normal Library', async ({ desktop: d }) => {
  await d.skip()
  await d.open('arc://settings/downloads')
  await d.page.getByRole('button', { name: 'More Downloads settings' }).click()
  const toggle = d.page.getByRole('switch', { name: 'Save Captures to Library' })
  await toggle.click()
  await expect(toggle).toBeChecked()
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
  const source = (await page.getByAltText('Selected area').getAttribute('src'))!
  await menu.getByText('Edit').click()
  const editor = page.getByRole('dialog', { name: 'Edit Capture' })
  const pick = page.waitForEvent('filechooser')
  await editor.getByLabel('Image', { exact: true }).click()
  await (
    await pick
  ).setFiles({
    name: 'local.png',
    mimeType: 'image/png',
    buffer: Buffer.from(source.split(',')[1], 'base64'),
  })
  await expect(editor.locator('.easel-frame.image .corner')).toHaveCount(4)
  await page.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await expect(page.getByAltText('Selected area')).not.toHaveAttribute('src', source)
  await menu.getByText('Edit').click()
  await expect(editor.locator('canvas')).toBeFocused()
  await page.keyboard.press(mod + '+z')
  await expect(editor.locator('.easel-frame.image')).toHaveCount(0)
  await page.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await expect(page.getByAltText('Selected area')).toHaveAttribute('src', source)
  await expect(menu.getByLabel('Send To')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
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
  const library = menu.locator('.cap-option.library')
  if (process.platform === 'darwin') {
    for (const [i, symbol] of [
      'captureLibrary',
      'captureCopy',
      'captureSave',
      'captureMessage',
      'captureEdit',
      'captureRetake',
      'captureNew',
    ].entries()) {
      await expect(rows.nth(i).locator('[data-system-symbol="' + symbol + '"]')).toBeVisible()
    }
    await expect(rows.nth(7).locator('[data-system-symbol]')).toHaveCount(0)
  }
  await field.fill('Save to')
  await expect(library).toHaveText('Save to Library')
  await library.click()
  await expect(library).toHaveText('Saved to Library')
  await expect(library).toHaveAttribute('aria-pressed', 'true')
  if (process.platform === 'darwin') {
    const saved = library.locator('[data-system-symbol="captureSaved"]')
    await expect(saved).toHaveCSS('background-color', 'rgb(211, 211, 255)')
  } else {
    await expect(library.locator('circle')).toHaveCSS('fill', 'rgb(211, 211, 255)')
    await expect(library.locator('path')).toHaveCSS('stroke', 'rgb(35, 35, 69)')
  }
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  const media = (await d.snapshot()).media[0]
  await library.click()
  await expect(library).toHaveText('Save to Library')
  await expect(library).toHaveAttribute('aria-pressed', 'false')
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

test('Capture tracks page elements, the edited bitmap survives copying and Save uses that exact picture', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  await d.guest(`
    document.body.innerHTML = '<section style="position:absolute;top:100px;left:35px;width:242px;height:141px;background:#4f9b8f"></section>' +
    '<section style="position:absolute;top:50px;left:320px;width:301px;height:200px;background:#d4494c"></section>'
  `)
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const area = p.locator('.capture-field')
  const frame = (await area.boundingBox())!
  const lens = area.locator('.cap-lens')
  await p.mouse.move(frame.x + 97, frame.y + 173)
  await expect(lens).toHaveCSS('width', '246px')
  await p.mouse.move(frame.x + 480, frame.y + 160)
  await expect(lens).toHaveCSS('width', '305px')
  await expect(lens).toHaveCSS('height', '204px')
  expect(await lens.boundingBox()).toMatchObject({ x: frame.x + 318, y: frame.y + 48 })
  await d.snap(info.outputPath('capture-element.png'))
  await p.mouse.click(frame.x + 480, frame.y + 160)
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  await menu.getByText('Edit').click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  const canvas = editor.locator('canvas')
  await expect(canvas).toBeFocused()
  await p.keyboard.press(mod + '+s')
  await expect(editor).toBeVisible()
  await p.keyboard.press('r')
  await editor.locator('.capture-edit-card').evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
  })
  const art = (await canvas.boundingBox())!
  await p.mouse.move(art.x + 32, art.y + 19)
  await p.mouse.down()
  await p.mouse.move(art.x + 103, art.y + 67, { steps: 6 })
  await p.mouse.up()
  await editor.click({ position: { x: 14, y: 16 } })
  await expect(editor).toHaveCount(0)
  const edited = (await p.getByAltText('Selected area').getAttribute('src'))!
  await expect(menu.getByLabel('Send To')).toBeFocused()
  await p.keyboard.press(mod + '+c')
  await expect(p.getByText('Copied Image', { exact: true })).toBeVisible()
  await expect(menu).toBeVisible()
  const save = menu.getByRole('menuitem', { name: 'Save…', exact: true })
  await expect(save).toBeVisible()
  const file = join(d.profile, 'saved-copy.png')
  const matches = await d.app.evaluate(
    async ({ clipboard, nativeImage, dialog }, { out, url }) => {
      dialog.showSaveDialog = async () => {
        Object.assign(globalThis, { captureSaveRequested: true })
        return { canceled: false, filePath: out }
      }
      const [item] = await clipboard.read()
      const blob = await item.getType('image/png')
      const result = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
      await clipboard.writeText('New clipboard contents')
      return nativeImage.createFromDataURL(url).toBitmap().equals(result.toBitmap())
    },
    { out: file, url: edited },
  )
  await save.click()
  await expect
    .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'captureSaveRequested')), {
      message: 'The copied Capture opened its Save dialog',
    })
    .toBe(true)
  const bytes = Buffer.from(edited.split(',')[1], 'base64')
  await expect
    .poll(async () => (await readFile(file).catch(() => undefined))?.length, {
      message: 'Save wrote the complete PNG',
    })
    .toEqual(bytes.length)
  expect((await readFile(file)).equals(bytes)).toBe(true)
  expect(matches).toBe(true)
  await expect(menu).toBeVisible()
  await expect(menu.getByLabel('Send To')).toBeFocused()
  await expect(p.getByAltText('Selected area')).toHaveAttribute('src', edited)
})

test('a wide capture places the menu over the page, keeps its search field and offers repeated actions', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const frame = (await p.locator('.capture-field').boundingBox())!
  await p.mouse.move(frame.x + 30, frame.y + 67)
  await p.mouse.down()
  await p.mouse.move(frame.x + frame.width - 31, frame.y + 329, { steps: 7 })
  await p.mouse.up()
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  const copy = menu.getByRole('menuitem', { name: 'Copy', exact: true })
  await copy.hover()
  const rect = (await menu.boundingBox())!
  expect(rect.x).toBeCloseTo(frame.x + 10, 1)
  expect(rect.y).toBeCloseTo(frame.y + 63, 1)
  const photo = p.getByAltText('Selected area')
  const original = await photo.getAttribute('src')
  await copy.click()
  const notice = p.getByText('Copied Image', { exact: true })
  await expect(notice).toBeVisible()
  await expect(menu.getByLabel('Send To')).toBeFocused()
  await d.snap(info.outputPath('capture-copied.png'))
  const tip = (await notice.boundingBox())!
  expect(tip.height).toBe(42)
  expect(tip.y).toBe(19)
  expect(tip.x + tip.width).toBe(await p.evaluate(() => innerWidth - 19))
  await d.app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => {
      Object.assign(globalThis, { cancelledSave: true })
      return { canceled: true, filePath: '' }
    }
  })
  await menu.getByRole('menuitem', { name: 'Save…', exact: true }).click()
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'cancelledSave'))).toBe(true)
  await expect(photo).toHaveAttribute('src', original!)
  await menu.getByText('Save to Library', { exact: true }).click()
  await expect(menu.getByRole('menuitem', { name: 'Saved to Library' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  await copy.click()
  await expect(notice).toHaveCount(1)
  await menu.getByText('Retake').click()
  await expect(menu).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await expect(p.locator('.cap-instructions')).toBeVisible()
  await expect(p.locator('.cap-hint')).toHaveCount(0)
})

test('a saved Capture joins the Library hover list without folder access and reopens without replaying its badge', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  const library = () => d.page.getByRole('button', { name: 'Library', exact: true })
  const badge = () => d.page.locator('.download-bin[data-file]')
  const row = () => d.page.locator('.recent-download')
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const frame = (await p.locator('.capture-field').boundingBox())!
  await p.mouse.move(frame.x + 25, frame.y + 65)
  await p.mouse.down()
  await p.mouse.move(frame.x + 485, frame.y + 355, { steps: 5 })
  await p.mouse.up()
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  await menu.getByText('Save to Library', { exact: true }).click()
  await expect(menu.getByText('Saved to Library', { exact: true })).toBeVisible()
  // Escape moves focus out of Send To before it dismisses the selection.
  await p.keyboard.press('Escape')
  await expect(menu.getByLabel('Send To')).not.toBeFocused()
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(badge()).toBeVisible()
  const [capture] = (await d.snapshot()).media
  expect(capture.url).toBe(d.url)
  await expect(badge()).toHaveAttribute('data-file', capture.name)
  await library().hover()
  await expect(row().locator('strong')).toHaveText(capture.name)
  const image = row().locator('img')
  await expect(image).toHaveAttribute('src', 'arc-media://' + capture.id + '/thumbnail')
  await expect.poll(() => image.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  if (process.platform === 'darwin')
    expect(await image.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(320)
  await d.snap(info.outputPath('captured-file-tray.png'))
  await pick(d, row().locator('.file-label'), ['Copy URL'])
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(d.url)
  await d.restart()
  await library().hover()
  await expect(row().locator('strong')).toHaveText(capture.name)
  await expect(badge()).toHaveCount(0)
  await pick(d, library(), ['Arc Captures'])
  await expect(row()).toHaveCount(0)
  await pick(d, library(), ['Arc Captures'])
  await d.page.mouse.move(207, 200)
  await library().hover()
  await expect(row().locator('strong')).toHaveText(capture.name)
  await expect(badge()).toHaveCount(0)
})
test('Edit carries the bitmap from its lens to the center, returns it and can undo after reopening', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).click()
  const field = (await p.locator('.capture-field').boundingBox())!
  await p.mouse.move(field.x + 183, field.y + 48)
  await p.mouse.down()
  await p.mouse.move(field.x + 563, field.y + 135, { steps: 5 })
  await p.mouse.up()
  const selected = p.getByAltText('Selected area')
  const origin = (await selected.boundingBox())!
  const original = (await selected.getAttribute('src'))!
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  // Pause the native Web Animations at insertion, before the first paint.
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const card = document.querySelector('.capture-edit-card')
      if (!card || !card.getAnimations().length) return
      observer.disconnect()
      for (const animation of [...card.getAnimations(), ...card.parentElement!.getAnimations()]) {
        animation.pause()
        animation.currentTime = 0
      }
      card.setAttribute('data-flying', 'true')
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await menu.getByText('Edit', { exact: true }).click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  const card = editor.locator('.capture-edit-card')
  await expect(card).toHaveAttribute('data-flying', 'true')
  const first = (await card.boundingBox())!
  for (const key of ['x', 'y', 'width', 'height'] as const)
    expect(first[key]).toBeCloseTo(origin[key], 1)
  const samples = await card.evaluate((el) => {
    const shade = el.parentElement!
    const frames = [...el.getAnimations(), ...shade.getAnimations()]
    return [40, 100, 160].map((time) => {
      for (const animation of frames) animation.currentTime = time
      const { x, y } = el.getBoundingClientRect()
      const color = getComputedStyle(shade).backgroundColor
      return { x, y, alpha: Number(color.match(/, ([\d.]+)\)$/)?.[1]) }
    })
  })
  await d.snap(info.outputPath('capture-flying.png'))
  expect(
    await card.evaluate((el) =>
      [...el.getAnimations(), ...el.parentElement!.getAnimations()].map((a) => {
        a.finish()
        return a.effect!.getTiming().duration
      }),
    ),
  ).toEqual([220, 220])
  const rest = (await card.boundingBox())!
  const windowSize = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(rest.x + rest.width / 2).toBeCloseTo(windowSize.width / 2, 1)
  expect(rest.y + rest.height / 2).toBeCloseTo(windowSize.height / 2, 1)
  for (const [i, progress] of [0.245, 0.84375, 0.9375].entries()) {
    const { x, y, alpha } = samples[i]
    expect(x).toBeCloseTo(first.x + (rest.x - first.x) * progress, 1)
    expect(y).toBeCloseTo(first.y + (rest.y - first.y) * progress, 1)
    expect(alpha).toBeCloseTo(0.756 * progress, 2)
  }
  const tools = editor.getByRole('toolbar', { name: 'Capture tools' })
  const toolbar = (await tools.boundingBox())!
  expect(toolbar.x - rest.x).toBeCloseTo(12, 1)
  expect(rest.y + rest.height - toolbar.y - toolbar.height).toBeCloseTo(12, 1)
  await tools.getByLabel('Rectangle').click()
  await p.mouse.move(rest.x + rest.width - 66, rest.y + 13)
  await p.mouse.down()
  await p.mouse.move(rest.x + rest.width - 16, rest.y + 42, { steps: 4 })
  await p.mouse.up()
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await expect(selected).not.toHaveAttribute('src', original)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await menu.getByText('Edit', { exact: true }).click()
  await expect(card).toBeVisible()
  expect(await card.evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(await card.boundingBox()).toEqual(rest)
  await p.keyboard.press(mod + '+z')
  await p.keyboard.press(mod + '+Enter')
  await expect(editor).toHaveCount(0)
  await expect(selected).toHaveAttribute('src', original)
  await expect(menu.getByLabel('Send To')).toBeFocused()
})

test('HTTPS Site Controls remember Allowed and Blocked independently and keep the switch in place', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const address = await serveSites(d)
  const p = d.page
  const card = p.locator('.site-card:not(.site-departure)')
  const pip = card.getByRole('switch', { name: 'Automatic Picture-In-Picture' })
  const check = async (url: string, value: boolean) => {
    await d.open(url)
    await d.ready('Hotel de Russie')
    await openSiteCard(d)
    await expect(card.getByRole('button', { name: 'Secure', exact: true })).toBeVisible()
    await expect(pip).toHaveAttribute('aria-checked', String(value))
    await expect(pip.locator('small')).toHaveText(value ? 'Allowed' : 'Blocked')
  }
  await check(address, true)
  await expect.poll(() => card.boundingBox()).toMatchObject({ width: 236, height: 340 })
  const before = await pip.boundingBox()
  await pip.click()
  await expect(pip).not.toBeChecked()
  await expect(pip.locator('small')).toHaveText('Blocked')
  await d.snap(info.outputPath('site-pip-blocked.png'))
  expect(await pip.boundingBox()).toEqual(before)
  await p.keyboard.press('Escape')
  await check('https://studio.example/', true)
  await p.keyboard.press('Escape')
  await check(address + 'room', false)
  await pip.click()
  await expect(pip).toBeChecked()
  await expect(pip.locator('small')).toHaveText('Allowed')
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].sites[new URL(address).origin].pictureInPicture)
    .toBe(true)
})

test('Developer URL transfers the first edit and caret, keeps unsent text on blur and drops it on tab changes', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  const dev = p.locator('.page-frame.active.visible .dev-toolbar')
  const field = dev.locator('.dev-field input')
  const editor = p.locator('.developer .command input')
  const range = (target: typeof field) =>
    target.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])
  const bounds = (await dev.boundingBox())!
  const original = (await field.boundingBox())!
  expect(original.x - bounds.x).toBe(41)
  await expect(field).toHaveValue(d.url)
  await field.click({ position: { x: 52, y: 7 } })
  await expect(editor).toHaveCount(0)
  expect(await range(field)).toEqual([8, 8])
  expect(await field.boundingBox()).toEqual(original)
  await d.snap(info.outputPath('developer-caret.png'))
  await p.keyboard.type('8')
  await expect(editor).toBeFocused()
  const changed = d.url.slice(0, 8) + '8' + d.url.slice(8)
  await expect(editor).toHaveValue(changed)
  expect(await range(editor)).toEqual([9, 9])
  expect((await editor.boundingBox())!.x - bounds.x).toBe(49)
  await editor.press(mod + '+z')
  await expect(editor).toHaveValue(d.url)
  expect(await range(editor)).toEqual([8, 8])
  await editor.press(mod + '+Shift+z')
  await expect(editor).toHaveValue(changed)
  await editor.fill(d.url + 'garden?note=flight')
  const label = d.url + 'garden?note=flight'
  await expect(p.locator('.developer .result')).toHaveText([label, label])
  await expect(p.locator('.developer .result.selected .result-address')).toBeVisible()
  await editor.press('ArrowDown')
  await expect(p.locator('.developer .result.selected .result-search')).toBeVisible()
  await editor.press('ArrowUp')
  await expect(p.locator('.developer .result.selected .result-address')).toBeVisible()
  await d.snap(info.outputPath('developer-completions.png'))
  await p.mouse.click(bounds.x + 230, bounds.y + 411)
  await expect(editor).toHaveCount(0)
  await expect(field).toHaveValue(d.url + 'garden?note=flight')
  await expect(field).not.toBeFocused()
  expect(await d.guest('location.href')).toBe(d.url)
  expect(JSON.stringify(await d.snapshot())).not.toContain('note=flight')
  await d.snap(info.outputPath('developer-draft.png'))
  await field.click()
  await expect(editor).toHaveCount(0)
  await p.keyboard.press('End')
  await p.keyboard.type('s')
  await expect(editor).toHaveValue(d.url + 'garden?note=flights')
  await p.mouse.click(bounds.x + 230, bounds.y + 411)
  await expect(editor).toHaveCount(0)
  await expect(field).toHaveValue(d.url + 'garden?note=flights')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(field).toHaveValue(d.url + 'next')
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await expect(field).toHaveValue(d.url)
})

test('Developer URL returns to the loaded address on Escape and commits the retained draft on Return', async ({
  desktop: d,
}) => {
  await start(d)
  const p = d.page
  const dev = p.locator('.page-frame.active.visible .dev-toolbar')
  const field = dev.locator('.dev-field input')
  const editor = p.locator('.developer .command input')
  const bounds = (await dev.boundingBox())!
  await field.fill(d.url + 'discard')
  await expect(editor).toBeFocused()
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(field).toHaveValue(d.url)
  await field.fill(d.url + 'next')
  await expect(editor).toBeFocused()
  await p.mouse.click(bounds.x + 230, bounds.y + 411)
  await expect(editor).toHaveCount(0)
  await expect(field).toHaveValue(d.url + 'next')
  await field.press('Enter')
  await d.ready('Italian Gardens')
  await expect(field).toHaveValue(d.url + 'next')
  expect(await d.guest('location.href')).toBe(d.url + 'next')
})

test('Developer URL keeps composition in the original field until the IME commits', async ({
  desktop: d,
}) => {
  await start(d)
  const p = d.page
  const field = p.locator('.page-frame.active .dev-field input')
  const editor = p.locator('.developer .command input')
  const cdp = await p.context().newCDPSession(p)
  try {
    await field.click()
    await field.press('End')
    await cdp.send('Input.imeSetComposition', { text: 'さわ', selectionStart: 2, selectionEnd: 2 })
    await expect(field).toHaveValue(d.url + 'さわ')
    await expect(editor).toHaveCount(0)
    await cdp.send('Input.imeSetComposition', { text: '渡され', selectionStart: 3, selectionEnd: 3 })
    await expect(field).toHaveValue(d.url + '渡され')
    await expect(editor).toHaveCount(0)
    await cdp.send('Input.insertText', { text: '渡された' })
    await expect(editor).toBeFocused()
    await expect(editor).toHaveValue(d.url + '渡された')
    await editor.press(mod + '+z')
    await expect(editor).toHaveValue(d.url)
    await editor.press('Escape')
    await expect(field).toHaveValue(d.url)
  } finally {
    await cdp.detach()
  }
})

test('Little Arc captures its own viewport with Shift-Command-2 and Capture Image', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  const arrived = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Alt+n')
  const p = (d.page = await arrived)
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest(`(async () => {
    const stamp = document.createElement('img')
    stamp.id='stamp'
    stamp.style.cssText='position:fixed;left:34px;top:44px;width:144px;height:96px;z-index:2000'
    stamp.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="96"><rect width="100%" height="100%" fill="#197fb9"/></svg>')
    document.body.appendChild(stamp)
    await stamp.decode()
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })()`)
  await d.guestKey('2', process.platform === 'darwin' ? [primary, 'shift'] : [primary, 'alt', 'shift'])
  const field = p.locator('.capture-field')
  await expect(field).toBeVisible()
  const box = (await field.boundingBox())!
  const view = (await p.locator('.page-frame.active webview').boundingBox())!
  expect(Math.abs(view.y - box.y)).toBeLessThan(1)
  expect(Math.abs(view.x - box.x)).toBeLessThan(1)
  const scale = await p
    .locator('.cap-dim')
    .evaluate((img: HTMLImageElement) => img.naturalWidth / img.clientWidth)
  await p.mouse.move(box.x + 50, box.y + 55)
  await p.mouse.down()
  await p.mouse.move(box.x + 128, box.y + 105, { steps: 7 })
  await p.mouse.up()
  const menu = p.locator('.capture-menu')
  const crop = p.getByAltText('Selected area')
  const selection = () =>
    crop.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img, 0, 0, 20, 20)
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        pixel: [...ctx.getImageData(10, 10, 1, 1).data],
      }
    })
  await expect(menu).toBeVisible()
  await d.snap(info.outputPath('little-capture.png'))
  expect(await selection()).toEqual({
    width: Math.round(78 * scale),
    height: Math.round(50 * scale),
    pixel: [25, 127, 185, 255],
  })
  await menu.getByText('Retake', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(field).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await pick(d, () => d.guestClick('#stamp', [], undefined, 'right'), ['Capture Image…'])
  await expect(menu).toBeVisible()
  expect(await selection()).toEqual({
    width: Math.round(144 * scale),
    height: Math.round(96 * scale),
    pixel: [25, 127, 185, 255],
  })
  await menu.getByText('Save to Library', { exact: true }).click()
  await expect(menu).toContainText('Saved to Library')
  d.page = main
  await expect.poll(async () => (await d.snapshot()).media.length).toBe(1)
  await expect(main.locator('.capture-field')).toHaveCount(0)
})
