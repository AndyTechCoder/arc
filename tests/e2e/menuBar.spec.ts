import { createWorkspace, newSpace } from '../../src/shared/workspace'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { buildFixture, editorArrows } from './macFixture'
import { addStudioProfile } from './studio'
import { applicationAction as menu, focusNativeWindow } from './nativeMenu'

const item = (d: Desktop, id: string) =>
  d.app.evaluate(({ Menu }, id) => {
    const item = Menu.getApplicationMenu()!.getMenuItemById(id)!
    return {
      enabled: item.enabled,
      checked: item.checked,
      visible: item.visible,
      label: item.label,
      accelerator: item.accelerator,
    }
  }, id)
const labels = (d: Desktop, name: string) =>
  d.app.evaluate(({ Menu }, name) => {
    const group = Menu.getApplicationMenu()!.items.find((item) => item.label === name)!
    return group
      .submenu!.items.filter((item) => item.visible)
      .map((item) => (item.type === 'separator' ? '|' : item.label))
  }, name)

const spaceRows = (d: Desktop) =>
  d.app.evaluate(({ Menu }) => {
    const group = Menu.getApplicationMenu()!.items.find((item) => item.label === 'Spaces')!
    return group
      .submenu!.items.filter((entry) => entry.id?.startsWith('space:'))
      .map((entry) => ({
        label: entry.label,
        checked: entry.checked,
        key: entry.accelerator ?? null,
        icon: !!entry.icon && typeof entry.icon !== 'string' && !entry.icon.isEmpty(),
      }))
  })

test('the Spaces menu lists actual Spaces after the first nine and follows rename, order and custom keys', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const personal = data.spaces[0]
  personal.icon = 'symbol:square'
  personal.name = 'Home'.repeat(7)
  const profile = data.profiles[0].id
  for (let i = 3; i <= 10; i++)
    data.spaces.push(newSpace('Desk ' + i, profile, undefined, 'symbol:grid'))
  data.settings.shortcuts = { 'space:2': '', 'space:4': 'Mod+Alt+Shift+Y' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const title = p.locator('.space-name').first()
  await expect(title).toHaveText(personal.name)
  const rows = data.spaces.map((s, i) => ({
    label: i ? s.name : 'Home'.repeat(6) + '…',
    key:
      i === 9 || i === 1
        ? null
        : i === 3
          ? 'CommandOrControl+Alt+Shift+Y'
          : (process.platform === 'darwin' ? 'Ctrl+' : 'Alt+') + (i + 1),
    icon: i !== 1 || process.platform === 'darwin',
    checked: i === 0,
  }))
  await expect.poll(() => spaceRows(d)).toEqual(rows)
  const square = await d.app.evaluate(({ Menu }) => {
    const icon = Menu.getApplicationMenu()!.getMenuItemById('space:1')!.icon
    if (!icon || typeof icon === 'string') return
    const scale = { scaleFactor: 2 }
    const { width, height } = icon.getSize(2)
    const bytes = icon.toBitmap(scale)
    const center = 4 * (width * 2 * height + width)
    const rgb = Array.from<number>(bytes.subarray(center, center + 3)).reverse()
    return { width, height, size: bytes.length, color: '#' + Buffer.from(rgb).toString('hex') }
  })
  expect(square).toEqual({
    width: 16,
    height: 16,
    size: 32 * 32 * 4,
    color: personal.theme.accent.toLowerCase(),
  })
  const layout = [
    'New Space…',
    'Edit Theme…',
    'Rename Space',
    'Change Profile',
    '|',
    'Next Space',
    'Previous Space',
    '|',
    ...rows.map((r) => r.label),
    '|',
    'Manage Spaces…',
  ]
  expect(await labels(d, 'Spaces')).toEqual(layout)
  const fixture = process.platform === 'darwin' && buildFixture(d)
  const nativeRows = (path: string) =>
    d.app.evaluate((_e, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return JSON.parse(req(path).spaceProbe()) as Array<{
        label: string
        key: string
        control: boolean
        width: number
        height: number
        checked: boolean
      }>
    }, path)
  if (fixture) {
    const items = await nativeRows(fixture)
    expect(items.map((r) => r.label)).toEqual(layout)
    expect(items[8]).toMatchObject({ key: '1', control: true, checked: true, width: 16, height: 16 })
    expect(items[9]).toMatchObject({ key: '', checked: false, width: 16, height: 16 })
    expect(items[16]).toMatchObject({ key: '9', control: true })
    expect(items[17].key).toBe('')
  }
  await menu(d, 'space:10')
  await expect(title).toHaveText('Desk 10')
  await expect.poll(async () => (await spaceRows(d)).find((r) => r.checked)?.label).toBe('Desk 10')
  await menu(d, 'editSpace')
  const name = p.getByRole('dialog').getByRole('textbox')
  await name.fill('Projects')
  await name.press('Enter')
  await expect(title).toHaveText('Projects')
  await expect
    .poll(async () => (await spaceRows(d))[9])
    .toMatchObject({ label: 'Projects', checked: true, key: null })
  const tracked = await d.app.evaluateHandle(({ Menu }) =>
    Menu.getApplicationMenu()!.getMenuItemById('space:9')!,
  )
  const dock = p.getByLabel('Switch to Projects', { exact: true })
  await dock.press('Shift+ArrowLeft')
  await expect
    .poll(async () => (await spaceRows(d))[8])
    .toMatchObject({ label: 'Projects', checked: true, key: rows[8].key })
  // Tracking began before Projects moved into the ninth slot.
  await tracked.evaluate((item) => Reflect.apply(item.click, item, [{}, null, undefined]))
  await tracked.dispose()
  await expect(title).toHaveText('Desk 9')
  await expect.poll(async () => (await spaceRows(d))[9].checked).toBe(true)
  if (fixture) {
    const items = await nativeRows(fixture)
    expect(items[16]).toMatchObject({ label: 'Projects', checked: false })
    expect(items[17]).toMatchObject({ label: 'Desk 9', checked: true })
  }
  await menu(d, 'nextSpace')
  await expect(title).toHaveText(personal.name)
  await menu(d, 'previousSpace')
  await expect(title).toHaveText('Desk 9')
})

test('Space checks follow each window and private windows never list regular Spaces', async ({
  desktop: d,
}) => {
  await d.skip()
  const focused = async () => (await spaceRows(d)).filter((r) => r.checked).map((r) => r.label)
  const focus = async (page: typeof d.page) => {
    const target = await page.evaluate(
      async () => (await window.arc.request('bootstrap', undefined)).windowId,
    )
    await focusNativeWindow(d, page)
    // w.focus() may return before the incoming native focus event. Issue
    // menu clicks only once Electron can route them to the new window.
    await expect
      .poll(() => d.app.evaluate(({ BaseWindow }) => BaseWindow.getFocusedWindow()?.id))
      .toBe(target)
  }
  const openWindow = async (id: string) => {
    const next = d.app.waitForEvent('window')
    await menu(d, id)
    const page = await next
    await expect(page.locator('.command input')).toBeVisible()
    await focus(page)
    return page
  }
  await expect.poll(focused).toEqual(['Personal'])
  const second = await openWindow('newWindow')
  await menu(d, 'space:2')
  await expect.poll(focused).toEqual(['Work'])
  await focus(d.page)
  await expect.poll(focused).toEqual(['Personal'])
  const other = await openWindow('incognito')
  await expect.poll(() => spaceRows(d)).toEqual([])
  expect(await labels(d, 'Spaces')).not.toContain('Personal')
  await focus(second)
  await expect.poll(focused).toEqual(['Work'])
  await focus(other)
  await expect.poll(() => spaceRows(d)).toEqual([])
  await focus(d.page)
  await expect.poll(focused).toEqual(['Personal'])
})

test('File and Tabs match the visible Mac sections and follow pin, Peek and empty Space transitions', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect
    .poll(() => labels(d, 'File'))
    .toEqual([
      'New Tab…',
      'New Window',
      'Blank Window',
      'New Incognito Window',
      'New Little Arc Window',
      'Restore Last Closed Tab',
      '|',
      'Open Command Bar',
      '|',
      'New Profile',
      'New Easel',
      '|',
      'Close Window',
      'Close Tab',
      '|',
      'Share…',
      'Capture…',
      'Capture Full Page',
      'Capture in Portrait Mode',
      'Save Page As',
      'Print',
    ])
  expect(await labels(d, 'Tabs')).toEqual([
    'New Tab…',
    'Pin Tab',
    'New Folder…',
    '|',
    'Next Tab',
    'Previous Tab',
    'Reveal Tab in Sidebar',
    '|',
    'Clear Today',
    'Reset all tabs in this Space',
  ])
  expect(await item(d, 'share')).toMatchObject({ enabled: true })
  const folder = await item(d, 'newFolder')
  expect(folder.enabled).toBe(true)
  expect(folder.accelerator || '').toBe(
    process.platform === 'darwin' ? '' : 'CommandOrControl+Alt+Shift+N',
  )
  await menu(d, 'pin')
  await expect.poll(() => item(d, 'pin')).toMatchObject({ label: 'Unpin Tab' })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await expect
    .poll(() => item(d, 'moveHere'))
    .toMatchObject({ visible: true, enabled: true, label: 'Open in Personal' })
  await menu(d, 'moveHere')
  await expect(d.page.locator('.page-frame.peek')).toHaveCount(0)
  await expect.poll(() => item(d, 'moveHere')).toMatchObject({ visible: false })
  await d.guestKey('Right', [primary, 'alt'])
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await expect.poll(() => item(d, 'close')).toMatchObject({ visible: false })
  await expect.poll(() => item(d, 'share')).toMatchObject({ enabled: true })
  await menu(d, 'share')
  for (const id of ['print', 'find', 'pin', 'reveal', 'clearToday', 'resetSpace', 'capture'])
    expect(await item(d, id)).toMatchObject({ enabled: false })
})

test('Stay On Top and the checked Appearance follow the focused native window', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await menu(d, 'stayOnTop')
  const first = await d.app.browserWindow(d.page)
  await expect.poll(() => first.evaluate((w) => w.isAlwaysOnTop())).toBe(true)
  await expect.poll(() => item(d, 'stayOnTop')).toMatchObject({ checked: true })
  const next = d.app.waitForEvent('window')
  await menu(d, 'newWindow')
  const second = await next
  await expect(second.locator('.command')).toBeVisible()
  await expect.poll(() => item(d, 'stayOnTop')).toMatchObject({ checked: false })
  await second.keyboard.press('Escape')
  await menu(d, 'dark')
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
  await expect.poll(() => item(d, 'dark')).toMatchObject({ checked: true })
  const isDark = () => d.guest('matchMedia("(prefers-color-scheme:dark)").matches')
  await expect.poll(isDark).toBe(true)
  await first.evaluate((w) => w.focus())
  await expect.poll(() => first.evaluate((w) => w.isFocused())).toBe(true)
  const firstId = await first.evaluate((w) => w.id)
  await expect
    .poll(() => d.app.evaluate(({ BaseWindow }) => BaseWindow.getFocusedWindow()?.id))
    .toBe(firstId)
  await expect.poll(() => item(d, 'stayOnTop')).toMatchObject({ checked: true })
  expect(await item(d, 'dark')).toMatchObject({ checked: true })
  await menu(d, 'stayOnTop')
  await expect.poll(() => first.evaluate((w) => w.isAlwaysOnTop())).toBe(false)
  await menu(d, 'light')
  await expect.poll(isDark).toBe(false)
  await expect.poll(() => item(d, 'light')).toMatchObject({ checked: true })
  expect(await item(d, 'dark')).toMatchObject({ checked: false })
  await first.dispose()
  await d.restart()
  await d.ready('Hotel de Russie')
  expect(await isDark()).toBe(false)
  expect(await d.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('light')
  await menu(d, 'auto')
  await expect.poll(() => d.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('system')
  await expect.poll(() => item(d, 'auto')).toMatchObject({ checked: true })
})

test('troubleshooting opens only the app data location and copies version info without the profile path or the current address', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const read = () =>
    d.app.evaluate(
      () => (globalThis as typeof globalThis & { trace: { path: string; text: string } }).trace,
    )
  await d.app.evaluate(({ shell, clipboard }) => {
    const trace = ((globalThis as typeof globalThis & { trace: { path: string; text: string } }).trace =
      { path: '', text: '' })
    shell.openPath = async (path) => {
      trace.path = path
      return ''
    }
    clipboard.writeText = async (text) => {
      trace.text = text
    }
  })
  await menu(d, 'revealData')
  await expect.poll(async () => (await read()).path).toBe(d.profile)
  await menu(d, 'copyInfo')
  await expect.poll(async () => (await read()).text).toMatch(/Arc Rebuilt .*\nChromium .*\nElectron /)
  expect((await read()).text).not.toContain(d.profile)
  expect((await read()).text).not.toContain(d.url)
  const opened = d.app.waitForEvent('window')
  await menu(d, 'taskManager')
  const tasks = await opened
  await expect(tasks.getByRole('grid')).toContainText('Hotel de Russie')
  await expect(tasks).toHaveTitle('Task Manager')
  await expect(d.page.locator('.side-row.current')).toContainText('Hotel de Russie')
  await tasks.close()
})

test('the Arc menu exports every Space in one Markdown file directly after Import', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const names = await d.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items[0].submenu!.items.map((item) => item.id),
  )
  const start = names.indexOf('import')
  expect(start).toBeGreaterThan(-1)
  expect((await item(d, 'settings')).label).toBe('Settings…')
  expect((await item(d, 'shareArc')).label).toBe('Share Arc')
  expect((await item(d, 'defaultBrowser')).label).toBe('Set as Default Browser')
  expect(names.indexOf('defaultBrowser')).toBe(start - 3)
  expect((await item(d, 'switchArc')).label).toBe('Switch from Arc…')
  expect(names.slice(start - 1, start + 3)).toEqual(['switchArc', 'import', 'export', 'checkUpdates'])
  expect((await item(d, 'export')).label).toBe('Export Data…')
  const file = join(d.profile, 'Arc Data Export.md')
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async (_win, options?: Electron.SaveDialogOptions) =>
      options?.defaultPath === 'Arc Data Export.md'
        ? { canceled: false, filePath: file }
        : { canceled: true, filePath: '' }
  }, file)
  await menu(d, 'export')
  const snapshot = await d.snapshot()
  const saved = () => readFile(file, 'utf8').catch(() => '')
  await expect.poll(saved).toContain(d.url)
  for (const space of snapshot.spaces) expect(await saved()).toContain('# ' + space.name)
  expect(d.app.windows().filter((w) => w.url().startsWith('file:'))).toHaveLength(1)
})

test('spell check follows More Settings and re-enables a live page opened while disabled', async ({
  desktop: d,
}) => {
  const spell = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((wc) => wc.getURL() === url)
          ?.session.isSpellCheckerEnabled(),
      d.url,
    )
  const settings = async () => {
    await d.open('arc://settings/languages')
    return d.page.getByRole('switch', { name: /Check for spelling errors/ })
  }
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(spell).toBe(true)
  const before = await settings()
  await expect(before).toBeChecked()
  await before.click()
  await expect.poll(spell).toBe(false)
  if (process.platform === 'darwin')
    await expect.poll(() => item(d, 'spellcheck')).toMatchObject({ checked: false })
  await menu(d, 'close')
  await d.ready('Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(spell).toBe(false)
  if (process.platform === 'darwin') {
    await menu(d, 'spellcheck')
    await expect.poll(() => item(d, 'spellcheck')).toMatchObject({ checked: true })
    await expect(await settings()).toBeChecked()
  } else {
    const after = await settings()
    await expect(after).not.toBeChecked()
    await after.click()
  }
  await expect.poll(spell).toBe(true)
  await expect.poll(async () => (await d.snapshot()).settings.spellcheck).toBe(true)
})

if (process.platform === 'darwin') {
  test('native Edit submenus honor the focused field, selection, undo and password exclusion', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    expect((await labels(d, 'Edit')).slice(-6)).toEqual([
      'Find',
      'Spelling and Grammar',
      'Substitutions',
      'Transformations',
      'Speech',
      'Format',
    ])
    const field = await d.guest<{ x: number; y: number }>(
      'document.querySelector("input").getBoundingClientRect().toJSON()',
    )
    const arrow = await editorArrows(d, { x: field.x + 12, y: field.y + 12 })
    const path = buildFixture(d)
    const probe = (perform = false, row = 0) =>
      d.app.evaluate(
        (_electron, { path, perform, row }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          return JSON.parse(req(path).editProbe(perform, row)) as {
            state: number
            start: number
            length: number
            responder: string
            target: string
            hasServicesItem: boolean
            hasServicesChild: boolean
            attached: boolean
            hasRegisteredMenu: boolean
            services: boolean
            registered: boolean
            heart: string
            command: boolean
          }
        },
        { path, perform, row },
      )
    await expect
      .poll(() => d.guest('document.hasFocus() && document.activeElement.tagName'))
      .toBe('INPUT')
    await expect
      .poll(() => probe())
      .toMatchObject({
        hasServicesItem: true,
        hasServicesChild: true,
        attached: true,
        hasRegisteredMenu: true,
        services: true,
        registered: true,
        heart: '♡',
        command: true,
      })
    const read = () => d.guest('document.querySelector("input").value')
    async function transform(row: number, expected: string) {
      await arrow(false)
      await expect
        .poll(() =>
          d.guest(
            'document.activeElement.selectionStart===0 && document.activeElement.selectionEnd===0',
          ),
        )
        .toBe(true)
      await d.app.evaluate((_electron, path) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        for (let i = 0; i < 4; i++) req(path).editorArrow(true, true)
      }, path)
      await expect
        .poll(() =>
          d.guest('[document.activeElement.selectionStart, document.activeElement.selectionEnd]'),
        )
        .toEqual([0, 4])
      await expect
        .poll(() => probe(false, row), {
          message: 'AppKit sees the selected range in the key window before dispatch',
        })
        .toMatchObject({ state: 1, length: 4 })
      expect(await probe(true, row)).toMatchObject({ state: 1, length: 4 })
      await expect.poll(read).toBe(expected)
    }
    await transform(0, 'TESTing')
    await d.guest('document.execCommand("undo")')
    await expect.poll(read).toBe('Testing')
    await transform(1, 'testing')
    await transform(2, 'Testing')
    await d.guest(`(() => {
      const field = document.querySelector("input")
      field.blur()
      field.type = "password"
      field.focus()
      field.select()
      return true
    })()`)
    await expect.poll(() => probe()).toMatchObject({ state: 0 })
    expect(await probe(true)).toMatchObject({ state: 0 })
    expect(await read()).toBe('Testing')
  })
}

test('Switch from Arc follows the key window when activation precedes the native focus read', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = await d.app.browserWindow(d.page)
  const id = await main.evaluate((w) => w.id)
  await main.dispose()
  const [prefs] = await Promise.all([d.app.waitForEvent('window'), menu(d, 'settings')])
  await prefs.locator('.member-print canvas').waitFor()
  await focusNativeWindow(d, prefs)
  await expect.poll(() => item(d, 'switchArc')).toMatchObject({ visible: true, enabled: false })
  await d.app.evaluate(({ BaseWindow, app }, id) => {
    const win = BaseWindow.fromId(id)!
    app.focus({ steal: true })
    // Deliver the real focus event, with isFocused() lagging for its
    // duration. The visibility, membership and enabled states of menu
    // items remain entirely under the application's control.
    win.prependOnceListener('focus', () => {
      const prior = Object.getOwnPropertyDescriptor(win, 'isFocused')
      Object.defineProperty(win, 'isFocused', { configurable: true, value: () => false })
      setImmediate(() => {
        if (prior) Object.defineProperty(win, 'isFocused', prior)
        else Reflect.deleteProperty(win, 'isFocused')
      })
    })
    win.show()
    win.focus()
  }, id)
  await expect.poll(() => d.app.evaluate(({ BaseWindow }) => BaseWindow.getFocusedWindow()?.id)).toBe(id)
  await expect.poll(() => item(d, 'switchArc')).toMatchObject({ visible: true, enabled: true })
  await menu(d, 'switchArc')
  await expect(d.page.getByRole('dialog', { name: 'Switch from Arc' })).toBeVisible()
  await expect(prefs.getByRole('dialog', { name: 'Switch from Arc' })).toHaveCount(0)
})

test('Library and Developer menu verbs track the visible pane and site', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const label = (id: string) => expect.poll(async () => (await item(d, id)).label)
  const dev = (await item(d, 'devMode')).label
  expect(dev).toMatch(/^Turn (on|off) Developer Mode for this site$/)
  await menu(d, 'devMode')
  await label('devMode').toBe(
    'Turn ' + (dev.startsWith('Turn on') ? 'off' : 'on') + ' Developer Mode for this site',
  )
  await menu(d, 'devMode')
  await label('devMode').toBe(dev)
  expect(await labels(d, 'View')).not.toContain('Picture in Picture')
  expect(await labels(d, 'Extensions')).toContain('Picture in Picture')
  await label('library').toBe('Open Library')
  for (const [id, title] of [
    ['downloads', 'Downloads'],
    ['documents', 'Easels & Notes'],
    ['media', 'Media'],
    ['boosts', 'Boosts'],
    ['archive', 'Archive'],
  ]) {
    await label(id).toBe('View ' + title + '…')
    await menu(d, id)
    await label(id).toBe('Hide ' + title)
    await label('library').toBe('Close Library')
  }
  await label('downloads').toBe('View Downloads…')
  await menu(d, 'library')
  await label('library').toBe('Open Library')
  await menu(d, 'library')
  await label('archive').toBe('Hide Archive')
  await menu(d, 'archive')
  await label('library').toBe('Open Library')
})

test('spell check follows the focused Profile and leaves a second live page unchanged', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const spelling = () =>
    d.app.evaluate(({ webContents }, url) => {
      const guests = webContents.getAllWebContents()
      return [url, url + 'fr'].map((address) =>
        guests.find((g) => g.getURL() === address)?.session.isSpellCheckerEnabled(),
      )
    }, d.url)
  const switchTo = (name: string) => p.getByLabel('Switch to ' + name, { exact: true }).click()
  const checkMenu = async (value: boolean) => {
    if (process.platform === 'darwin')
      await expect.poll(() => item(d, 'spellcheck')).toMatchObject({ checked: value })
  }
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value = "first profile draft"')
  await switchTo('Work')
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await expect.poll(spelling).toEqual([true, true])
  await d.open('arc://settings/languages')
  const toggle = p.getByRole('switch', { name: /Check for spelling errors/ })
  await toggle.click()
  await expect.poll(spelling).toEqual([true, false])
  await checkMenu(false)
  await switchTo('Personal')
  await d.ready('Hotel de Russie')
  await checkMenu(true)
  expect(await d.guest('document.querySelector("input").value')).toBe('first profile draft')
  await switchTo('Work')
  await expect(toggle).not.toBeChecked()
  await checkMenu(false)
  if (process.platform === 'darwin') {
    await menu(d, 'spellcheck')
    await expect.poll(spelling).toEqual([true, true])
    await expect(toggle).toBeChecked()
    await menu(d, 'spellcheck')
  }
  await expect.poll(spelling).toEqual([true, false])
  expect((await d.snapshot()).profiles.map((p) => p.spellcheck ?? true)).toEqual([true, false])
})
