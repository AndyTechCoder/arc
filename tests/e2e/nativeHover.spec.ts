import { test, expect } from './browser'
import { virtualDisplay } from './windowCapture'
import { virtualPointer } from './virtualPointer'

// CDP pointer movement into a webview can leave :hover on the parent.
// Exercise the compositor itself only on the isolated Linux test screen.
if (virtualDisplay) {
  test('native mouse enters a webpage in Xvfb', async ({ desktop: d }) => {
    const p = d.page
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const win = await d.app.browserWindow(p)
    const { x, y } = await win.evaluate((w) => w.getContentBounds())
    const move = virtualPointer({ x, y })
    const pointer = (a: number, b: number) => move({ x: a, y: b })
    await win.dispose()
    const actions = p.locator('.sidebar .url-actions')
    const original = await d.app.evaluate(({ screen }) => screen.getCursorScreenPoint())
    try {
      pointer(115, 401)
      await expect(actions).toHaveCSS('opacity', '1')
      pointer(680, 401)
      await expect(actions).toHaveCSS('opacity', '0', { timeout: 2500 })
      pointer(150, 240)
      await expect(actions).toHaveCSS('opacity', '1')
      pointer(260, 401)
      await expect(actions).toHaveCSS('opacity', '0', { timeout: 2500 })
    } finally {
      pointer(original.x - x, original.y - y)
    }
  })
}
