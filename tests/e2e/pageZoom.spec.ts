import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, mod, primary } from './browser'
import { buildFixture } from './macFixture'
import { pick, applicationAction } from './nativeMenu'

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
    await p.getByRole('button', { name: 'More Appearance settings' }).click()
    await p.getByRole('button', { name: 'Zoom levels', exact: true }).click()
    const remove = p.getByRole('button', { name: 'Remove zoom level for 127.0.0.1' })
    await expect(remove).toHaveCount(1)
    await expect(p.locator('.ws-row').filter({ has: remove })).toContainText('125%')
    await d.snap(info.outputPath('zoom-levels.png'))
    await remove.click()
    await expect(p.getByText('No sites have been zoomed in or out', { exact: true })).toBeVisible()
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
  const pinch = (factor: number) => d.guestPinch(factor)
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

test.describe('Site zoom and off-center pinch', () => {
  test.skip(
    process.env.ARC_NATIVE_PAGES === '0',
    'The legacy webview shares its viewport with the window.',
  )
  test.beforeEach(async ({ desktop: d }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const original = await d.guest<number>('devicePixelRatio')
    await d.guestKey('=', [primary])
    await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(original * 1.1, 3)
    await d.guest(`(async () => {
        document.body.innerHTML =
          '<a href="/next" id="postcard" style="position:absolute;left:300px;top:184px;width:120px;height:104px;margin:0">' +
          '<img id="stamp" style="width:100%;height:100%;display:block"></a>'
        const stamp = document.querySelector('#stamp')
        stamp.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="104"><rect width="100%" height="100%" fill="#5b17c2"/></svg>')
        await stamp.decode()
      })()`)
    await d.guestPinch(2)
    await expect.poll(() => d.guest<number>('visualViewport.scale')).toBeGreaterThan(1.7)
  })
  test('Capture Image lifts the rendered pixels of the visible image', async ({ desktop: d }) => {
    const p = d.page
    const magnification = await d.guest<number>('visualViewport.scale')
    await pick(d, () => d.guestClick('#stamp', [], undefined, 'right'), ['Capture Image…'])
    await expect(p.locator('.capture-menu')).toBeVisible()
    const lens = p.locator('.cap-lens')
    await expect
      .poll(async () => Math.abs((await lens.boundingBox())!.width - 120 * 1.1 * magnification))
      .toBeLessThan(1)
    const pixel = await p.getByAltText('Selected area').evaluate((img: HTMLImageElement) => {
      const c = document.createElement('canvas').getContext('2d')!
      c.drawImage(img, 0, 0, 20, 20)
      return Array.from(c.getImageData(10, 10, 1, 1).data)
    })
    expect(pixel).toEqual([91, 23, 194, 255])
  })
  test('Peek begins at the apparent position of its link', async ({ desktop: d }, info) => {
    const p = d.page
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.evaluate(() => {
      const original = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        const motion = original.apply(this, args)
        if (motion.id.startsWith('peek-')) {
          motion.pause()
          motion.currentTime = 0
        }
        return motion
      }
    })
    const source = (await p.locator('.page-frame.active webview').boundingBox())!
    const loc = await d.guest<number[]>(
      '[visualViewport.offsetLeft,visualViewport.offsetTop,visualViewport.scale]',
    )
    const z = loc[2] * 1.1
    await d.guestClick('#stamp', ['shift'])
    const picture = p.locator('.peek-picture')
    await expect(picture).toBeAttached()
    const start = (await picture.boundingBox())!
    expect(Math.abs(start.x - source.x - (300 - loc[0]) * z)).toBeLessThan(1)
    expect(Math.abs(start.y - source.y - (184 - loc[1]) * z)).toBeLessThan(1)
    expect(Math.abs(start.width - 120 * z)).toBeLessThan(1)
    await d.snap(info.outputPath('magnified-peek.png'))
  })
  for (const mode of ['Capture', 'Zap']) {
    test(mode + ' selects the visible rectangle', async ({ desktop: d }, info) => {
      const p = d.page
      if (mode === 'Capture')
        await p.locator('.dev-toolbar').getByRole('button', { name: 'Capture', exact: true }).click()
      else {
        await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
        await p.getByRole('button', { name: 'New Boost' }).click()
        await p.locator('.boost-editor').getByRole('button', { name: 'Zap', exact: true }).click()
      }
      const field = p.locator(mode === 'Capture' ? '.capture-field' : '.zap-veil')
      await expect(field).toBeVisible()
      const frame = (await field.boundingBox())!
      const { left, top, scale } = await d.guest<{ left: number; top: number; scale: number }>(
        '({left: visualViewport.offsetLeft, top: visualViewport.offsetTop, scale: visualViewport.scale})',
      )
      expect(left).toBeGreaterThan(20)
      expect(top).toBeGreaterThan(20)
      const z = scale * 1.1
      const box = {
        x: frame.x + (300 - left) * z,
        y: frame.y + (184 - top) * z,
        width: 120 * z,
        height: 104 * z,
      }
      const pad = mode === 'Capture' ? 2 : 4
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      const lens = field.locator(mode === 'Capture' ? '.cap-lens' : 'i').first()
      await expect(lens).toBeVisible()
      await expect
        .poll(async () => {
          const shown = (await lens.boundingBox())!
          return Math.max(
            Math.abs(shown.x - box.x + pad),
            Math.abs(shown.y - box.y + pad),
            Math.abs(shown.width - box.width - 2 * pad),
            Math.abs(shown.height - box.height - 2 * pad),
          )
        })
        .toBeLessThan(1.4)
      await d.snap(info.outputPath('magnified-target.png'))
      await p.mouse.down()
      await p.mouse.up()
      if (mode === 'Zap') {
        await p
          .getByRole('dialog', { name: 'Zap elements' })
          .getByRole('button', { name: 'Zap this' })
          .click()
        await expect
          .poll(() => d.guest('getComputedStyle(document.getElementById("stamp")).display'))
          .toBe('none')
      } else {
        await expect(p.getByAltText('Selected area')).toBeVisible()
      }
    })
  }
})

test('Actual Size clears a pinch, including when page zoom is already at its default', async ({
  desktop: d,
}, info) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Only independent page surfaces accept pinch gestures')
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const ratio = await d.guest<number>('devicePixelRatio')
  const scale = () => d.guest<number>('visualViewport.scale')
  const layout = () => d.guest<number>('devicePixelRatio')
  const viewport = () => d.guest<number[]>('[visualViewport.offsetLeft,visualViewport.offsetTop]')
  await d.guest("document.querySelector('input').value='keep this'")
  const note = d.page.locator('.toast')
  await d.guestPinch(2, 340, 240)
  await expect.poll(scale).toBeGreaterThan(1.7)
  expect((await viewport())[0]).toBeGreaterThan(20)
  await d.guestKey('0', [primary])
  await expect(note).toHaveText('100%')
  await expect.poll(scale).toBeCloseTo(1, 2)
  await expect.poll(viewport).toEqual([0, 0])
  expect(await layout()).toBeCloseTo(ratio, 3)
  await d.snap(info.outputPath('actual-size-after-pinch.png'))

  await d.guestKey('=', [primary])
  await expect.poll(layout).toBeCloseTo(ratio * 1.1, 3)
  await d.guestPinch(1.65)
  await expect.poll(scale).toBeGreaterThan(1.4)
  await applicationAction(d, 'resetZoom')
  await expect.poll(layout).toBeCloseTo(ratio, 3)
  await expect.poll(scale).toBeCloseTo(1, 2)
  expect(await d.guest("document.querySelector('input').value")).toBe('keep this')
  await d.guestPinch(1.8)
  await expect.poll(scale).toBeGreaterThan(1.5)
  await d.guestKey('0', [primary])
  await expect.poll(scale).toBeCloseTo(1, 2)
  expect(await d.page.evaluate(() => visualViewport!.scale)).toBe(1)
})

test('Actual Size in Peek and Little Arc resets only their own magnification', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Only independent page surfaces accept pinch gestures')
  await d.skip()
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const scale = () => d.guest<number>('visualViewport.scale')
  const center = await d.guest<number[]>(
    "(()=>{const r=document.getElementById('link').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()",
  )
  await d.guestPinch(1.7, Math.round(center[0]), Math.round(center[1]))
  await expect.poll(scale).toBeGreaterThan(1.4)
  const original = await scale()
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await expect(main.locator('.page-frame.visible.peek')).toBeVisible()
  async function reset() {
    await d.guestPinch(1.9, 190, 120)
    await expect.poll(scale).toBeGreaterThan(1.5)
    await d.guestKey('0', [primary])
    await expect.poll(scale).toBeCloseTo(1, 2)
  }
  await reset()
  await main.getByLabel('Close Peek', { exact: true }).click()
  await d.ready('Hotel de Russie')
  await expect.poll(scale).toBeCloseTo(original, 2)
  const wait = d.app.waitForEvent('window')
  await applicationAction(d, 'little')
  d.page = await wait
  await d.enter(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await reset()
  d.page = main
  expect(await scale()).toBeCloseTo(original, 2)
})

for (const smart of [true, false]) {
  const name = smart ? 'Smart Zoom' : 'trackpad pinch'
  test(`AppKit ${name} targets the paragraph under the pointer without scaling the sidebar`, async ({
    desktop: d,
  }, info) => {
    test.skip(
      process.platform !== 'darwin' || process.env.ARC_NATIVE_PAGES === '0',
      'AppKit page gestures',
    )
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const session = await p.context().newCDPSession(p)
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    const side = await p.locator('.sidebar').first().boundingBox()
    const frame = await p.locator('.page-frame.active webview').boundingBox()
    if (!frame) throw Error('missing page frame')
    const initial = await d.guest<number[]>(`(()=>{
      document.documentElement.innerHTML =
        '<head><title>Two taps</title></head><body style="margin:0;min-height:1800px">' +
        '<article style="margin:6vh 0 0 31vw;width:28vw;font:16px/1.5 Georgia">' +
        '<h1>The olive tree</h1>' +
        'The olive trees on this terrace grow along the stone wall above the sea. '.repeat(24) +
        '</article></body>'
      return [innerWidth,innerHeight,devicePixelRatio]
    })()`)
    const path = buildFixture(d)
    const point = {
      x: Math.floor(frame.x + frame.width * 0.45),
      y: Math.floor(frame.y + frame.height * 0.32),
    }
    const gesture = (step = -1) =>
      d.app.evaluate(
        (_electron, { path, x, y, step }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          return req(path).pageMagnify(x, y, step)
        },
        { path, ...point, step },
      )
    const scale = () => d.guest<number>('visualViewport.scale')
    await expect.poll(scale).toBe(1)
    await p.mouse.move(point.x, point.y)
    if (smart) {
      expect(await gesture()).toBeTruthy()
      // The tap fits the narrow column to the visual viewport. Both
      // coordinates are relative to the unchanged layout viewport.
      await expect
        .poll(() =>
          d.guest<boolean>(`(()=>{
          const text = document.querySelector('article').getBoundingClientRect()
          const {width,offsetLeft} = visualViewport
          return Math.abs(width-text.width) < 16 && Math.abs(offsetLeft-text.left) < 10
        })()`),
        )
        .toBe(true)
    } else {
      // AppKit sends a stream of deltas. Chromium can coalesce a single
      // burst before it crosses its touchpad zoom threshold.
      for (let step = 0; step <= 12; step++) {
        expect(await gesture(step)).toBeTruthy()
        await p.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
      }
    }
    await expect.poll(scale).toBeGreaterThan(1.15)
    await d.snap(info.outputPath(smart ? 'page-smart-zoom.png' : 'page-mac-pinch.png'))
    expect(await d.guest('[innerWidth,innerHeight,devicePixelRatio]')).toEqual(initial)
    expect(await p.locator('.sidebar').first().boundingBox()).toEqual(side)
    expect(await p.evaluate(() => visualViewport!.scale)).toBe(1)
    expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.zoom).toBeUndefined()
    if (smart) expect(await gesture()).toBeTruthy()
    else await d.guestKey('0', [primary])
    await expect.poll(scale).toBeCloseTo(1, 2)
    await session.detach()
  })
}
