import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'
import { virtualDisplay } from './windowCapture'

// Use a disposable X server only. Send the chord to the root window while
// the browser is hidden. A local menu or renderer cannot handle this key.
if (virtualDisplay) {
  test('the external desktop key opens an empty Little Arc without raising the main window', async ({
    desktop: d,
  }) => {
    const data = createWorkspace()
    data.onboarded = true
    data.settings.shortcuts.little = 'Mod+Alt+Shift+U'
    data.settings.globalLittle = true
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    await d.launch()
    const win = await d.app.browserWindow(d.page)
    try {
      await win.evaluate((w) => w.hide())
      await expect.poll(() => win.evaluate((w) => w.isVisible())).toBe(false)
      const next = d.app.waitForEvent('window', { timeout: 8000 })
      execFileSync('python3', [
        '-c',
        `
from ctypes import CDLL, c_void_p, c_ulong
x=CDLL('libX11.so.6')
t=CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c_void_p
d=c_void_p(x.XOpenDisplay(None))
assert d
x.XDefaultRootWindow.restype=c_ulong
x.XSetInputFocus(d,c_ulong(x.XDefaultRootWindow(d)),1,0)
keys=[x.XKeysymToKeycode(d,k) for k in (0xffe3,0xffe9,0xffe1,0x75)]
assert all(keys)
for key in keys: t.XTestFakeKeyEvent(d,key,1,0)
for key in reversed(keys): t.XTestFakeKeyEvent(d,key,0,0)
x.XSync(d,0)
x.XCloseDisplay(d)
`,
      ])
      const little = await next
      await expect(little.locator('.app.little')).toBeVisible()
      await expect(little.getByRole('combobox', { name: /Search or Enter URL/ })).toHaveValue('')
      expect(await win.evaluate((w) => w.isVisible())).toBe(false)
    } finally {
      await win.evaluate((w) => w.show())
      await win.dispose()
    }
  })
}
