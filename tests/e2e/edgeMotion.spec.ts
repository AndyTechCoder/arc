import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'
import { applicationAction, dockAction } from './nativeMenu'

test.skip(process.platform !== 'darwin', 'AppKit pointer motion')
test('the Mac sidebar tracks a throw past the window without polling the resting pointer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const b = buildFixture(d)
  const p = d.page
  const root = p.locator('.app')
  const sidebar = p.locator('.sidebar')
  await d.open()
  await d.ready('Hotel de Russie')
  const move = async (x: number, y = 230) => {
    const sent = await d.app.evaluate(
      (_e, { b, x, y }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(b)
        return req(b).moveBesideWindow(x, y)
      },
      { b, x, y },
    )
    expect(sent).toBe(true)
  }
  const motion = await p.evaluateHandle(() => {
    const points: number[][] = []
    const off = window.arc.on('edgePoint', ({ x, y }) => points.push([x, y]))
    return { points, off }
  })
  const reached = (x: number, y = 230) =>
    expect.poll(() => motion.evaluate(({ points }) => points.slice(-6))).toContainEqual([x, y])
  await d.guestKey('S', [primary])
  await expect(root).toContainClass('sidebar-hidden')
  await expect.poll(() => p.locator('.page-frame.active.visible').boundingBox()).toMatchObject({ x: 10 })
  const probe = await d.app.evaluateHandle(({ screen }) => {
    const read = screen.getCursorScreenPoint
    let calls = 0
    screen.getCursorScreenPoint = () => {
      calls++
      return read.call(screen)
    }
    return {
      calls: () => calls,
      restore: () => {
        screen.getCursorScreenPoint = read
      },
    }
  })
  try {
    await move(125)
    await reached(125)
    const start = await probe.evaluate(({ calls }) => calls())
    await p.waitForTimeout(380)
    expect(await probe.evaluate(({ calls }) => calls())).toBe(start)

    await move(-117)
    await move(80)
    await reached(80)
    await p.waitForTimeout(255)
    await expect(root).not.toContainClass('edge')
    await move(-118)
    await reached(-118)
    await expect(root).toContainClass('edge')
    await expect.poll(() => sidebar.boundingBox()).toMatchObject({ x: 5.5 })
    await d.snap(info.outputPath('edge-overshoot.png'))
    await move(-110, 18)
    await reached(-110, 18)
    await expect(root).not.toContainClass('edge')
    // Changing which Chromium surface is under the cursor can send
    // a stationary hover using the last point inside the window.
    await root.evaluate((el) => {
      for (const type of ['pointerover', 'pointermove'])
        el.dispatchEvent(new PointerEvent(type, { clientX: 92, clientY: 235, bubbles: true }))
    })
    await move(-95)
    await reached(-95)
    await p.waitForTimeout(255)
    await expect(root).not.toContainClass('edge')
    await move(3)
    await reached(3)
    await expect(root).toContainClass('edge')
    await move(684)
    await expect(root).not.toContainClass('edge')
    await d.guestKey('S', [primary])
    await expect(root).not.toContainClass('sidebar-hidden')
    await expect
      .poll(() => p.locator('.page-frame.active.visible').boundingBox())
      .toMatchObject({ x: 228 })
    const count = await motion.evaluate(({ points }) => points.length)
    await move(-114)
    await p.waitForTimeout(250)
    expect(await motion.evaluate(({ points }) => points.length)).toBe(count)
  } finally {
    await probe.evaluate(({ restore }) => restore())
    await motion.evaluate(({ off }) => off())
    await probe.dispose()
    await motion.dispose()
  }
})

test('clicking the exposed Mac border activates that window and its Command Bar still dismisses over the page', async ({
  desktop: d,
}) => {
  await d.skip()
  const b = buildFixture(d)
  const p = d.page
  const root = p.locator('.app')
  const host = await d.app.browserWindow(p)
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.hits=0;document.addEventListener('pointerdown',()=>hits++,true);true")
  const opened = d.app.waitForEvent('window')
  await dockAction(d, 'incognito')
  const other = await opened
  await expect(other.locator('.command input')).toBeVisible()
  const front = await d.app.browserWindow(other)
  try {
    const bounds = await host.evaluate((win) => win.getContentBounds())
    await front.evaluate(async (win, bounds) => {
      await new Promise<void>((done) => setImmediate(done))
      win.setBounds({ x: bounds.x, y: bounds.y, width: 640, height: 450 })
      win.focus()
    }, bounds)
    await expect.poll(() => front.evaluate((win) => win.isFocused())).toBe(true)
    await expect(root).toContainClass('inactive')
    const page = await p.locator('.page-frame.active.visible').boundingBox()
    expect(page!.x + page!.width).toBeLessThan(bounds.width - 7)
    const click = async (x: number, y: number) => {
      const sent = await host.evaluate(
        async (win, { b, x, y }) => {
          await new Promise<void>((done) => setImmediate(done))
          const req = process.getBuiltinModule('node:module')!.createRequire(b)
          const id = Number(/^window:([1-9]\d*):/.exec(win.getMediaSourceId())?.[1])
          return req(b).editorClick(x, y, 0, id)
        },
        { b, x, y },
      )
      expect(sent).toBe(true)
    }
    await click(bounds.width - 7, 270)
    await expect.poll(() => host.evaluate((win) => win.isFocused())).toBe(true)
    await expect(root).not.toContainClass('inactive')
    await applicationAction(d, 'newTab')
    const bar = p.locator('.command input')
    await expect(bar).toBeFocused()
    await click(bounds.width - 52, 380)
    await expect(bar).toHaveCount(0)
    await expect(root).not.toContainClass('inactive')
    expect(await d.guest('hits')).toBe(0)
    await click(bounds.width - 52, 380)
    await expect.poll(() => d.guest('hits')).toBe(1)

    // The first click on an exposed part of a page brings the browser
    // window forward. Only a second click operates the website.
    const rect = await p.locator('.page-frame.active webview').boundingBox()
    if (!rect) throw Error('Missing page frame')
    await d.guest(`document.body.innerHTML='<button style="position:fixed;inset:0">Test</button>'
      window.mouse=[]
      for (const name of ['pointerdown','mousedown','mouseup','click'])
        document.addEventListener(name, () => mouse.push(name), true)
      true`)
    const events = () => d.guest<string[]>('window.mouse')
    for (const dy of [4, 100, 200]) {
      await d.guest('mouse=[];true')
      await front.evaluate((win) => win.focus())
      await expect.poll(() => front.evaluate((win) => win.isFocused())).toBe(true)
      await expect(root).toContainClass('inactive')
      const y = Math.round(rect.y + dy)
      await click(bounds.width - 64, y)
      await expect.poll(() => host.evaluate((win) => win.isFocused())).toBe(true)
      await expect(root).not.toContainClass('inactive')
      await d.guest(
        'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
      )
      expect(await events()).toEqual([])
      await click(bounds.width - 64, y)
      await expect.poll(events).toEqual(['pointerdown', 'mousedown', 'mouseup', 'click'])
    }
  } finally {
    await session.detach()
    await front.dispose()
    await host.dispose()
  }
})
