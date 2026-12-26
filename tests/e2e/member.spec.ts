import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { test, expect, mod, type Desktop } from './browser'

async function account(d: Desktop) {
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const page = await wait
  await page.locator('.member-print canvas').waitFor()
  await page.mouse.move(5, 120)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
  return page
}

test('the printed card stays flat while the face follows the pointer and respects Reduce Motion', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await account(d)
  const card = page.locator('.membership-card')
  const face = card.locator('.member-print')
  const position = (await card.boundingBox())!
  expect(position).toMatchObject({ width: 240, height: 360 })
  expect(await page.locator('.account-settings').evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(
    0,
  )
  await page.screenshot({ path: info.outputPath('account.png') })
  await page.mouse.move(position.x + 1, position.y + 1)
  await expect.poll(async () => (await face.boundingBox())!.width).toBeGreaterThan(250)
  expect(await card.boundingBox()).toEqual(position)
  expect(await card.evaluate((e) => parseFloat(e.style.getPropertyValue('--pitch')))).toBeCloseTo(-2, 1)
  expect(await card.evaluate((e) => parseFloat(e.style.getPropertyValue('--yaw')))).toBeCloseTo(2, 1)
  await expect(face.locator('.member-light')).toHaveCSS('opacity', '1')
  await page.mouse.move(position.x + 239, position.y + 359)
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)))
  await page.screenshot({ path: info.outputPath('member-tilt.png') })
  await page.mouse.move(position.x + 241, position.y + 358)
  await expect(face.locator('.member-light')).toHaveCSS('opacity', '0')
  expect((await face.boundingBox())!.width).toBeCloseTo(240, 1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await card.hover({ position: { x: 10, y: 10 } })
  await expect(face).toHaveCSS('transform', 'none')
  await expect(face.locator('.member-light')).toHaveCSS('opacity', '1')
  const wash = await face.locator('.member-light').evaluate((e) => getComputedStyle(e).backgroundImage)
  await card.hover({ position: { x: 210, y: 310 } })
  expect(await face.locator('.member-light').evaluate((e) => getComputedStyle(e).backgroundImage)).toBe(
    wash,
  )
})

test('editing a member persists, PNG and clipboard contain the print, and gifting only copies the project link', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await account(d)
  const edit = page.getByRole('button', { name: 'Edit Name…' })
  await edit.click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Display Name', { exact: true }).fill('Mara Ito')
  await sheet.getByLabel('Nickname').fill('The Rambler')
  await sheet.getByRole('button', { name: 'Lagoon' }).click()
  await page.screenshot({ path: info.outputPath('member-edit.png') })
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Mara' })).toBeVisible()
  const card = page.getByRole('img', { name: /Membership Card, Mara Ito, The Rambler/ })
  const label = await card.getAttribute('aria-label')
  await edit.click()
  await sheet.getByLabel('Nickname').fill('Discard this edit')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  const png = await page
    .locator('.membership-card > canvas')
    .evaluate((e) => (e as HTMLCanvasElement).toDataURL())
  const file = join(d.profile, 'membership.png')
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(page.locator('.toast')).toContainText('Membership Card Copied')
  const printed = await d.app.evaluate(
    async ({ clipboard, nativeImage, dialog }, { out, url }) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: out })
      const [item] = await clipboard.read()
      const blob = await item.getType('image/png')
      const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()))
      return {
        size: image.getSize(),
        same: nativeImage.createFromDataURL(url).toBitmap().equals(image.toBitmap()),
      }
    },
    { out: file, url: png },
  )
  expect(printed).toEqual({ size: { width: 720, height: 1080 }, same: true })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toast')).toContainText('Membership Card Saved')
  expect((await readFile(file)).equals(Buffer.from(png.split(',')[1], 'base64'))).toBe(true)
  expect((await d.snapshot()).media).toEqual([])
  await page.getByRole('button', { name: 'Gift Arc to a Friend' }).click()
  await expect(sheet.getByLabel('Project link')).toHaveValue('https://github.com/AndyTechCoder/arc')
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await page.screenshot({ path: info.outputPath('gift.png') })
  await sheet.getByRole('button', { name: 'Copy Link' }).click()
  await expect(sheet).toHaveCount(0)
  expect(await d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
    'https://github.com/AndyTechCoder/arc',
  )
  await page.close()
  await d.restart()
  const again = await account(d)
  await expect(again.getByRole('img', { name: /Membership Card/ })).toHaveAttribute('aria-label', label!)
  expect((await d.snapshot()).settings).toMatchObject({
    accountName: 'Mara Ito',
    memberNickname: 'The Rambler',
    memberArt: 1,
  })
})

test('Gift in Library and the Command Bar opens the same sheet without including a tab or account', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByLabel('Share Arc Rebuilt').click()
  const gift = p.getByRole('dialog', { name: 'Gift Arc to a Friend' })
  await expect(gift).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(gift).toHaveCount(0)
  await expect(p.locator('.library-rail')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.keyboard.press(mod + '+t')
  await p.keyboard.type('Gift Arc to a Friend')
  await p.getByText('Gift Arc to a Friend', { exact: true }).first().click()
  await expect(gift.getByLabel('Project link')).toHaveValue('https://github.com/AndyTechCoder/arc')
  await gift.getByRole('button', { name: 'Cancel' }).click()
  await expect(gift).toHaveCount(0)
})

test('a saved card PNG keeps its pixels after restart, drops file metadata and can return to the editable card', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await account(d)
  const sheet = page.getByRole('dialog')
  const edit = page.getByRole('button', { name: 'Edit Name…' })
  const saved = page.getByRole('img', { name: 'Membership Card saved from Arc' })
  const select = sheet.locator('input[type=file]')
  const raw = await page
    .locator('.membership-card > canvas')
    .evaluate((node) => (node as HTMLCanvasElement).toDataURL())
  const bytes = Buffer.from(raw.split(',')[1], 'base64')
  const mark = Buffer.from('local-file-extra')
  // Insert a valid tEXt chunk after IHDR so the decoder sees a real comment.
  const text = Buffer.concat([Buffer.from('tEXtComment\0'), mark])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(text.length - 4)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(text))
  const file = {
    name: 'my-card.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([bytes.subarray(0, 33), length, text, checksum, bytes.subarray(33)]),
  }
  await edit.click()
  await select.setInputFiles({ ...file, buffer: Buffer.from('<svg></svg>') })
  await expect(sheet.getByRole('alert')).toContainText('Choose a portrait PNG')
  await select.setInputFiles(file)
  const sample = sheet.getByRole('img', { name: 'Preview of saved Arc membership card' })
  await expect(sample).toBeVisible()
  await page.screenshot({ path: info.outputPath('member-png.png') })
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  expect(await page.evaluate(() => window.arc.request('cardPrint', { op: 'get' }))).toBe(null)
  await edit.click()
  await select.setInputFiles(file)
  await expect(sample).toBeVisible()
  await sheet.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(saved).toBeVisible()
  const loaded = await saved.getAttribute('src')
  expect(loaded).toMatch(/^data:image\/png;base64,/)
  expect(Buffer.from(loaded!.split(',')[1], 'base64').includes(mark)).toBe(false)
  expect(JSON.stringify(await d.snapshot())).not.toContain('my-card.png')
  expect(JSON.stringify(await d.snapshot())).not.toContain(loaded!.slice(0, 120))
  expect(
    await d.page.evaluate(() =>
      window.arc.request('cardPrint', { op: 'get' }).then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false)
  await d.restart()
  const ready = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const again = await ready
  const face = again.getByRole('img', { name: 'Membership Card saved from Arc' })
  await expect(face).toBeVisible()
  expect(await face.getAttribute('src')).toEqual(loaded)
  const filePath = join(d.profile, 'exported-card.png')
  await d.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, filePath)
  await again.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(again.locator('.toast')).toContainText('Membership Card Saved')
  const reexport = await readFile(filePath)
  expect(reexport.includes(mark)).toBe(false)
  expect(
    await d.app.evaluate(
      ({ nativeImage }, { raw, data }) =>
        nativeImage
          .createFromDataURL(raw)
          .toBitmap()
          .equals(nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()),
      { raw, data: reexport.toString('base64') },
    ),
  ).toBe(true)
  await again.getByRole('button', { name: 'Edit Name…' }).click()
  const modal = again.getByRole('dialog')
  await modal.getByRole('button', { name: 'Use Editable Card' }).click()
  await expect(modal.getByLabel('Nickname')).toBeVisible()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(face).toHaveCount(0)
  await expect(again.locator('.member-print canvas')).toBeVisible()
  expect(await again.evaluate(() => window.arc.request('cardPrint', { op: 'get' }))).toBe(null)
})
