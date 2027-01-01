import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, mod, type Desktop } from './browser'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { addStudioProfile } from './studio'
import { execFileSync } from 'node:child_process'
import { createWorkspace } from '../../src/shared/workspace'
import { buildFixture } from './macFixture'
import { desktopKey } from './desktopKey'
import { virtualDisplay } from './windowCapture'

const description =
  'For short trips, long weekends and your next adventure. Save a place and revisit your favorite destinations in the Italian countryside.'
async function fixture(d: Desktop, name: string) {
  const dir = join(d.profile, name)
  await mkdir(dir)
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0.2',
    description,
    action: { default_popup: 'popup.html' },
    options_ui: { page: 'options.html', open_in_tab: false },
    permissions: ['storage', 'activeTab'],
    ...(name === 'Journal' && { optional_permissions: ['nativeMessaging'] }),
    host_permissions: ['https://*.example/*'],
    content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['marker.js'] }],
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(join(dir, 'popup.html'), '<h1>' + name + '</h1>')
  await writeFile(join(dir, 'options.html'), '<h1>Options for ' + name + '</h1>')
  await writeFile(join(dir, 'marker.js'), "document.body.dataset.travel='active'")
  return { dir, manifest }
}

async function choose(d: Desktop, paths: string[]) {
  await d.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, paths)
}
async function add(d: Desktop, names: string[]) {
  const items = await Promise.all(names.map((name) => fixture(d, name)))
  await choose(
    d,
    items.map((item) => item.dir),
  )
  const profileId = (await d.snapshot()).profiles[0].id
  const loaded = await d.page.evaluate(
    async ({ profileId, count }) => {
      for (let i = 0; i < count; i++) await window.arc.request('extensions', { profileId, op: 'add' })
      return window.arc.request('extensions', { profileId, op: 'list', manager: true })
    },
    { profileId, count: names.length },
  )
  expect(loaded.map((item) => item.name)).toEqual([...names].sort())
  return { items, loaded, profileId }
}

test('the Chromium Extensions manager fits its pane, searches locally and opens a routed detail page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://extensions')
  const web = p.locator('.web-extensions')
  await expect(web).toHaveAttribute('data-compact', 'true')
  await expect(web.getByRole('status')).toContainText('Find extensions and themes')
  await d.snap(info.outputPath('extensions-empty.png'))
  const { loaded } = await add(d, ['Travel Marker', 'Notebook', 'Postcards'])
  const cards = web.getByRole('article')
  await expect(cards).toHaveCount(3)
  const origin = (await web.boundingBox())!
  expect(await cards.first().boundingBox()).toMatchObject({ x: origin.x + 193, width: 400, height: 160 })
  expect((await cards.first().boundingBox())!.y - origin.y).toBeCloseTo(145.015625, 1)
  const head = web.getByRole('heading', { name: 'Notebook' })
  expect((await head.boundingBox())!.x - origin.x).toBe(285)
  await d.snap(info.outputPath('extensions-compact.png'))
  for (const [width, columns, compact] of [
    [931, 1, true],
    [932, 2, true],
    [1000, 2, true],
    [1001, 1, false],
    [1187, 1, false],
    [1188, 2, false],
    [1649, 2, false],
    [1650, 3, false],
  ] as const) {
    await web.evaluate((el, w) => {
      el.style.width = w + 'px'
      el.style.flexShrink = '0'
    }, width)
    await expect(web).toHaveAttribute('data-compact', String(compact))
    await expect
      .poll(() =>
        cards.evaluateAll((els) => new Set(els.map((el) => el.getBoundingClientRect().x)).size),
      )
      .toBe(columns)
  }
  await web.evaluate((el) => {
    el.style.removeProperty('width')
    el.style.removeProperty('flex-shrink')
  })
  await expect(web).toHaveAttribute('data-compact', 'true')
  await p.keyboard.press(mod + '+f')
  const input = web.getByRole('searchbox')
  await expect(input).toBeFocused()
  await input.fill('Travel')
  await expect(cards).toHaveCount(1)
  await d.snap(info.outputPath('extensions-search.png'))
  await input.fill('none here')
  await expect(web.getByText('No search results found')).toBeVisible()
  await input.press('Escape')
  await expect(cards).toHaveCount(3)
  const dev = web.getByRole('switch', { name: 'Developer mode' })
  const track = (await dev.locator('.ws-switch').boundingBox())!
  await p.mouse.move(track.x + 8, track.y + 8)
  await p.mouse.down()
  await p.mouse.move(track.x + 19, track.y + 8)
  await expect(dev).toBeChecked()
  await p.mouse.up()
  await expect(dev).toBeChecked()
  await expect(web.locator('.ex-dev')).toHaveCSS('height', '58px')
  await expect(cards.first()).toContainText(loaded[0].id)
  expect(await cards.first().boundingBox()).toMatchObject({ height: 208 })
  await d.snap(info.outputPath('extensions-dev.png'))
  await cards.first().getByRole('button', { name: 'Details' }).click()
  await expect(web).toHaveAttribute('data-view', loaded[0].id)
  await expect(web.getByText('< 1 MB')).toBeVisible()
  await expect(web.getByText('https://*.example/*')).toHaveCount(1)
  await expect(web.getByText('http://127.0.0.1/*')).toHaveCount(1)
  await d.snap(info.outputPath('extensions-details.png'))
  const toggle = web.getByRole('switch', { name: 'Pin to toolbar' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions)
    .toEqual([loaded[0].id])
  const next = d.app.waitForEvent('window')
  await web.getByRole('button', { name: 'Extension options' }).click()
  const options = await next
  await expect(options.locator('h1')).toHaveText('Options for Notebook')
  await options.close()
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect(cards).toHaveCount(3)
  await p.getByRole('button', { name: 'Forward', exact: true }).first().click()
  await expect(web).toHaveAttribute('data-view', loaded[0].id)
  await web.getByLabel('Back to extensions').click()
  await expect(cards).toHaveCount(3)
  await dev.click()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(web).toHaveAttribute('data-dark', 'true')
  await expect(web.locator('.ex-dev')).toHaveCSS('height', '0px')
  await d.snap(info.outputPath('extensions-dark.png'))
  await d.open()
  await d.ready('Hotel de Russie')
  await expect(p.locator('.sidebar .extension-pin')).toHaveCount(1)
  await expect(p.locator('.sidebar .extension-pin')).toHaveAttribute('aria-label', 'Notebook')
})

test('an action shortcut is owned by the Profile, invokes the real extension and clears on uninstall', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { loaded } = await add(d, ['Travel Marker', 'Notebook'])
  const p = d.page
  await d.open('arc://extensions')
  const web = p.locator('.web-extensions')
  await web.getByRole('button', { name: 'Main menu' }).click()
  await expect(web.locator('.ws-drawer')).toBeVisible()
  await d.snap(info.outputPath('extensions-drawer.png'))
  await web.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(web).toHaveAttribute('data-view', 'shortcuts')
  await d.snap(info.outputPath('extensions-shortcuts.png'))
  const field = web.getByLabel('Shortcut for Notebook')
  const action = 'extension:' + loaded[0].id
  const native = () =>
    d.app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator, action)
  await field.focus()
  await expect(field).toHaveValue('Type a shortcut')
  await field.press(mod + '+l')
  await expect(web.getByRole('alert')).toHaveText(/browser/)
  await expect(p.locator('.command')).toHaveCount(0)
  await field.press(mod + '+Shift+8')
  await expect.poll(native).toBe('CommandOrControl+Shift+8')
  await web.getByLabel('Shortcut for Travel Marker').press(mod + '+Shift+8')
  await expect(web.getByRole('alert')).toHaveText(/Another extension/)
  await p.keyboard.press('Escape')
  const next = d.app.waitForEvent('window')
  await applicationAction(d, action)
  const popup = await next
  await expect(popup.locator('h1')).toHaveText('Notebook')
  await popup.close()
  await d.restart()
  await expect.poll(native).toBe('CommandOrControl+Shift+8')
  await d.open('arc://extensions')
  await d.page.getByLabel('Remove Notebook').click()
  await d.page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(d.page.locator('.extension-row')).toHaveCount(1)
  await expect.poll(native).toBeFalsy()
  expect((await d.snapshot()).profiles[0].extensionShortcuts).toEqual({})
})

test('Pack extension uses native file choices, creates separate CRX and PEM files and refuses arbitrary references', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const { dir } = await fixture(d, 'Travel')
  const out = join(d.profile, 'Travel.crx')
  await choose(d, [dir])
  await d.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, out)
  await d.open('arc://extensions')
  await p.getByRole('switch', { name: 'Developer mode' }).click()
  await p.getByRole('button', { name: 'Pack extension' }).click()
  const box = p.getByRole('dialog')
  const pack = box.getByRole('button', { name: 'Pack extension' })
  await expect(pack).toBeDisabled()
  await d.snap(info.outputPath('extensions-pack.png'))
  await p.locator('.wh-shade').click({ position: { x: 8, y: 8 } })
  await expect(box).toBeVisible()
  await box.getByRole('button', { name: 'Browse Extension root directory' }).click()
  await expect(box.getByLabel('Extension root directory', { exact: true })).toHaveValue(dir)
  await expect(p.evaluate((root) => window.arc.request('packExtension', { root }), dir)).rejects.toThrow(
    'Select an extension folder',
  )
  await pack.click()
  await expect(box).toContainText('Extension created')
  expect((await readFile(out)).toString('ascii', 0, 4)).toBe('Cr24')
  expect((await stat(join(d.profile, 'Travel.pem'))).size).toBeGreaterThan(1024)
  await box.getByRole('button', { name: 'OK' }).click()
  await expect(box).toHaveCount(0)
})

test('pin new actions, retry an invalid unpacked extension and preserve local files through removal', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const { loaded } = await add(d, ['Notebook'])
  await d.open('arc://extensions')
  const web = p.locator('.web-extensions')
  const auto = web.getByRole('switch', { name: 'Pin new extensions to Toolbar' })
  await expect(auto).toHaveAttribute('aria-checked', 'false')
  await auto.click()
  const { dir, manifest } = await fixture(d, 'Travel Marker')
  const path = join(dir, 'manifest.json')
  await choose(d, [dir])
  await web.getByRole('switch', { name: 'Developer mode' }).click()
  await web.getByRole('button', { name: 'Load unpacked' }).click()
  const row = web.getByRole('article', { name: 'Travel Marker' })
  await expect(row).toBeVisible()
  const pins = async () => (await d.snapshot()).profiles[0].pinnedExtensions
  await expect.poll(pins).toHaveLength(1)
  const pinned = (await pins())![0]
  expect(pinned).not.toBe(loaded[0].id)
  await web.getByRole('button', { name: 'Main menu' }).click()
  await web.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await web.getByLabel('Shortcut for Travel Marker').press(mod + '+Shift+8')
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].extensionShortcuts?.[pinned])
    .toBe('Mod+Shift+8')
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await writeFile(path, JSON.stringify({ ...manifest, version: '2.1.0' }))
  await row.getByLabel('Reload', { exact: true }).click()
  await expect(row).toContainText('2.1.0')
  await writeFile(path, '{}')
  await row.getByLabel('Reload', { exact: true }).click()
  await expect(web.getByRole('alert')).toContainText('Unable to reload')
  const toggle = row.getByRole('switch')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await pins()).toEqual([pinned])
  await writeFile(path, JSON.stringify({ ...manifest, version: '3.0.1' }))
  await toggle.click()
  await expect(row).toContainText('3.0.1')
  await expect(web.getByRole('alert')).toHaveCount(0)
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.travel')).toBe('active')
  expect(await pins()).toEqual([pinned])
  expect((await d.snapshot()).profiles[0].extensionShortcuts?.[pinned]).toBe('Mod+Shift+8')
  await d.open('arc://extensions')
  await d.page.getByLabel('Remove Travel Marker').click()
  await d.page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await expect.poll(pins).toEqual([])
  expect(JSON.parse(await readFile(path, 'utf8')).version).toBe('3.0.1')
})

test('an extension action menu dispatches its own nested command and opens permissions on the right item', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const { dir, manifest } = await fixture(d, 'Travel')
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      ...manifest,
      permissions: ['tabs', 'contextMenus', 'storage'],
      commands: {
        'save-location': { description: 'Save a place', suggested_key: { default: 'Ctrl+Shift+9' } },
      },
    }),
  )
  await writeFile(join(dir, 'options.html'), '<h1>Listening</h1><script src="menu.js"></script>')
  await writeFile(
    join(dir, 'menu.js'),
    `
    chrome.commands.onCommand.addListener((name,tab)=>{
      document.querySelector('h1').textContent=name+' '+tab.url
    })
    chrome.commands.getAll().then(commands=>document.body.dataset.binding=commands.find(c=>c.name==='save-location')?.shortcut)
    chrome.contextMenus.onClicked.addListener((info,tab)=>{
      document.querySelector('h1').textContent=info.menuItemId+' '+tab.url
    })
    chrome.contextMenus.create({id:'book',title:'Save',type:'normal',contexts:['action']})
    chrome.contextMenus.create({id:'place',parentId:'book',title:'Save Place',contexts:['action']})
    document.title='Listening'
  `,
  )
  await choose(d, [dir])
  const profileId = (await d.snapshot()).profiles[0].id
  const [item] = await p.evaluate(
    (profileId) => window.arc.request('extensions', { op: 'add', profileId }),
    profileId,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const address = p.locator('.sidebar .address')
  await address.hover()
  await address.locator('.site-trigger').click()
  const tile = p.locator('.site-ext')
  await pick(d, tile.getByRole('button', { name: 'Travel', exact: true }), ['Pin'])
  await expect(tile.locator('.pin-ext')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await address.hover()
  const pin = address.locator('.extension-pin')
  const next = d.app.waitForEvent('window')
  await pick(d, pin, ['Options'])
  const options = await next
  await expect(options).toHaveTitle('Listening')
  await focusNativeWindow(d, p)
  await address.hover()
  await pick(d, pin, ['Save', 'Save Place'])
  await expect(options.locator('h1')).toHaveText('place ' + d.url)
  await expect(options.locator('body')).toHaveAttribute(
    'data-binding',
    process.platform === 'darwin' ? '⇧⌘9' : 'Ctrl+Shift+9',
  )
  const key = 'extension-command:' + item.id + ':save-location'
  const native = () =>
    d.app.evaluate(({ Menu }, key) => Menu.getApplicationMenu()?.getMenuItemById(key)?.accelerator, key)
  await expect.poll(native).toBe('CommandOrControl+Shift+9')
  await d.app.evaluate(({ Menu, BaseWindow }, key) => {
    const row = Menu.getApplicationMenu()!.getMenuItemById(key)!
    const win = BaseWindow.getFocusedWindow() as Electron.BrowserWindow | null
    Reflect.apply(row.click, row, [{}, win, win?.webContents])
  }, key)
  await expect(options.locator('h1')).toHaveText('save-location ' + d.url)
  await options.close()
  await address.hover()
  await pick(d, pin, ['View Web Permissions'])
  const web = p.locator('.web-extensions')
  await expect(web).toHaveAttribute('data-view', item.id)
  await expect(web.getByRole('heading', { name: 'Permissions', exact: true })).toBeInViewport()
  await expect(web.getByText('http://127.0.0.1/*')).toBeInViewport()
  await expect(web.locator('.ex-details')).toContainText('Travel')
  const snapshot = await d.snapshot()
  expect(snapshot.items[snapshot.spaces[0].today[0]]).toMatchObject({
    kind: 'tab',
    pages: [{ url: 'arc://extensions/?id=' + item.id + '#permissions' }],
  })
  await web.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  const action = web.getByLabel('Shortcut for Travel', { exact: true })
  await action.press(mod + '+Shift+9')
  await expect(web.getByRole('alert')).toHaveText(/Another extension/)
  await p.keyboard.press('Escape')
  await web.getByLabel('Shortcut for Travel Save a place').press(mod + '+Shift+8')
  await expect.poll(native).toBe('CommandOrControl+Shift+8')
  await web.getByLabel('Clear Travel Save a place shortcut').click()
  await expect.poll(native).toBeFalsy()
  await p.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await address.hover()
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  })
  await pick(d, pin, ['Remove from Arc'])
  await expect(pin).toHaveCount(1)
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await pick(d, pin, ['Remove from Arc'])
  await expect(pin).toHaveCount(0)
  expect(
    (await d.snapshot()).profiles[0].extensionShortcuts?.[item.id + ':save-location'],
  ).toBeUndefined()
  expect(await readFile(join(dir, 'manifest.json'), 'utf8')).toContain('Travel')
})

test('named shortcut with only a content script receives the active tab without url or title', async ({
  desktop: d,
}) => {
  await d.skip()
  const { dir, manifest } = await fixture(d, 'Shortcut')
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      ...manifest,
      action: undefined,
      permissions: ['storage'],
      commands: {
        toggle: { description: 'Toggle reading', suggested_key: { default: 'Ctrl+Shift+9' } },
      },
    }),
  )
  await writeFile(join(dir, 'options.html'), '<h1>Listening</h1><script src="keys.js"></script>')
  await writeFile(
    join(dir, 'keys.js'),
    `
    let count=0
    chrome.commands.onCommand.addListener((name,tab)=>{
      document.querySelector('h1').textContent=JSON.stringify({name,tab,count:++count})
    })
    document.title='Keyboard'
  `,
  )
  await choose(d, [dir])
  const profileId = (await d.snapshot()).profiles[0].id
  const p = d.page
  const [item] = await p.evaluate(
    (profileId) => window.arc.request('extensions', { op: 'add', profileId }),
    profileId,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const next = d.app.waitForEvent('window')
  await p.evaluate(
    ({ id, profileId }) => window.arc.request('extensions', { op: 'options', id, profileId }),
    { profileId, id: item.id },
  )
  const options = await next
  await expect(options).toHaveTitle('Keyboard')
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.focus())
  await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
  const id = await win.evaluate((w) => w.id)
  await win.dispose()
  const guestId = await p
    .locator('webview')
    .first()
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.guestKey('9', [process.platform === 'darwin' ? 'meta' : 'control', 'shift'])
  await expect(options.locator('h1')).toHaveText(
    JSON.stringify({ name: 'toggle', tab: { id: guestId, windowId: id, active: true }, count: 1 }),
    { timeout: 3000 },
  )
  await options.close()
})

test('General can keep one blocker per Profile, restore built-in protection, and leave unrelated extensions alone', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { profileId, loaded } = await add(d, ['Adblock Plus', 'Travel', 'uBlock Origin'])
  const ubo = loaded.find((x) => x.name === 'uBlock Origin')!
  const other = loaded.find((x) => x.name === 'Adblock Plus')!
  const list = () =>
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      profileId,
    )
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'General' }))
  const p = await next
  await expect(p.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true')
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) =>
    w.webContents.send('arc:notice:appearance', { dark: true, systemDark: true, accent: '#ff454d' }),
  )
  await expect(p.locator('.settings.dark-desktop.dark')).toBeVisible()
  const speed = p.getByRole('button', { name: 'Speed up Arc' })
  await expect(speed).toBeVisible()
  expect(await p.locator('.blocker-card').boundingBox()).toMatchObject({
    x: 64,
    y: 287,
    width: 556,
    height: 245,
  })
  await p.screenshot({ path: info.outputPath('blocker-card-dark.png'), animations: 'disabled' })
  await speed.click()
  const dialog = p.getByRole('dialog', { name: 'Speed up Arc by choosing one ad blocker' })
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  await dialog.getByRole('radio', { name: 'uBlock Origin' }).check()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect((await list()).filter((x) => x.disabled)).toHaveLength(0)
  await speed.click()
  await dialog.getByRole('radio', { name: 'uBlock Origin' }).check()
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect.poll(async () => (await d.snapshot()).profiles[0].useExtensionBlocker).toBe(ubo.id)
  await expect
    .poll(async () => (await list()).filter((x) => x.disabled).map((x) => x.id))
    .toEqual([other.id])
  await expect(speed).toHaveCount(0)
  await expect(p.getByRole('button', { name: 'Manage…', exact: true })).toBeVisible()
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, op: 'disable', id }),
    { profileId, id: ubo.id },
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].useExtensionBlocker).toBeUndefined()
  await expect(p.getByRole('button', { name: 'Manage…', exact: true })).toHaveCount(0)
  expect((await list()).filter((x) => !x.disabled).map((x) => x.name)).toEqual(['Travel'])
})

test('an installed non-blocker left in the saved blocker preference restores filtering without disabling the extension', async ({
  desktop: d,
}) => {
  await d.skip()
  const { loaded, profileId } = await add(d, ['JSON Formatter'])
  const id = loaded[0].id
  // Local unpacked extensions have their own ID. Exercise revalidation of
  // the saved choice separately from the store ID assertion in filterLists.
  await d.page.evaluate(async (id) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'useExtensionBlocker'], value: id }])
  }, id)
  expect((await d.snapshot()).profiles[0].useExtensionBlocker).toBe(id)
  const enabled = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { op: 'list', profileId }),
    profileId,
  )
  expect(enabled.map((ext) => ext.id)).toEqual([id])
  expect((await d.snapshot()).profiles[0].useExtensionBlocker).toBeUndefined()
})

test('Site permissions groups requests in this Profile and follows real enable changes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('chrome://extensions/sitePermissions')
  const web = p.locator('.web-extensions')
  await expect(web).toHaveAttribute('data-view', 'sitePermissions')
  await expect(web.getByRole('status')).toHaveText('No sites added')
  const { loaded } = await add(d, ['Journal', 'Postcards'])
  const list = web.locator('.ex-sites')
  await expect(list.getByRole('button', { name: /Specific sites 2 extensions/ })).toBeVisible()
  await list.getByRole('button', { name: /When you click the extension/ }).click()
  await expect(list.getByText('activeTab')).toHaveCount(2)
  await list.getByText('See extension permissions for other sites').click()
  await expect(web).toHaveAttribute('data-view', 'allSites')
  await expect(list.getByRole('button', { name: /127\.0\.0\.1 2 extensions/ })).toBeVisible()
  const domain = list.getByRole('button', { name: /example - includes subdomains/ })
  await domain.click()
  await expect(list.getByText('https://*.example/*')).toHaveCount(2)
  await d.snap(info.outputPath('extension-site-permissions.png'))
  await p.keyboard.press(mod + '+f')
  const input = web.getByRole('searchbox')
  await expect(input).toBeFocused()
  await input.fill('journal')
  await expect(domain).toContainText('1 extension')
  await expect(list.getByText('Postcards')).toHaveCount(0)
  await list.getByText('Journal').click()
  await expect(web).toHaveAttribute('data-view', loaded[0].id)
  await expect(web).toContainText('Arc Rebuilt doesn’t support native messaging')
  const enabled = web.getByRole('switch', { name: 'Enable Journal' })
  await enabled.click()
  await expect(enabled).toHaveAttribute('aria-checked', 'false')
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect(web).toHaveAttribute('data-view', 'allSites')
  await expect(domain).toContainText('1 extension')
  await domain.click()
  await expect(list.getByText('Postcards')).toBeVisible()
  await expect(list.getByText('Journal')).toHaveCount(0)
  await list.getByLabel('Back to site permissions').click()
  await expect(web).toHaveAttribute('data-view', 'sitePermissions')
  await list.getByLabel('Back to extensions').click()
  await expect(web).toHaveAttribute('data-view', 'list')
  await web.getByRole('article', { name: 'Journal' }).getByText('Details').click()
  await enabled.click()
  await expect(enabled).toHaveAttribute('aria-checked', 'true')
  await web.getByRole('button', { name: 'Site permissions', exact: true }).click()
  await expect(list.getByRole('button', { name: /Specific sites 2 extensions/ })).toBeVisible()
})

test('Speed up Arc follows active blockers, remembers a dismissal and asks again for a new combination', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url)
  await d.ready('Hotel de Russie')
  const { profileId, loaded } = await add(d, ['Travel', 'uBlock Origin Lite'])
  const chosen = loaded.find((ext) => ext.name === 'uBlock Origin Lite')!
  const banner = () => d.page.locator('.blocker-offer')
  const manage = () => banner().getByRole('button', { name: /Speed up Arc/ })
  const list = () =>
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      profileId,
    )
  await expect(manage()).toBeVisible()
  await expect(banner()).toContainText('Takes ten seconds')
  await d.snap(info.outputPath('blocker-banner.png'))
  await banner().getByRole('button', { name: 'Dismiss ad blocker suggestion' }).click()
  await expect(banner()).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).profiles[0].dismissedBlockers).toContain(chosen.id)
  await d.restart()
  expect(await list()).toHaveLength(2)
  await expect(banner()).toHaveCount(0)
  const extra = await fixture(d, 'Adblock Plus')
  await choose(d, [extra.dir])
  await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'add' }),
    profileId,
  )
  await manage().click()
  const dialog = d.page.getByRole('dialog', { name: /Speed up Arc by choosing/ })
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  await expect(dialog.getByRole('radio', { name: 'Travel' })).toHaveCount(0)
  await dialog.getByRole('radio', { name: chosen.name }).check()
  await d.snap(info.outputPath('blocker-dialog.png'))
  await d.page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect((await list()).filter((e) => e.disabled)).toHaveLength(0)
  await manage().click()
  await dialog.getByRole('radio', { name: chosen.name }).check()
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(banner()).toHaveCount(0)
  expect((await list()).filter((e) => e.disabled).map((e) => e.name)).toEqual(['Adblock Plus'])
  await expect.poll(async () => (await d.snapshot()).profiles[0].useExtensionBlocker).toBe(chosen.id)
  expect((await d.snapshot()).profiles[0].dismissedBlockers).toBeUndefined()
  await d.restart()
  expect((await list()).filter((e) => e.disabled).map((e) => e.name)).toEqual(['Adblock Plus'])
  await expect(banner()).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].useExtensionBlocker).toBe(chosen.id)
})

test('blocker choices wait for the last Profile and preflight a change from another window', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const { profileId } = await add(d, ['Adblock Plus', 'Travel'])
  const studio = (await d.snapshot()).profiles[1].id
  const adguard = await fixture(d, 'AdGuard AdBlocker')
  const later = await fixture(d, 'Privacy Badger')
  await choose(d, [adguard.dir, later.dir])
  const install = () =>
    d.page.evaluate((profileId) => window.arc.request('extensions', { profileId, op: 'add' }), studio)
  const list = (profileId: string) =>
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      profileId,
    )
  await install()
  const original = (await list(studio))[0]
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'General' }))
  const p = await next
  const manage = p.getByRole('button', { name: 'Speed up Arc' })
  const dialog = p.getByRole('dialog', { name: /Speed up Arc/ })
  const first = async () => {
    await manage.click()
    await expect(dialog.getByRole('group')).toHaveAccessibleName('Default · 1 of 2')
    await dialog.getByRole('radio', { name: 'Arc’s Ad Blocker' }).check()
    await dialog.getByRole('button', { name: 'Next' }).click()
    await expect(dialog.getByRole('group')).toHaveAccessibleName('Studio · 2 of 2')
    await dialog.getByRole('radio', { name: 'AdGuard AdBlocker' }).check()
  }
  await first()
  await dialog.getByRole('button', { name: 'Back' }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('radio', { name: 'AdGuard AdBlocker' })).toBeChecked()
  await dialog.getByText('Cancel', { exact: true }).click()
  const untouched = async () => {
    expect((await list(profileId)).some((e) => e.disabled)).toBe(false)
    expect((await list(studio)).some((e) => e.disabled)).toBe(false)
    expect((await d.snapshot()).profiles.some((pr) => !!pr.useExtensionBlocker)).toBe(false)
  }
  await untouched()
  await first()
  await install()
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect(dialog.getByRole('alert')).toContainText('active blockers changed')
  await untouched()
  await dialog.getByText('Cancel', { exact: true }).click()
  await first()
  await expect(dialog.getByRole('radio', { name: 'Privacy Badger' })).toBeVisible()
  await p.screenshot({ path: info.outputPath('blocker-studio.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: 'Confirm' }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).profiles[1].useExtensionBlocker).toBe(original.id)
  expect((await list(profileId)).filter((e) => e.disabled).map((e) => e.name)).toEqual(['Adblock Plus'])
  expect((await list(studio)).filter((e) => e.disabled).map((e) => e.name)).toEqual(['Privacy Badger'])
  await expect(d.page.locator('.blocker-offer')).toHaveCount(0)
})

test('Reset settings checks active extensions, keeps site data by default and isolates the other Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const { profileId, loaded } = await add(d, ['Journal', 'Atlas'])
  const p = d.page
  const list = () =>
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      profileId,
    )
  const enabled = async () => (await list()).filter((e) => !e.disabled).map((e) => e.name)
  await p.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['profiles', 0, 'engine'], value: 'Bing' },
      { op: 'replace', path: ['profiles', 1, 'engine'], value: 'Brave' },
    ])
  })
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("localStorage.setItem('test-note','keep me')")
  await d.open('chrome://settings/resetProfileSettings')
  const web = p.locator('.web-settings')
  const dialog = web.getByRole('dialog', { name: 'Reset settings?' })
  const reset = dialog.getByRole('button', { name: 'Reset settings', exact: true })
  const turnOff = dialog.getByRole('checkbox', { name: /Disable extensions/ })
  const cookies = dialog.getByRole('checkbox', { name: /Delete cookies/ })
  await expect(dialog).toContainText('Disable extensions (2)')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await expect(cookies).not.toBeChecked()
  await expect(turnOff).toBeChecked()
  await d.snap(info.outputPath('reset-profile.png'))
  await p.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(web).toHaveAttribute('data-route', 'reset')
  expect(await enabled()).toEqual(['Atlas', 'Journal'])
  await expect(
    p.evaluate(
      ({ profileId, id }) =>
        window.arc.request('resetProfileSettings', {
          profileId,
          disable: [id],
          siteData: true,
        }),
      { profileId, id: loaded[0].id },
    ),
  ).rejects.toThrow('active extensions changed')
  expect((await d.snapshot()).profiles[0].engine).toEqual('Bing')
  const open = () =>
    web.getByRole('button', { name: 'Restore settings to their original defaults' }).click()
  await open()
  await turnOff.uncheck()
  await reset.click()
  await expect(dialog).toHaveCount(0)
  expect((await d.snapshot()).profiles.map((p) => p.engine)).toEqual(['Google', 'Brave'])
  expect(await enabled()).toEqual(['Atlas', 'Journal'])
  const tab = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  await tab.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("localStorage.getItem('test-note')")).toBe('keep me')
  await d.open('arc://settings/reset')
  await open()
  await expect(dialog).toContainText('Disable extensions (2)')
  await cookies.check()
  await reset.click()
  await expect(dialog).toHaveCount(0)
  expect(await enabled()).toEqual([])
  await tab.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("localStorage.getItem('test-note')")).toBe(null)
  await d.restart()
  expect((await list()).map((e) => [e.name, e.disabled])).toEqual([
    ['Atlas', true],
    ['Journal', true],
  ])
})

test('command listings from a worker and a page track shortcut edits without a menu rebuild', async ({
  desktop: d,
}) => {
  await d.skip()
  const { dir, manifest } = await fixture(d, 'Daybook')
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      ...manifest,
      background: { service_worker: 'worker.js' },
      commands: {
        save: { description: 'Save a place', suggested_key: { default: 'Ctrl+Shift+9' } },
        read: { description: 'Read the entries' },
      },
    }),
  )
  await writeFile(
    join(dir, 'worker.js'),
    `
    chrome.runtime.onMessage.addListener((_,sender,respond)=>{
      chrome.commands.getAll(commands=>respond(commands))
      return true
    })`,
  )
  await choose(d, [dir])
  const profileId = (await d.snapshot()).profiles[0].id
  const [item] = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'add' }),
    profileId,
  )
  const target = { profileId, id: item.id }
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(
    (target) => window.arc.request('extensions', { ...target, op: 'options' }),
    target,
  )
  const options = await opened
  await expect(options.getByRole('heading')).toHaveText('Options for Daybook')
  const answer = (shortcut: string) => [
    { name: '_execute_action', description: '', shortcut: '' },
    { name: 'read', description: 'Read the entries', shortcut: '' },
    { name: 'save', description: 'Save a place', shortcut },
  ]
  const commands = () =>
    options.evaluate(async () => [
      await chrome.commands.getAll(),
      await chrome.runtime.sendMessage('keys'),
    ])
  const mac = process.platform === 'darwin'
  const first = answer(mac ? '⇧⌘9' : 'Ctrl+Shift+9')
  await expect.poll(commands).toEqual([first, first])
  const listener = await d.app.browserWindow(options)
  await listener.evaluate((w) => w.hide())
  await listener.dispose()
  const owner = await d.app.browserWindow(d.page)
  await owner.evaluate((w) => w.focus())
  await expect.poll(() => owner.evaluate((w) => w.isFocused())).toBe(true)
  await owner.dispose()
  await d.open('arc://extensions/shortcuts')
  const web = d.page.locator('.web-extensions')
  await web.getByLabel('Shortcut for Daybook Save a place').press(mod + '+Shift+8')
  const edited = answer(mac ? '⇧⌘8' : 'Ctrl+Shift+8')
  await expect.poll(commands).toEqual([edited, edited])
  await web.getByLabel('Clear Daybook Save a place shortcut').click()
  await expect.poll(commands).toEqual([answer(''), answer('')])
  await options.close()
})

async function commandFixture(d: Desktop, worker = false) {
  const { dir, manifest } = await fixture(d, 'Daybook')
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      ...manifest,
      background: worker ? { service_worker: 'worker.js' } : undefined,
      commands: {
        _execute_action: { suggested_key: { default: 'Ctrl+Shift+8' } },
        save: { description: 'Save a place', suggested_key: { default: 'Ctrl+Shift+9' }, global: true },
        read: { description: 'Read the entries' },
      },
    }),
  )
  await writeFile(
    join(dir, 'worker.js'),
    `
    chrome.commands.onCommand.addListener(async (name,tab)=>{
      const tabs=await chrome.tabs.query({active:true})
      await chrome.storage.local.set({delivery:{name,attached:!!tab,readable:tabs.some(t=>!!t.url)}})
    })
    chrome.runtime.onMessage.addListener((_,sender,respond)=>{respond('ready')})
  `,
  )
  await writeFile(join(dir, 'options.html'), '<h1>Waiting</h1><script src="key.js"></script>')
  await writeFile(
    join(dir, 'key.js'),
    `
    let count=0
    chrome.commands.onCommand.addListener((name,tab)=>{
      document.querySelector('h1').textContent=JSON.stringify({name,tab,count:++count})
    })
    document.title='Ready to save'
  `,
  )
  await choose(d, [dir])
  const profileId = (await d.snapshot()).profiles[0].id
  const [item] = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { op: 'add', profileId }),
    profileId,
  )
  return { profileId, id: item.id }
}

test('global shortcut scope requires approval for a named command and never passes the active tab', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const key = 'CommandOrControl+Shift+9'
  // Only the desktop registry is a stand-in. The command goes through the
  // real Profile, extension host, and loaded extension options page.
  const desktop = await d.app.evaluateHandle(({ globalShortcut }, target) => {
    let press: (() => void) | undefined
    let busy = false
    const calls: (() => void)[] = []
    const register = globalShortcut.register.bind(globalShortcut)
    const release = globalShortcut.unregister.bind(globalShortcut)
    const held = globalShortcut.isRegistered.bind(globalShortcut)
    globalShortcut.register = (key, fn) => {
      if (key !== target) return register(key, fn)
      if (busy || press) return false
      calls.push(fn)
      press = fn
      return true
    }
    globalShortcut.unregister = (key) => {
      if (key === target) press = undefined
      else release(key)
    }
    globalShortcut.isRegistered = (key) => (key === target ? !!press || busy : held(key))
    return {
      busy: (value: boolean) => {
        busy = value
      },
      current: () => !!press,
      fire: () => press?.(),
      first: () => calls[0]?.(),
      count: () => calls.length,
    }
  }, key)
  const target = await commandFixture(d, true)
  // A reminder may already match the current key. Neither a reminder nor
  // a manifest's global flag constitutes approval on this computer.
  await p.evaluate(async (id) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      {
        op: 'add',
        path: ['profiles', 0, 'importedGlobalShortcuts'],
        value: { [id + ':save']: 'Mod+Shift+9', [id + ':read']: 'Mod+Shift+8' },
      },
    ])
  }, target.id)
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].importedGlobalShortcuts?.[target.id + ':save'])
    .toBe('Mod+Shift+9')
  const registered = () => desktop.evaluate((t) => t.current())
  expect(await registered()).toBe(false)
  const next = d.app.waitForEvent('window')
  await p.evaluate((target) => window.arc.request('extensions', { ...target, op: 'options' }), target)
  const options = await next
  await expect(options).toHaveTitle('Ready to save')
  // An AppKit child remains above its parent even after resigning key.
  // Leave the listener running without covering the shortcut controls.
  const listener = await d.app.browserWindow(options)
  await listener.evaluate((win) => win.hide())
  await listener.dispose()
  const host = await d.app.browserWindow(p)
  await host.evaluate((win) => win.focus())
  await expect.poll(() => host.evaluate((win) => win.isFocused())).toBe(true)
  await d.open('arc://extensions/shortcuts')
  const web = p.locator('.web-extensions')
  const scope = web.getByLabel('Scope of Save a place for Daybook')
  await expect(web.getByLabel('Scope of Activate the extension for Daybook')).toBeDisabled()
  await expect(web.getByLabel('Scope of Read the entries for Daybook')).toBeDisabled()
  await expect(scope).toHaveValue('in')
  const hints = web.locator('.ex-global-hint')
  await expect(hints).toHaveCount(2)
  await web.getByLabel('Use saved shortcut for Daybook Read the entries').click()
  await expect(web.getByRole('alert')).toContainText('Another extension')
  await web.getByLabel('Dismiss shortcut reminder for Daybook Read the entries').click()
  await expect(web.getByRole('alert')).toHaveCount(0)
  await expect(hints).toHaveCount(1)
  const approval = await d.app.evaluateHandle(({ dialog }) => {
    const messages: string[] = []
    dialog.showMessageBox = async (...args: unknown[]) => {
      const question = args.at(-1) as Electron.MessageBoxOptions
      messages.push(question.message)
      return { response: messages.length === 1 ? 0 : 1, checkboxChecked: false }
    }
    return messages
  })
  await scope.selectOption('global')
  await expect.poll(() => approval.evaluate((list) => list.length)).toBe(1)
  await expect(hints).toHaveCount(1)
  await expect(scope).toBeEnabled()
  await expect(scope).toHaveValue('in')
  expect(await registered()).toBe(false)
  await desktop.evaluate((t) => t.busy(true))
  await scope.selectOption('global')
  await expect(web.getByRole('alert')).toContainText('already in use')
  expect(await registered()).toBe(false)
  await desktop.evaluate((t) => t.busy(false))
  await scope.selectOption('global')
  await expect(scope).toHaveValue('global')
  await expect.poll(registered).toBe(true)
  await expect(hints).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).profiles[0].importedGlobalShortcuts).toEqual({})
  await d.snap(info.outputPath('global-command.png'))
  const input = web.getByLabel('Shortcut for Daybook Save a place')
  await input.focus()
  await expect.poll(registered).toBe(false)
  await input.press('Escape')
  await expect.poll(registered).toBe(true)
  await expect(scope).toHaveValue('global')
  await desktop.evaluate((t) => t.first())
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await options.evaluate(() => chrome.runtime.sendMessage('ping'))).toBe('ready')
  await desktop.evaluate((t) => t.fire())
  await expect(options.locator('h1')).toHaveText(JSON.stringify({ name: 'save', count: 1 }))
  await expect
    .poll(() => options.evaluate(() => chrome.storage.local.get('delivery')))
    .toEqual({ delivery: { name: 'save', attached: false, readable: false } })
  // When the application menu handles the same key equivalent, the
  // command must retain Global scope even with a foreground guest.
  await options.evaluate(() => chrome.storage.local.remove('delivery'))
  await d.app.evaluate(({ Menu, BaseWindow }, id) => {
    const row = Menu.getApplicationMenu()!.getMenuItemById('extension-command:' + id + ':save')!
    const win = BaseWindow.getFocusedWindow() as Electron.BrowserWindow | null
    Reflect.apply(row.click, row, [{}, win, win?.webContents])
  }, target.id)
  await expect(options.locator('h1')).toHaveText(JSON.stringify({ name: 'save', count: 2 }), {
    timeout: 3500,
  })
  await expect
    .poll(() => options.evaluate(() => chrome.storage.local.get('delivery')))
    .toEqual({ delivery: { name: 'save', attached: false, readable: false } })
  await options.close()
  await p.locator('.side-row.tab').filter({ hasText: 'Extensions' }).click()
  await expect(scope).toHaveValue('global')
  await scope.selectOption('in')
  await expect(hints).toHaveCount(0)
  await expect.poll(registered).toBe(false)
  await expect(scope).toHaveValue('in')
  await scope.selectOption('global')
  await expect.poll(registered).toBe(true)
  await web.getByLabel('Clear Daybook Save a place shortcut').click()
  await expect.poll(registered).toBe(false)
  await expect(scope).toBeDisabled()
  await expect(scope).toHaveValue('in')
  await desktop.dispose()
  await approval.dispose()
  await host.dispose()
})

if (virtualDisplay) {
  test('an approved global command works outside the app after restart and releases its key on disable or removal', async ({
    desktop: d,
  }) => {
    await d.skip()
    const target = await commandFixture(d)
    const registered = () =>
      d.app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+Shift+9'))
    const change = (op: 'disable' | 'enable' | 'remove' | 'options') =>
      d.page.evaluate((data) => window.arc.request('extensions', data), { ...target, op })
    await d.open('arc://extensions/shortcuts')
    const scope = () => d.page.getByLabel('Scope of Save a place for Daybook')
    await expect(scope()).toHaveValue('in')
    expect(await registered()).toBe(false)
    await scope().selectOption('global')
    await expect(scope()).toHaveValue('global')
    await expect.poll(registered).toBe(true)
    await d.shutdown()
    await d.launch()
    await expect(scope()).toHaveValue('global')
    await expect.poll(registered).toBe(true)
    const next = d.app.waitForEvent('window')
    await change('options')
    const options = await next
    await expect(options).toHaveTitle('Ready to save')
    const main = await d.app.browserWindow(d.page)
    const agent = await d.app.browserWindow(options)
    try {
      await agent.evaluate((win) => win.hide())
      await main.evaluate((win) => win.hide())
      await expect
        .poll(() =>
          d.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().some((win) => win.isVisible())),
        )
        .toBe(false)
      desktopKey('extension')
      await expect(options.locator('h1')).toHaveText(JSON.stringify({ name: 'save', count: 1 }))
      expect(await main.evaluate((win) => win.isVisible())).toBe(false)
    } finally {
      await main.evaluate((win) => win.show())
      await main.dispose()
      await agent.dispose()
    }
    await options.close()
    await change('disable')
    await expect.poll(registered).toBe(false)
    await change('enable')
    await expect.poll(registered).toBe(true)
    await change('remove')
    await expect.poll(registered).toBe(false)
    await choose(d, [join(d.profile, 'Daybook')])
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'add' }),
      target.profileId,
    )
    await expect(scope()).toHaveValue('in')
    expect(await registered()).toBe(false)
  })
}
test('global shortcut scope rejects toolbar actions, missing or edited keys and stale approval', async ({
  desktop: d,
}) => {
  await d.skip()
  const target = await commandFixture(d)
  const p = d.page
  await d.open('arc://extensions/shortcuts')
  const web = p.locator('.web-extensions')
  const scope = web.getByLabel('Scope of Save a place for Daybook')
  await expect(scope).toHaveValue('in')
  const dialog = await d.app.evaluateHandle(({ dialog, globalShortcut }) => {
    let prompts = 0
    let registrations = 0
    let allow: (() => void) | undefined
    let hold = false
    const register = globalShortcut.register.bind(globalShortcut)
    globalShortcut.register = (key, fn) => {
      if (!key.match(/Shift\+[789]$/)) return register(key, fn)
      registrations++
      return false
    }
    dialog.showMessageBox = async () => {
      prompts++
      if (hold)
        await new Promise<void>((done) => {
          allow = done
        })
      return { response: 1, checkboxChecked: false }
    }
    return {
      counts: () => [prompts, registrations],
      wait: () => {
        hold = true
      },
      approve: () => allow?.(),
    }
  })
  const attempt = (name: string, stroke: string) =>
    p.evaluate(
      async ({ target, name, stroke }) => {
        try {
          await window.arc.request('extensions', {
            ...target,
            op: 'commandScope',
            scope: { name, stroke, global: true },
          })
        } catch (error) {
          return (error as Error).message
        }
        return 'accepted'
      },
      { target, name, stroke },
    )
  expect(await attempt('_execute_action', 'Mod+Shift+8')).toContain('shortcut changed')
  expect(await attempt('read', 'Mod+Shift+7')).toContain('shortcut changed')
  expect(await attempt('save', 'Mod+Shift+7')).toContain('shortcut changed')
  const counts = () => dialog.evaluate((t) => t.counts())
  expect(await counts()).toEqual([0, 0])
  await dialog.evaluate((t) => t.wait())
  await scope.selectOption('global')
  await expect.poll(counts).toEqual([1, 0])
  await web.getByLabel('Clear Daybook Save a place shortcut').click()
  await expect(web.getByLabel('Shortcut for Daybook Save a place')).toHaveValue('Not set')
  await dialog.evaluate((t) => t.approve())
  await expect(web.getByRole('alert')).toContainText('shortcut changed')
  await expect(scope).toHaveValue('in')
  await expect(scope).toBeDisabled()
  expect(await counts()).toEqual([1, 0])
  await dialog.dispose()
})

test('an Options pin stays inert while disabled or when the new version has no settings page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { items, loaded } = await add(d, ['Notebook'])
  const id = loaded[0].id
  await d.open('arc://extensions/?id=' + id + '#options')
  const web = d.page.locator('.web-extensions:visible')
  const control = web.getByRole('switch', { name: 'Enable Notebook' })
  const options = web.locator('[data-section="Extension options"]')
  const opened = () =>
    d.app.windows().filter((w) => w.url().startsWith('chrome-extension://' + id + '/'))
  await expect(control).toBeChecked()
  await expect(options).toHaveAttribute('aria-current', 'location')
  await expect(options).toBeInViewport({ ratio: 0.98 })
  expect(opened()).toHaveLength(0)
  await control.click()
  await expect(control).not.toBeChecked()
  await expect(options).toContainText('This extension is off.')
  await expect(options).toBeInViewport({ ratio: 0.98 })
  await expect(web.getByRole('button', { name: 'Extension options' })).toHaveCount(0)
  expect(opened()).toHaveLength(0)
  await web.screenshot({
    path: info.outputPath('extension-options-disabled.png'),
    animations: 'disabled',
  })
  await writeFile(
    join(items[0].dir, 'manifest.json'),
    JSON.stringify({ ...items[0].manifest, version: '1.0.3', options_ui: undefined }),
  )
  await control.click()
  await expect(control).toBeChecked()
  await expect(web).toContainText('1.0.3')
  await expect(options).toContainText('This version has no options page.')
  await expect(web.getByRole('button', { name: 'Extension options' })).toHaveCount(0)
  expect(opened()).toHaveLength(0)
})

if (process.platform === 'darwin' || virtualDisplay) {
  test('shifted and translated extension shortcuts fire once at the focused page', async ({
    desktop: d,
  }) => {
    const mac = process.platform === 'darwin'
    if (!mac) {
      const initial = execFileSync('setxkbmap', ['-query'], { encoding: 'utf8' })
      test.skip(!/^layout:\s+us$/m.test(initial), 'Requires a fresh US test display')
      // Linux reserves Alt+2 for the second Space. Release that key in
      // the test workspace before loading the extension.
      const data = createWorkspace()
      data.onboarded = true
      data.settings.shortcuts = { 'space:2': '' }
      await d.shutdown()
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
    } else await d.skip()
    const { dir, manifest } = await fixture(d, 'Layout')
    const commands = [
      ['shifted', 'Alt+Shift+1', 'us'],
      ['digit', 'Alt+2', 'fr'],
      ['letter', 'Ctrl+Shift+Y', 'ru'],
    ] as const
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        ...manifest,
        permissions: ['tabs'],
        commands: Object.fromEntries(
          commands.map(([name, key]) => [name, { description: name, suggested_key: { default: key } }]),
        ),
      }),
    )
    await writeFile(join(dir, 'options.html'), '<main></main><script src="keys.js"></script>')
    await writeFile(
      join(dir, 'keys.js'),
      `
      const calls=[]
      chrome.commands.onCommand.addListener((name,tab)=>{
        calls.push([name,tab.url])
        document.querySelector('main').textContent=JSON.stringify(calls)
      })
      document.title='Ready to listen'
    `,
    )
    await choose(d, [dir])
    const p = d.page
    const profileId = (await d.snapshot()).profiles[0].id
    const [{ id }] = await p.evaluate(
      (profileId) => window.arc.request('extensions', { op: 'add', profileId }),
      profileId,
    )
    await d.open()
    await d.ready('Hotel de Russie')
    const next = d.app.waitForEvent('window')
    await p.evaluate((args) => window.arc.request('extensions', { op: 'options', ...args }), {
      profileId,
      id,
    })
    const options = await next
    await expect(options).toHaveTitle('Ready to listen')
    await focusNativeWindow(d, p)
    await d.guestClick('input')
    const draft = await d.guest("document.querySelector('input').value")
    const path = mac ? buildFixture(d) : ''
    const calls: string[][] = []
    try {
      for (const [index, [name, , layout]] of commands.entries()) {
        if (mac) {
          expect(
            await d.app.evaluate(
              (_e, { path, index }) => {
                const req = process.getBuiltinModule('node:module')!.createRequire(path)
                return req(path).extensionKey(index)
              },
              { path, index },
            ),
          ).toBe(true)
        } else {
          execFileSync('setxkbmap', ['-layout', layout])
          desktopKey(name)
        }
        calls.push([name, d.url])
        await expect(options.locator('main'), name).toHaveText(JSON.stringify(calls))
      }
      await expect(p.locator('.page-frame.active webview')).toBeAttached()
      expect(await d.guest("document.querySelector('input').value")).toBe(draft)
    } finally {
      if (!mac) execFileSync('setxkbmap', ['-layout', 'us'])
      await options.close()
    }
  })
}
