import { test, expect, type Desktop } from './browser'

async function nativeInput(
  d: Desktop,
  type: 'wheel' | 'button',
  x: number,
  amount: number,
  time: number,
) {
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((win, input) => win.webContents.send('arc:notice:sidebarInput', input), {
    type,
    amount,
    x,
    y: 175,
    time,
  })
  await win.dispose()
  await d.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

test('line wheels switch once per burst, do not wrap, and leave page history to the document', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const name = p.locator('.space-name')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  if (process.platform === 'darwin') {
    expect(
      await p.evaluate(() => window.arc.request('sidebarArea', { x: 0, y: 0, width: 228, height: 640 })),
    ).toBe(true)
  }
  await nativeInput(d, 'wheel', 700, 4, 20)
  await expect(name).toHaveText('Personal')
  await nativeInput(d, 'wheel', 95, 1, 100)
  await nativeInput(d, 'wheel', 95, 1, 180)
  await expect(name).toHaveText('Personal')
  await nativeInput(d, 'wheel', 95, 1, 215)
  await expect(name).toHaveText('Work')
  await nativeInput(d, 'wheel', 95, -2, 464)
  await expect(name).toHaveText('Work')
  await nativeInput(d, 'wheel', 95, 4, 465)
  await expect(name).toHaveText('Work')
  await expect(p.locator('.new-space-edge,.draft-sidebar')).toHaveCount(0)
  await nativeInput(d, 'wheel', 95, -3, 720)
  await expect(name).toHaveText('Personal')
  await nativeInput(d, 'wheel', 95, -2, 970)
  const lib = p.locator('.library')
  await expect(lib).toBeVisible()
  await nativeInput(d, 'wheel', 95, -3, 1220)
  await expect(lib).toBeVisible()
  await nativeInput(d, 'wheel', 95, 2, 1470)
  await expect(lib).toHaveCount(0)
  await expect(name).toHaveText('Personal')
})

test('side buttons take effect on release and return to the first Space through Library', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const sidebar = p.locator('.sidebar')
  const name = p.locator('.space-name')
  const other = (type: 'mousedown' | 'mouseup', button: number) =>
    sidebar.evaluate(
      (el, { type, button }) =>
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button })),
      { type, button },
    )
  expect(await other('mousedown', 4)).toBe(false)
  await expect(name).toHaveText('Personal')
  expect(await other('mouseup', 4)).toBe(false)
  await expect(name).toHaveText('Work')
  await other('mouseup', 4)
  await expect(name).toHaveText('Work')
  expect(await other('mouseup', 3)).toBe(false)
  await expect(name).toHaveText('Personal')
  await nativeInput(d, 'button', 60, -1, 1000)
  await expect(p.locator('.library')).toBeVisible()
  await expect(sidebar).toHaveCount(0)
  await p.locator('.library-button').filter({ hasText: 'Boosts' }).click()
  await nativeInput(d, 'button', 60, 1, 1150)
  await expect(p.locator('.library')).toHaveCount(0)
  await other('mouseup', 3)
  await expect(p.locator('.library-media')).toBeVisible()
  await expect(sidebar).toHaveCount(0)
  await nativeInput(d, 'button', 750, 1, 1200)
  await expect(p.locator('.library-media')).toBeVisible()
  await nativeInput(d, 'button', 60, 1, 1300)
  await expect(p.locator('.library')).toHaveCount(0)
  await expect(name).toHaveText('Personal')
})

test('Shift-wheel uses signed lines, and the Spaces strip consumes them until its far edge', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const send = (n: number, shift: boolean) =>
    p
      .locator('.sidebar')
      .evaluate(
        (el, { n, shift }) =>
          el.dispatchEvent(
            new WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              shiftKey: shift,
              deltaY: n,
              deltaMode: 1,
            }),
          ),
        { n, shift },
      )
  expect(await send(3, false)).toBe(true)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  expect(await send(-2, true)).toBe(false)
  await expect(p.locator('.library')).toBeVisible()
  await p.locator('.library-button').filter({ hasText: 'Spaces' }).click()
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(634, 640))
  await win.dispose()
  const strip = p.locator('.manager')
  await expect.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(22)
  const time = await p.evaluate(() => performance.now() + 500)
  await nativeInput(d, 'wheel', 180, 2, time)
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBe(20)
  await nativeInput(d, 'wheel', 180, -1, time + 20)
  expect(await strip.evaluate((el) => el.scrollLeft)).toBe(10)
  await nativeInput(d, 'wheel', 180, 100, time + 30)
  expect(await strip.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBe(0)
  await nativeInput(d, 'wheel', 50, 3, time + 90)
  await expect(strip).toHaveCount(1)
  await nativeInput(d, 'wheel', 180, 2, time + 120)
  await expect(p.locator('.library')).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Personal')
})
