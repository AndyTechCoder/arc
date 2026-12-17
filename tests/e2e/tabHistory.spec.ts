import { primary, test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

const cycle = (d: Desktop, direction: 'Left' | 'Right') =>
  d.guestKey(direction, primary === 'meta' ? ['control', 'meta'] : ['control', 'alt', 'shift'])
const command = (d: Desktop, id: string) =>
  d.page.evaluate((id) => window.arc.request('command', { id }), id)

test('the tab history keys follow visits in both directions without moving through the page history', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="remember me"')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await cycle(d, 'Left')
  await d.ready('Around Rome')
  await cycle(d, 'Left')
  await d.ready('Italian Gardens')
  await cycle(d, 'Right')
  await d.ready('Around Rome')
  await cycle(d, 'Right')
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('remember me')
  await expect(d.page.locator('.tab-switcher')).toHaveCount(0)
})

test('relative split actions wrap and leave the page sizes and the visit list intact', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const sizes = () =>
    d.page.locator('.page-frame.split.visible').evaluateAll((els) => els.map((el) => el.clientWidth))
  const first = await sizes()
  await command(d, 'focusNextPane')
  await d.ready('Hotel de Russie')
  await command(d, 'focusPreviousPane')
  await d.ready('Italian Gardens')
  expect(await sizes()).toEqual(first)
  await cycle(d, 'Left')
  await d.ready('Around Rome')
  await cycle(d, 'Right')
  await d.ready('Italian Gardens')
})

test('Paste and Match Style inserts only text through the selected editor and has a changeable menu key', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    'document.body.innerHTML=\'<section contenteditable="true" style="height:6em">Hello</section>\';true',
  )
  await d.guestClick('section')
  await d.guest('const el=document.querySelector("section");getSelection().selectAllChildren(el);true')
  await d.app.evaluate(({ clipboard, ClipboardItem }) =>
    clipboard.write([
      new ClipboardItem({
        'text/html': new Blob(['<strong>External</strong>'], { type: 'text/html' }),
        'text/plain': new Blob(['Plain text'], { type: 'text/plain' }),
      }),
    ]),
  )
  await d.guestKey('V', [primary, 'shift'])
  await expect.poll(() => d.guest('document.querySelector("section").innerHTML')).toBe('Plain text')
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('Again'))
  await applicationAction(d, 'pasteMatch')
  await expect
    .poll(() => d.guest('document.querySelector("section").textContent'))
    .toBe('Plain textAgain')
  const keys = await d.app.evaluate(({ Menu }) =>
    ['pasteMatch', 'minimize', 'findReplace'].map((id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id)
      return [item?.accelerator, item?.enabled]
    }),
  )
  expect(keys).toEqual([
    ['CommandOrControl+Shift+V', true],
    ['CommandOrControl+M', true],
    ['CommandOrControl+Alt+F', false],
  ])
})

test('a second Command Bar shortcut can be assigned without replacing the original', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
  )
  const prefs = await opened
  await prefs.getByRole('searchbox').fill('Command Bar')
  await prefs.getByRole('button', { name: 'Record Open Command Bar (Alternate)' }).click()
  await prefs.keyboard.press((primary === 'meta' ? 'Meta' : 'Control') + '+Alt+l')
  await expect
    .poll(async () => (await d.snapshot()).settings.shortcuts['alternate:location'])
    .toBe('Mod+Alt+L')
  const windowHandle = await d.app.browserWindow(prefs)
  await windowHandle.evaluate((win) => win.close())
  await windowHandle.dispose()
  const shell = await d.app.browserWindow(d.page)
  await shell.evaluate((w) => w.focus())
  await expect.poll(() => shell.evaluate((w) => w.isFocused())).toBe(true)
  await shell.dispose()
  for (const keys of [[primary, 'alt'], [primary]] as Electron.KeyboardInputEvent['modifiers'][]) {
    await d.guestKey('L', keys)
    const bar = d.page.locator('.command').getByRole('combobox', { name: 'Developer URL' })
    await expect(bar).toBeFocused()
    await bar.press('Escape')
    await expect(bar).toHaveCount(0)
  }
})
