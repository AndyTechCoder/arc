import { focusNativeWindow } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function enabled(d: Desktop) {
  await d.skip()
  await d.open('arc://settings/downloads')
  await d.page.getByRole('button', { name: 'More Downloads settings' }).click()
  const toggle = d.page.getByRole('switch', { name: 'Save Captures to Library' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const files = async () =>
    readdir(join(d.profile, 'Captures')).catch((error) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
  const menu = p.getByRole('menu', { name: 'Capture actions' })
  const mark = menu.getByRole('menuitem', { name: 'Save to Library' })
  const frame = p.locator('.capture-field')
  const begin = async () => {
    await p.locator('.dev-toolbar').getByRole('button', { name: 'Capture', exact: true }).click()
    await expect(frame).toBeVisible()
  }
  const select = async (x = 32) => {
    const b = (await frame.boundingBox())!
    await p.mouse.move(b.x + x, b.y + 47)
    await p.mouse.down()
    await p.mouse.move(b.x + x + 300, b.y + 196, { steps: 4 })
    await p.mouse.up()
    await expect(mark).toHaveAttribute('aria-pressed', 'true')
    return b
  }
  return { files, menu, mark, begin, select }
}

test('saving finished Captures skips the discarded shot and keeps only the edited bitmap with the page', async ({
  desktop: d,
}, info) => {
  const { menu, mark, begin, select, files } = await enabled(d)
  const p = d.page
  await begin()
  await select()
  await menu.getByText('Retake', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  const box = await select(90)
  const bitmap = p.getByAltText('Selected area')
  const original = await bitmap.getAttribute('src')
  await d.snap(info.outputPath('keep-capture.png'))
  expect(await files()).toEqual([])
  await menu.getByText('Edit', { exact: true }).click()
  const editor = p.getByRole('dialog', { name: 'Edit Capture' })
  const canvas = editor.locator('canvas')
  await expect(canvas).toBeFocused()
  await p.keyboard.press('r')
  await editor.locator('.capture-edit-card').evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
  })
  const art = (await canvas.boundingBox())!
  await p.mouse.move(art.x + 20, art.y + 24)
  await p.mouse.down()
  await p.mouse.move(art.x + 80, art.y + 67, { steps: 4 })
  await p.mouse.up()
  await editor.click({ position: { x: 14, y: 16 } })
  await expect(editor).toHaveCount(0)
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  const edited = (await bitmap.getAttribute('src'))!
  expect(edited).not.toBe(original)
  expect(await files()).toEqual([])
  expect((await d.snapshot()).media).toEqual([])
  await p.mouse.click(box.x + 12, box.y + 13)
  await expect(menu).toHaveCount(0)
  const state = await d.snapshot()
  expect(state.media).toHaveLength(1)
  const [item] = state.media
  expect(item).toMatchObject({ name: 'Hotel de Russie', url: d.url, profileId: state.profiles[0].id })
  expect(item.layout).toBeDefined()
  expect(await files()).toEqual([item.id + '.png'])
  const bytes = await readFile(join(d.profile, 'Captures', item.id + '.png'))
  expect(
    await d.app.evaluate(
      ({ nativeImage }, { bytes, edited }) =>
        nativeImage
          .createFromBuffer(Buffer.from(bytes, 'base64'))
          .toBitmap()
          .equals(nativeImage.createFromDataURL(edited).toBitmap()),
      { bytes: bytes.toString('base64'), edited },
    ),
  ).toBe(true)
  await d.restart()
  expect((await d.snapshot()).media).toEqual([item])
  expect((await d.snapshot()).settings.saveCaptureToLibrary).toBe(true)
})

test('the Capture checkmark omits one image and does not change the default for the next one', async ({
  desktop: d,
}) => {
  const { menu, mark, begin, select, files } = await enabled(d)
  await begin()
  await select()
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  const finish = async () => {
    await d.page.keyboard.press('Escape')
    await expect(menu).toBeVisible()
    await d.page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }
  await finish()
  expect((await d.snapshot()).media).toEqual([])
  expect(await files()).toEqual([])
  await begin()
  await select()
  await d.page.keyboard.press(mod + '+c')
  await expect(d.page.getByText('Copied Image', { exact: true })).toBeVisible()
  await finish()
  expect((await d.snapshot()).media).toHaveLength(1)
  expect(await files()).toHaveLength(1)
  await begin()
  await select()
  await menu.getByText('New Easel', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.media).toHaveLength(2)
  expect(await files()).toHaveLength(2)
  const easel = Object.values(data.docs).find((doc) => doc.type === 'easel')
  expect(easel?.type === 'easel' && easel.objects[0].href).toBe('arc-media://' + data.media[0].id)
})

test('Save… and the keyboard shortcut suggest only a Capture filename and leave the folder to the system', async ({
  desktop: d,
}) => {
  const { menu, mark, begin, select } = await enabled(d)
  const p = d.page
  const files = [join(d.profile, 'Selection one.png'), join(d.profile, 'Selection two.png')]
  await d.app.evaluate(({ dialog }, files) => {
    // NSSavePanel chooses its own directory only when given a bare file name.
    dialog.showSaveDialog = async (_win, options?: Electron.SaveDialogOptions) =>
      options?.defaultPath === 'Hotel de Russie.png' && files.length
        ? { canceled: false, filePath: files.shift()! }
        : { canceled: true, filePath: '' }
  }, files)
  await begin()
  await select()
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  const original = await p.getByAltText('Selected area').getAttribute('src')
  const bitmap = Buffer.from(original!.split(',')[1], 'base64')
  const matches = (file: string) =>
    readFile(file).then(
      (bytes) => bytes.equals(bitmap),
      () => false,
    )
  const save = menu.getByRole('menuitem', { name: 'Save…', exact: true })
  await save.click()
  await expect.poll(() => matches(files[0])).toBe(true)
  await expect(save).toBeEnabled()
  await p.keyboard.press(mod + '+s')
  await expect.poll(() => matches(files[1])).toBe(true)
  await expect(save).toBeEnabled()
  expect((await d.snapshot()).media).toEqual([])
})

test('a failed automatic save leaves the selected image ready to copy or save elsewhere', async ({
  desktop: d,
}) => {
  const { menu, mark, select, begin } = await enabled(d)
  const folder = join(d.profile, 'Captures')
  // An ordinary file where the browser expects its directory. Do not
  // replace it, discard the selection or add a broken Library reference.
  await writeFile(folder, 'A file I want to keep', { flag: 'wx' })
  await begin()
  const b = await select()
  const p = d.page
  const image = p.getByAltText('Selected area')
  const original = await image.getAttribute('src')
  const close = () => p.mouse.click(b.x + 9, b.y + 11)
  await close()
  await expect(
    p.getByText('Couldn’t save to Library. Copy the image or use Save…', { exact: true }),
  ).toBeVisible()
  await expect(mark).toBeEnabled()
  await expect(image).toHaveAttribute('src', original!)
  await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click()
  await expect(p.getByText('Copied Image', { exact: true })).toBeVisible()
  await mark.click()
  await close()
  await expect(menu).toHaveCount(0)
  expect((await d.snapshot()).media).toEqual([])
  expect(await readFile(folder, 'utf8')).toBe('A file I want to keep')
})

test('changing the preference elsewhere cannot quietly add the current Capture to Library', async ({
  desktop: d,
}) => {
  const { menu, mark, begin, select, files } = await enabled(d)
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'browser', command: 'newTab' }))
  const other = await opening
  const bar = other.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill('arc://settings/downloads')
  await bar.press('Enter')
  await other.getByRole('button', { name: 'More Downloads settings' }).click()
  const toggle = other.getByRole('switch', { name: 'Save Captures to Library' })
  await expect(toggle).toBeChecked()
  await focusNativeWindow(d, d.page)
  const setting = async (value: boolean) => {
    await focusNativeWindow(d, other)
    await toggle.click()
    await expect(toggle).toBeChecked({ checked: value })
    await expect.poll(async () => (await d.snapshot()).settings.saveCaptureToLibrary).toBe(value)
    await focusNativeWindow(d, d.page)
  }
  await begin()
  const b = await select()
  const close = async () => {
    await d.page.mouse.click(b.x + 13, b.y + 13)
    await expect(menu).toHaveCount(0)
    expect(await files()).toEqual([])
    expect((await d.snapshot()).media).toEqual([])
  }
  await setting(false)
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await setting(true)
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await close()
  await setting(false)
  await begin()
  await d.page.mouse.move(b.x + 45, b.y + 60)
  await d.page.mouse.down()
  await d.page.mouse.move(b.x + 206, b.y + 136, { steps: 5 })
  await d.page.mouse.up()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await setting(true)
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await close()
})

test('the browser rechecks the Profile and the live setting before committing a pending Capture', async ({
  desktop: d,
}) => {
  const { files } = await enabled(d)
  const pending = (autoProfile: string) =>
    d.page.evaluate(async (autoProfile) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 2
      return window.arc
        .request('capture', {
          name: 'Small image',
          image: canvas.toDataURL(),
          autoProfile,
          copy: false,
          store: true,
        })
        .then(
          () => true,
          () => false,
        )
    }, autoProfile)
  expect(await pending('different-profile')).toBe(false)
  const profile = (await d.snapshot()).profiles[0].id
  await d.open('arc://settings/downloads')
  await d.page.getByRole('button', { name: 'More Downloads settings' }).click()
  const toggle = d.page.getByRole('switch', { name: 'Save Captures to Library' })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect(await pending(profile)).toBe(false)
  expect(await files()).toEqual([])
})

test('a resized crop stays frozen until Retake and saves only the new selection', async ({
  desktop: d,
}, info) => {
  const { menu, begin, select, files } = await enabled(d)
  const p = d.page
  const image = p.getByAltText('Selected area')
  await begin()
  const original = await select()
  const png = await image.getAttribute('src')
  // The site can change under a frozen selection. A window resize must
  // neither take a fresh screenshot nor commit the pending Library copy.
  await d.guest(
    "document.body.replaceChildren();document.documentElement.style.background=document.body.style.background='#f0461e';true",
  )
  const main = await d.app.browserWindow(p)
  await main.evaluate((w) => w.setContentSize(770, 490))
  await main.dispose()
  const field = p.locator('.capture-field')
  await expect.poll(async () => (await field.boundingBox())?.width).toBeLessThan(original.width - 50)
  await expect(field).toHaveCSS('background-color', 'rgb(22, 28, 47)')
  await expect(menu).toBeInViewport({ ratio: 1 })
  await expect(image).toBeInViewport({ ratio: 1 })
  expect((await image.getAttribute('src')) === png).toBe(true)
  expect((await d.snapshot()).media).toEqual([])
  expect(await files()).toEqual([])
  await d.snap(info.outputPath('capture-frozen-resize.png'))
  await menu.getByText('Retake', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(field).toBeVisible()
  const fresh = await select()
  expect(fresh.width).toBeLessThan(original.width - 50)
  expect(await files()).toEqual([])
  const pixel = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data)
  })
  expect(pixel[0]).toBeGreaterThan(200)
  expect(pixel[1]).toBeLessThan(110)
  expect(pixel[2]).toBeLessThan(70)
  await p.mouse.click(fresh.x + 12, fresh.y + 13)
  await expect(menu).toHaveCount(0)
  const { media } = await d.snapshot()
  expect(media).toHaveLength(1)
  expect(await files()).toEqual([media[0].id + '.png'])
})
