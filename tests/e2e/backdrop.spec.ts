import { test, expect, primary } from './browser'
import { buildFixture } from './macFixture'
import { windowPixel } from './windowCapture'

test.skip(process.platform !== 'darwin' || process.env.ARC_NATIVE_PAGES === '0', 'Native Mac effect')
test('measure the Mac window material behind the live page', async ({ desktop: d }, info) => {
  await d.skip()
  const b = buildFixture(d)
  const p = d.page
  const inspect = () =>
    d.app.evaluate((_e, b) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(b)
      return JSON.parse(req(b).surfaceProbe())
    }, b)
  await d.open()
  await d.ready('Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  const rect = (await view.boundingBox())!
  const x = Math.floor(rect.x + rect.width / 2),
    y = Math.floor(rect.y + rect.height / 2)
  await d.guest(
    "document.body.innerHTML='';document.body.style.background='transparent';document.documentElement.style.background='transparent';void 0",
  )
  await expect(view).toHaveAttribute('data-native-page', '')
  await d.snap(info.outputPath('backdrop-white.png'))
  const sample = await windowPixel(d, x, y)
  const before = await inspect()
  console.log('ARC-MATERIAL', JSON.stringify({ rect, sample, before }))
  await d.guest("document.documentElement.style.background='#006666'")
  await expect
    .poll(async () => {
      const [r, g, b] = await windowPixel(d, x, y)
      return r + Math.abs(g - 102) + Math.abs(b - 102)
    })
    .toBeLessThan(12)
  await d.snap(info.outputPath('backdrop-colour.png'))
  await d.guestKey('T', [primary])
  await expect(p.locator('.command input')).toBeFocused()
  await d.snap(info.outputPath('backdrop-command.png'))
  console.log('ARC-PANEL', JSON.stringify(await inspect()))
  await p.keyboard.press('Escape')
})
