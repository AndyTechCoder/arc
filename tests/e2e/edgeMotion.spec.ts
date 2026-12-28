import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'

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
