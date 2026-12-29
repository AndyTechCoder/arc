import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { buildFixture } from './macFixture'
import { test, expect } from './browser'
import { virtualDisplay } from './windowCapture'

if (process.platform === 'darwin' || virtualDisplay) {
  test('keypad assignments stay separate from the number row in Settings and on a page', async ({
    desktop: d,
  }) => {
    const data = createWorkspace()
    data.onboarded = true
    data.settings.shortcuts = { 'index:5': '', location: 'Mod+5' }
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    await d.launch()
    const mac = process.platform === 'darwin'
    const path = mac ? buildFixture(d) : ''
    const press = async (pad: boolean, page = d.page) => {
      const win = await d.app.browserWindow(page)
      await win.evaluate((w) => w.focus())
      await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
      if (mac) {
        await win.dispose()
        expect(
          await d.app.evaluate(
            (_e, { path, pad }) => {
              const req = process.getBuiltinModule('node:module')!.createRequire(path)
              return req(path).commandFive(pad)
            },
            { path, pad },
          ),
        ).toBe(true)
        return
      }
      const target = await win.evaluate((w) => w.getNativeWindowHandle().readUInt32LE())
      await win.dispose()
      execFileSync('python3', [
        '-c',
        `
from ctypes import CDLL, c_void_p, c_ulong, c_uint, byref
x=CDLL('libX11.so.6')
t=CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c_void_p
d=c_void_p(x.XOpenDisplay(None))
assert d
w=c_ulong(${target})
x.XSetInputFocus(d,w,1,0)
mask=c_uint()
assert x.XQueryPointer(d,w,*[byref(c_ulong()) for _ in range(6)],byref(mask))
keys=[x.XKeysymToKeycode(d,key) for key in [0xffe3,${pad ? '0xffb5' : '0x35'}]]
assert all(keys)
x.XkbLockModifiers(d,0x100,16,16)
for key in keys: t.XTestFakeKeyEvent(d,key,1,0)
for key in reversed(keys): t.XTestFakeKeyEvent(d,key,0,0)
x.XkbLockModifiers(d,0x100,16,mask.value & 16)
x.XSync(d,0)
x.XCloseDisplay(d)
`,
      ])
    }
    await d.open()
    await d.ready('Hotel de Russie')
    const opening = d.app.waitForEvent('window')
    await d.page.evaluate(() =>
      window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
    )
    const settings = await opening
    await settings.getByRole('searchbox').fill('Show/Hide Sidebar')
    const record = settings.getByRole('button', { name: 'Record Show/Hide Sidebar' })
    await record.click()
    await expect(record).toHaveAttribute('aria-pressed', 'true')
    await press(true, settings)
    await expect(record).toHaveText(mac ? '⌘Num 5' : 'Ctrl+Num 5')
    await expect.poll(async () => (await d.snapshot()).settings.shortcuts.sidebar).toBe('Mod+Numpad5')
    await settings.close()
    await d.guestKey('Shift')
    const root = d.page.locator('.app')
    const field = d.page.locator('.command input')
    await expect(root).not.toContainClass('sidebar-hidden')
    await press(true)
    await expect(root).toContainClass('sidebar-hidden')
    await expect(field).toHaveCount(0)
    await press(false)
    await expect(field).toBeFocused()
    await expect(root).toContainClass('sidebar-hidden')
    await press(true)
    await expect(root).not.toContainClass('sidebar-hidden')
    // Like a Sidebar command from the menu, this dismisses the bar.
    await expect(field).toHaveCount(0)
  })
}

// Exercise the browser's real X11 keyboard path on the same disposable Xvfb
// server as the desktop shortcut tests. Never change a user's keyboard.
if (virtualDisplay) {
  test('AZERTY Undo edits the focused page and only W closes it', async ({ desktop: d }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const host = await d.app.browserWindow(d.page)
    const target = await host.evaluate((win) => win.getNativeWindowHandle().readUInt32LE())
    await host.dispose()
    await d.guestKey('Shift')
    const initial = execFileSync('setxkbmap', ['-query'], { encoding: 'utf8' })
    test.skip(!/^layout:\s+us$/m.test(initial), 'Requires a fresh US test display')
    const hit = (key: 'z' | 'undo' | 'close' | 'sidebar', windowId = target) =>
      execFileSync('python3', [
        '-c',
        `
from ctypes import CDLL, c_void_p, c_ulong
x=CDLL('libX11.so.6')
t=CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c_void_p
d=c_void_p(x.XOpenDisplay(None))
assert d
x.XSetInputFocus(d,c_ulong(${windowId}),1,0)
z=x.XKeysymToKeycode(d,0x7a)
w=x.XKeysymToKeycode(d,0x77)
a=x.XKeysymToKeycode(d,0x61)
assert z==25 and w==52 and a==24, (z,w,a)
shift=x.XKeysymToKeycode(d,0xffe1)
ctrl=x.XKeysymToKeycode(d,0xffe3)
keys=${key === 'z' ? '[z]' : key === 'undo' ? '[ctrl,z]' : key === 'close' ? '[ctrl,w]' : '[ctrl,shift,a]'}
for key in keys: t.XTestFakeKeyEvent(d,key,1,0)
for key in reversed(keys): t.XTestFakeKeyEvent(d,key,0,0)
x.XSync(d,0)
x.XCloseDisplay(d)
`,
      ])
    try {
      execFileSync('setxkbmap', ['-layout', 'fr'])
      await d.guest(`const area=document.createElement('textarea')
        area.id='test-layout'
        document.body.append(area)
        area.focus()
        area.addEventListener('keydown',e=>{window.azerty=e.code==='KeyW'&&e.key==='z'},{once:true})
        true`)
      const field = () => d.guest("document.querySelector('#test-layout').value")
      hit('z')
      await expect.poll(field).toBe('z')
      expect(await d.guest('window.azerty')).toBe(true)
      const archived = async () => (await d.snapshot()).archive.length
      const before = await archived()
      hit('undo')
      await expect
        .poll(async () => {
          if ((await archived()) !== before) return 'Tab closed'
          return await field()
        })
        .toBe('')
      await expect(d.page.locator('.page-frame.active')).toHaveCount(1)
      hit('close')
      await expect.poll(archived).toBe(before + 1)
      const opening = d.app.waitForEvent('window')
      await d.page.evaluate(() =>
        window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
      )
      const settings = await opening
      await settings.getByRole('searchbox').fill('Show/Hide Sidebar')
      const record = settings.getByRole('button', { name: 'Record Show/Hide Sidebar' })
      await record.click()
      await expect(record).toHaveAttribute('aria-pressed', 'true')
      const win = await d.app.browserWindow(settings)
      hit('sidebar', await win.evaluate((w) => w.getNativeWindowHandle().readUInt32LE()))
      await win.dispose()
      await expect(record).toHaveText('Ctrl+Shift+A')
      await expect.poll(async () => (await d.snapshot()).settings.shortcuts.sidebar).toBe('Mod+Shift+A')
      await settings.close()
      const root = d.page.locator('.app')
      await expect(root).not.toContainClass('sidebar-hidden')
      hit('sidebar')
      await expect(root).toContainClass('sidebar-hidden')
    } finally {
      execFileSync('setxkbmap', ['-layout', 'us'])
    }
  })
}
