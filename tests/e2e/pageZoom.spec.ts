import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, mod, primary } from './browser'
import { applicationAction } from './nativeMenu'

test('a zoom change shows only the percentage at the page corner and a click dismisses it without resetting the page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const ratio = await d.guest<number>('devicePixelRatio')
  const p = d.page
  const note = p.locator('.toast')
  await d.guestKey('=', [primary])
  await expect(note).toHaveText('110%')
  await note.evaluate((el) => el.setAttribute('data-test-original', 'true'))
  await d.guestKey('=', [primary])
  await expect(note).toHaveText('125%')
  await expect(note).toHaveAttribute('data-test-original', 'true')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 1.25, 3)
  await d.snap(info.outputPath('page-zoom.png'))
  const bounds = (await note.boundingBox())!
  expect(bounds.height).toBe(42)
  expect(bounds.x + bounds.width).toBeCloseTo(1005, 0)
  expect(bounds.y).toBeCloseTo(58, 0)
  await note.click({ position: { x: 8, y: 14 } })
  await expect(note).toHaveCount(0)
  expect(await d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 1.25, 3)
  await d.guestKey('0', [primary])
  await expect(note).toHaveText('100%')
  await applicationAction(d, 'zoomOut')
  await expect(note).toHaveText('90%')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 0.9, 3)
  await applicationAction(d, 'resetZoom')
  await expect(note).toHaveText('100%')
  await expect(note).toHaveCount(0)
})

test('Little Arc uses the same steps and notification in its own content corner', async ({
  desktop: d,
}) => {
  await d.skip()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Alt+n')
  const p = (d.page = await wait)
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill(d.url)
  await p.keyboard.press('Enter')
  await d.ready('Hotel de Russie')
  const ratio = await d.guest<number>('devicePixelRatio')
  await d.guestKey('-', [primary])
  const note = p.locator('.toast')
  await expect(note).toHaveText('90%')
  await expect(note).toHaveCSS('right', '8px')
  await expect(note).toHaveCSS('top', '8px')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 0.9, 3)
  await note.click()
  await expect(note).toHaveCount(0)
})

test('a host shares zoom across ports, survives restart and returns to the Profile default from Zoom levels', async ({
  desktop: d,
}, info) => {
  const other = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>Postcards</title><p>Postcards</p>')
  })
  await new Promise<void>((ready) => other.listen(0, '127.0.0.1', ready))
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const ratio = () => d.guest<number>('devicePixelRatio')
    const baseline = await ratio()
    await d.guestKey('=', [primary])
    await expect.poll(ratio).toBeCloseTo(baseline * 1.1, 3)
    const port = (other.address() as AddressInfo).port
    await d.open('http://127.0.0.1:' + port + '/postcards')
    await d.ready('Postcards')
    await expect.poll(ratio).toBeCloseTo(baseline * 1.1, 3)
    await d.guestKey('=', [primary])
    await expect.poll(ratio).toBeCloseTo(baseline * 1.25, 3)
    await d.restart()
    await d.ready('Postcards')
    await expect.poll(ratio).toBeCloseTo(baseline * 1.25, 3)
    const p = d.page
    await d.open('arc://settings/appearance')
    await p.getByRole('combobox', { name: 'Page zoom' }).selectOption({ label: '90%' })
    await p.getByRole('button', { name: 'Zoom levels', exact: true }).click()
    const remove = p.getByRole('button', { name: 'Remove zoom level for 127.0.0.1' })
    await expect(remove).toHaveCount(1)
    await expect(p.locator('.ws-row').filter({ has: remove })).toContainText('125%')
    await d.snap(info.outputPath('zoom-levels.png'))
    await remove.click()
    await expect(p.getByText('No sites added', { exact: true })).toBeVisible()
    await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
    await d.ready('Hotel de Russie')
    await expect.poll(ratio).toBeCloseTo(baseline * 0.9, 3)
    await p.locator('.side-row.tab').filter({ hasText: 'Postcards' }).click()
    await d.ready('Postcards')
    await expect.poll(ratio).toBeCloseTo(baseline * 0.9, 3)
    await d.guestKey('=', [primary])
    await expect.poll(ratio).toBeCloseTo(baseline, 3)
    await d.guestKey('0', [primary])
    await expect.poll(ratio).toBeCloseTo(baseline * 0.9, 3)
    expect(
      Object.values((await d.snapshot()).profiles[0].sites).every((s) => s.zoom === undefined),
    ).toBe(true)
  } finally {
    other.closeAllConnections()
    await new Promise<void>((resolve) => other.close(() => resolve()))
  }
})

test('pinching magnifies a point inside the page without resizing the sidebar or saving a site zoom', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const side = await p.locator('.sidebar').first().boundingBox()
  const id = await p
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const pinch = (factor: number) =>
    d.app.evaluate(
      async ({ webContents }, { id, factor }) => {
        const guest = webContents.fromId(id)!
        guest.debugger.attach()
        try {
          await guest.debugger.sendCommand('Input.synthesizePinchGesture', {
            x: 260,
            y: 180,
            scaleFactor: factor,
            relativeSpeed: 650,
            gestureSourceType: 'mouse',
          })
        } finally {
          guest.debugger.detach()
        }
      },
      { id, factor },
    )
  const scale = () => d.guest<number>('visualViewport.scale')
  const layout = () => d.guest<number[]>('[innerWidth, innerHeight, devicePixelRatio]')
  const initial = await layout()
  await pinch(2)
  // The optional webview backend shares its visual viewport with the
  // browser frame. Keep that whole frame at 1× even on a pinch.
  if (process.env.ARC_NATIVE_PAGES === '0') {
    expect(await scale()).toBe(1)
    expect(await p.evaluate(() => visualViewport!.scale)).toBe(1)
    expect(await p.locator('.sidebar').first().boundingBox()).toEqual(side)
    return
  }
  await expect.poll(scale).toBeGreaterThan(1.7)
  expect(await layout()).toEqual(initial)
  expect(await p.locator('.sidebar').first().boundingBox()).toEqual(side)
  expect(await p.evaluate(() => visualViewport!.scale)).toBe(1)
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.zoom).toBeUndefined()
  await d.snap(info.outputPath('page-pinch.png'))
  await pinch(0.39)
  await expect.poll(scale).toBeCloseTo(1, 2)
  await pinch(1.6)
  await expect.poll(scale).toBeGreaterThan(1.3)
  await d.guest('location.assign("/next")')
  await d.ready('Italian Gardens')
  await expect.poll(scale).toBeCloseTo(1, 2)
})
