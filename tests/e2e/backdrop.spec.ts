import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'
import { applicationAction } from './nativeMenu'
import { windowPixel } from './windowCapture'

test.skip(process.platform !== 'darwin' || process.env.ARC_NATIVE_PAGES === '0', 'Native Mac effect')
test('the Mac window material follows transparency and focus without covering or moving a live page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const b = buildFixture(d)
  const p = d.page
  const win = await d.app.browserWindow(p)
  const media = await p.context().newCDPSession(p)
  const transparency = (value: 'no-preference' | 'reduce') =>
    media.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value }],
    })
  const inspect = () =>
    win.evaluate((w, b) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(b)
      const id = Number(/^window:([1-9]\d*):/.exec(w.getMediaSourceId())?.[1])
      return req(b).surfaceProbe(id) as number | null
    }, b)
  await transparency('no-preference')
  await d.open()
  await d.ready('Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  await expect(view).toHaveAttribute('data-native-page', '')
  await expect.poll(inspect).toBe(1)
  const rect = (await view.boundingBox())!
  const x = Math.floor(rect.x + rect.width / 2),
    y = Math.floor(rect.y + rect.height / 2)
  await d.guest(
    "document.body.style.display='none';document.documentElement.style.background='transparent';void 0",
  )
  const pixel = () => windowPixel(d, x, y)
  await expect.poll(pixel).toEqual([255, 255, 255])
  await d.snap(info.outputPath('backdrop-white.png'))
  await transparency('reduce')
  await expect.poll(inspect).toBe(0)
  expect(await pixel()).toEqual([255, 255, 255])
  await d.snap(info.outputPath('backdrop-reduced.png'))
  await d.guest("document.documentElement.style.background='#006666'")
  const checkColor = () =>
    expect
      .poll(async () => {
        const [r, g, b] = await pixel()
        return r + Math.abs(g - 102) + Math.abs(b - 102)
      })
      .toBeLessThan(12)
  await checkColor()
  await transparency('no-preference')
  await expect.poll(inspect).toBe(1)
  await checkColor()
  await d.snap(info.outputPath('backdrop-colour.png'))
  await d.guestKey('T', [primary])
  await expect(p.locator('.command input')).toBeFocused()
  await d.snap(info.outputPath('backdrop-command.png'))
  await p.keyboard.press('Escape')
  const next = d.app.waitForEvent('window')
  await applicationAction(d, 'newWindow')
  const front = await next
  await expect(front.locator('.command')).toBeVisible()
  await expect.poll(inspect).toBe(0)
  await win.evaluate((w) => w.focus())
  await expect.poll(inspect).toBe(1)
  await checkColor()
  expect(await view.boundingBox()).toEqual(rect)
  await d.guest("document.body.style.display=''; document.documentElement.style.background='';void 0")
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await media.detach()
  await win.dispose()
})
