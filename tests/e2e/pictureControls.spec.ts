import { resolve } from 'node:path'
import type { PictureInput, VideoPanel } from '../../src/shared/picture'
import { test, expect, type Desktop } from './browser'

// The UI is a sandboxed, transparent document above Chromium's video.
// Give it an opaque color here to measure the controls on every platform.
async function controls(d: Desktop) {
  const [page] = await Promise.all([
    d.app.waitForEvent('window', { timeout: 7500 }),
    d.app.evaluate(
      async ({ BrowserWindow }, { preload, file }) => {
        const win = new BrowserWindow({
          width: 224,
          height: 126,
          frame: false,
          backgroundColor: '#805f51',
          webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
        })
        const log: unknown[] = []
        Reflect.set(win, 'eventsReceived', log)
        win.webContents.ipc.on('arc:picture-input', (_event, input) => log.push(input))
        await win.loadFile(file)
      },
      { preload: resolve('dist/picture.cjs'), file: resolve('dist/picture.html') },
    ),
  ])
  page.setDefaultTimeout(7000)
  const win = await d.app.browserWindow(page)
  const update = async (paused = false, duration = 100) =>
    win.evaluate((w, data) => w.webContents.send('arc:picture-state', data), {
      site: 'www.youtube.com',
      time: 25,
      duration,
      rate: 0,
      paused,
    } satisfies VideoPanel)
  const log = () => win.evaluate((w) => Reflect.get(w, 'eventsReceived') as PictureInput[])
  await update()
  await expect(page.locator('#site')).toHaveAttribute('title', 'www.youtube.com')
  return { page, win, log, update }
}
test('the floating player matches the four measured widths, keeps its 5 pt scrubber and sits clear of the title', async ({
  desktop: d,
}, info) => {
  const { page, win, update } = await controls(d)
  try {
    for (const [width, height, edge] of [
      [224, 126, 12],
      [277, 156, 12],
      [396, 223, 16],
      [801, 452, 16],
    ]) {
      await win.evaluate((w, { width, height }) => w.setContentSize(width, height), { width, height })
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
      await update(width === 396)
      await page.mouse.move(width * 0.64, height * 0.8)
      await expect(page.locator('main')).toHaveCSS('opacity', '1')
      const back = await page.getByRole('button', { name: 'Back to Tab' }).boundingBox()
      expect(back).toMatchObject({ x: edge, y: edge, height: 28 })
      const host = (await page.locator('#site').boundingBox())!
      const min = (await page.getByRole('button', { name: 'Minimize' }).boundingBox())!
      expect(host.x + host.width).toBeLessThanOrEqual(min.x)
      expect(host.x).toBeGreaterThanOrEqual(back!.x + back!.width)
      expect(await page.locator('#site').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.locator('#track').boundingBox()).toMatchObject({
        width: width - edge * 2,
        height: 5,
        x: edge,
        y: height - (edge === 12 ? 14 : 18),
      })
      await expect(page.locator('.skip:visible')).toHaveCount(width < 280 ? 0 : 2)
      await page.screenshot({ path: info.outputPath('pip-' + width + '.png'), animations: 'disabled' })
    }
    await update(false, 0)
    await expect(page.getByRole('slider')).toHaveCount(0)
    await expect(page.locator('.skip').first()).toBeDisabled()
  } finally {
    await win.evaluate((w) => w.destroy())
    await win.dispose()
  }
})
test('player keys, mouse drag, double click and precision scrub dispatch only the selected control', async ({
  desktop: d,
}) => {
  const { page, win, log } = await controls(d)
  try {
    await win.evaluate((w) => w.setContentSize(432, 243))
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(432)
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await page.mouse.dblclick(90, 164)
    await page.getByRole('button', { name: 'Minimize' }).click()
    await expect.poll(log).toEqual(['toggle', 'later', 'earlier', 'back', 'minimize'])
    const y = 243 - 15
    await page.mouse.move(116, y)
    await page.mouse.down()
    await page.mouse.move(116, y - 120)
    await page.mouse.move(196, y - 120)
    await expect(page.locator('output')).toContainText('1/4')
    await page.mouse.up()
    await expect.poll(async () => (await log()).slice(-2)).toEqual([{ seek: 30 }, 'play'])
    await page.mouse.click(216, y)
    await expect.poll(async () => (await log()).slice(-3)).toEqual(['pause', { seek: 50 }, 'play'])
    await page.mouse.move(60, 170)
    await page.mouse.down()
    await page.mouse.move(90, 155)
    await page.mouse.up()
    await expect
      .poll(async () => (await log()).at(-1))
      .toMatchObject({ gesture: 'move', delta: { x: 30, y: -15 }, final: true })
    await page.mouse.move(1, 1)
    await page.mouse.down()
    await page.mouse.move(10, 16)
    await page.mouse.up()
    await expect
      .poll(async () => (await log()).at(-1))
      .toMatchObject({ gesture: 'resize', edge: 'nw', delta: { x: 9, y: 15 }, final: true })
  } finally {
    await win.evaluate((w) => w.destroy())
    await win.dispose()
  }
})
