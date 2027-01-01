import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'
import { applicationAction, dockAction } from './nativeMenu'

test.skip(process.platform !== 'darwin', 'AppKit pointer motion')
test('the first click on an exposed Mac page activates its window without operating the website', async ({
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
  await d.guest(
    "document.body.innerHTML='<button style=position:fixed;inset:0>Test</button>';window.mouse=[];for(const name of ['pointerdown','mousedown','mouseup','click']) document.addEventListener(name,()=>window.mouse.push(name),true);true",
  )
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
    const rect = await p.locator('.page-frame.active webview').boundingBox()
    if (!rect) throw Error('Missing page frame')
    const events = () => d.guest<string[]>('window.mouse')
    for (const dy of [4, 100, 200]) {
      await d.guest('window.mouse=[];true')
      await front.evaluate((win) => win.focus())
      await expect.poll(() => front.evaluate((win) => win.isFocused())).toBe(true)
      await expect(root).toContainClass('inactive')
      await click(bounds.width - 64, Math.round(rect.y + dy))
      await expect.poll(() => host.evaluate((win) => win.isFocused())).toBe(true)
      await expect(root).not.toContainClass('inactive')
      await d.guest(
        'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
      )
      const first = await events()
      await click(bounds.width - 64, Math.round(rect.y + dy))
      await d.guest(
        'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
      )
      console.log('ACTIVATE', dy, JSON.stringify(first), JSON.stringify(await events()))
      expect.soft(first).toEqual([])
      expect.soft(await events()).toContain('click')
    }
  } finally {
    await session.detach()
    await front.dispose()
    await host.dispose()
  }
})
