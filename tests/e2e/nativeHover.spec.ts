import { execFileSync } from 'node:child_process'
import { test, expect } from './browser'
// CDP pointer movement into a webview can leave :hover on the parent.
// Exercise the compositor itself only on the isolated Linux test screen.
if (
  process.platform === 'linux' &&
  process.env.ARC_TEST_VIRTUAL_SCREEN === '1' &&
  process.env.XAUTHORITY?.includes('/xvfb-run.')
) {
  test('native mouse enters a webpage in Xvfb', async ({ desktop: d }) => {
    const p = d.page
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const win = await d.app.browserWindow(p)
    const { x, y } = await win.evaluate((w) => w.getContentBounds())
    const pointer = (a: number, b: number) =>
      execFileSync('python3', [
        '-c',
        `
from ctypes import *
x=CDLL('libX11.so.6')
t=CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c_void_p
d=c_void_p(x.XOpenDisplay(None))
assert d
t.XTestFakeMotionEvent(d,0,${x + a},${y + b},0)
x.XSync(d,0)
x.XCloseDisplay(d)
`,
      ])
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
