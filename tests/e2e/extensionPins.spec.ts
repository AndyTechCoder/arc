import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

// Arc 1.178.2 opens a menu-bar action in the same titled window as
// the pinned button, 40 points right and 10 down from its browser.
async function expectAtlasFrame(d: Desktop, popup: Desktop['page']) {
  const win = await d.app.browserWindow(popup)
  try {
    await expect
      .poll(() =>
        win.evaluate((w) => {
          const bounds = w.getBounds(),
            parent = w.getParentWindow()!.getBounds()
          return [bounds.x - parent.x, bounds.y - parent.y, ...w.getContentSize()]
        }),
      )
      .toEqual([40, 10, 268, 184])
  } finally {
    await win.dispose()
  }
}

async function loadFixtures(d: Desktop, count: number) {
  const paths: string[] = []
  for (let n = 1; n <= count; n++) {
    const path = join(d.profile, 'local-' + n)
    await mkdir(path)
    paths.push(path)
    await writeFile(
      join(path, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Atlas ' + n,
        commands:
          n === 1
            ? {
                _execute_action: {
                  suggested_key: { default: 'Ctrl+Shift+8', mac: 'MacCtrl+Command+S' },
                },
              }
            : undefined,
        version: '1.0.0',
        action: { default_popup: 'open.html' },
      }),
    )
    await writeFile(
      join(path, 'open.html'),
      '<style>body{margin:0;width:268px;height:184px}</style><h1>Map ' + n + '</h1>',
    )
  }
  await add(d, paths)
}

async function add(d: Desktop, paths: string[]) {
  const count = paths.length
  await d.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, paths)
  await d.page.evaluate(async (n) => {
    const { data } = await window.arc.request('bootstrap', undefined)
    for (let i = 0; i < n; i++)
      await window.arc.request('extensions', { profileId: data.profiles[0].id, op: 'add' })
  }, count)
}

test('sidebar pins move between the field, a balanced grid and a narrowing toolbar', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 4)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const field = p.locator('.sidebar .address')
  const pins = field.locator('.extension-pin')
  const grid = p.locator('.extension-grid')
  const actions = field.locator('.url-actions')
  await field.hover()
  await field.locator('.site-trigger').click()
  const card = p.locator('.site-card')
  const pin = async (n: number) => {
    const button = card.getByRole('button', { name: 'Pin Atlas ' + n })
    await card.getByRole('button', { name: 'Atlas ' + n, exact: true }).hover()
    await button.click()
    await expect(card.getByRole('button', { name: 'Unpin Atlas ' + n })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  }
  for (let n = 1; n <= 3; n++) await pin(n)
  await expect(pins).toHaveCount(3)
  expect(
    await actions.locator('.icon-btn').evaluateAll((items) =>
      items.map((item) => {
        const r = item.getBoundingClientRect()
        return [r.x, r.width, r.height]
      }),
    ),
  ).toEqual([74, 102, 130, 158, 186].map((x) => [x, 30, 30]))
  await pin(4)
  await expect(grid.locator('button')).toHaveCount(4)
  await card.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(pins).toHaveCount(0)
  const last = grid.getByRole('button', { name: 'Atlas 4' })
  expect(await last.boundingBox()).toMatchObject({
    x: 173,
    width: 47,
    height: 28,
    y: (await field.boundingBox())!.y + 44,
  })
  await d.snap(info.outputPath('extension-grid.png'))
  const separator = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (let i = 0; i < 3; i++) await separator.press('Shift+ArrowRight')
  await expect(pins).toHaveCount(4)
  await expect(grid).toHaveCount(0)
  await p.locator('.side-row.current').hover()
  await expect(actions).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('extension-pins.png'))
  await p.mouse.move(730, 636)
  await expect(actions).toHaveCSS('pointer-events', 'none')
  await expect(actions).toHaveCSS('opacity', '0')
  await field.hover()
  const pending = d.app.waitForEvent('window')
  await pins.nth(1).click()
  const popup = await pending
  await expect(popup.locator('h1')).toHaveText('Map 2')
  await popup.close()
  await p.evaluate(() => window.arc.request('command', { id: 'toolbar' }))
  await expect(grid).toHaveCount(0)
  const top = p.locator('.normal-toolbar .bar-pins .extension-pin')
  await expect(top).toHaveCount(4)
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(800, 640))
  await win.dispose()
  await expect(top).toHaveCount(2)
  await expect(top.first()).toHaveAccessibleName('Atlas 3')
  await expect(top.last()).toHaveAccessibleName('Atlas 4')
  await d.snap(info.outputPath('extension-toolbar.png'))
  await pick(d, top.last(), ['Unpin'])
  await expect(top.last()).toHaveAccessibleName('Atlas 3')
  await expect.poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions?.length).toBe(3)
  const profile = (await d.snapshot()).profiles[0]
  await p.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'remove', id, profileId }),
    { profileId: profile.id, id: profile.pinnedExtensions![2] },
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions?.length).toBe(2)
  await expect(top.last()).toHaveAccessibleName('Atlas 2')
})

test('the extension picker tracks dynamic popup size, badges, icons and click events per tab', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const dir = join(d.profile, 'city')
  await mkdir(dir)
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      name: 'City Guide',
      version: '1.0.0',
      manifest_version: 3,
      permissions: ['tabs'],
      icons: { 32: 'red.png' },
      action: { default_icon: 'blue.png', default_popup: 'guide.html' },
      background: { service_worker: 'events.js' },
    }),
  )
  await writeFile(
    join(dir, 'events.js'),
    `
    chrome.action.onClicked.addListener(tab=>{
      chrome.action.setBadgeText({tabId:tab.id,text:tab.url.includes('127.0.0.1')?'1234':'?'})
    })
  `,
  )
  await writeFile(
    join(dir, 'guide.html'),
    `<!doctype html><title>Guide</title>
    <style>body{margin:0;width:268px;height:184px}</style>
    <button>Set badge</button><script src="change.js"></script>`,
  )
  await writeFile(
    join(dir, 'change.js'),
    `
    document.querySelector('button').onclick=async ()=>{
      const [tab]=await chrome.tabs.query({active:true})
      const tabId=tab.id
      await chrome.action.setIcon({tabId,path:'green.png'})
      await chrome.action.setBadgeBackgroundColor({tabId,color:[230,194,16,255]})
      await chrome.action.setBadgeText({tabId,text:'42'})
      await chrome.action.setPopup({tabId,popup:''})
      document.body.style.height='276px'
      document.querySelector('button').innerText='Done'
    }
  `,
  )
  const images = await d.app.evaluate(({ nativeImage }) =>
    [0xffff0000, 0xff0000ff, 0xff00ff00].map((bgra) => {
      const buf = Buffer.alloc(32 * 32 * 4)
      for (let i = 0; i < buf.length; i += 4) buf.writeUInt32LE(bgra, i)
      return nativeImage.createFromBitmap(buf, { width: 32, height: 32 }).toPNG().toString('base64')
    }),
  )
  for (const [i, name] of ['red', 'blue', 'green'].entries())
    await writeFile(join(dir, name + '.png'), Buffer.from(images[i], 'base64'))
  await add(d, [dir])
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const tile = p.locator('.site-ext')
  await tile.hover()
  await tile.locator('.pin-ext').click()
  await p.keyboard.press('Escape')
  const pin = p.locator('.sidebar .extension-pin')
  await expect(pin).toHaveCount(1)
  expect(await pin.getAttribute('data-tip')).toBeNull()
  await expect(pin.locator('img')).toHaveAttribute('src', 'data:image/png;base64,' + images[1])
  await expect(tile).toHaveCount(0)
  await d.guestKey('E', [primary])
  await expect(tile).toHaveClass(/chosen/)
  const pending = d.app.waitForEvent('window', { timeout: 7000 })
  await d.guestKey(primary === 'meta' ? 'Meta' : 'Control')
  const popup = await pending
  const button = popup.locator('button')
  await expect(button).toHaveText('Set badge')
  const win = await d.app.browserWindow(popup)
  const placed = () =>
    win.evaluate((w) => {
      const a = w.getBounds(),
        b = w.getParentWindow()!.getBounds()
      return { x: a.x - b.x, y: a.y - b.y, size: w.getContentSize() }
    })
  await expect.poll(placed).toEqual({ x: 40, y: 10, size: [268, 184] })
  await button.click()
  await expect(button).toHaveText('Done')
  await expect.poll(placed).toEqual({ x: 40, y: 10, size: [268, 276] })
  await win.dispose()
  await popup.close()
  await p.locator('.sidebar .address').hover()
  const badge = pin.locator('.action-badge')
  await expect(badge).toHaveText('42')
  await expect(badge).toHaveCSS('background-color', 'rgb(230, 194, 16)')
  expect(await badge.boundingBox()).toMatchObject({ width: 8, height: 7 })
  await expect(pin.locator('img')).toHaveAttribute('src', /^crx:/)
  await expect
    .poll(() => pin.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(32)
  await p.locator('.sidebar .site-trigger').click()
  await expect(tile.locator('.action-badge')).toHaveText('42')
  await d.snap(info.outputPath('extension-actions.png'))
  await p.keyboard.press('Escape')
  await p.locator('.sidebar .address').hover()
  await pin.click()
  await expect(badge).toHaveText('1234')
  expect(await badge.boundingBox()).toMatchObject({ width: 14, height: 7 })
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(badge).toHaveCount(0)
  await expect(pin.locator('img')).toHaveAttribute('src', 'data:image/png;base64,' + images[1])
  await p.locator('.today .side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(badge).toHaveText('1234')
})

test('an extension launches by name or native menu in the right Profile and disappears when removed', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const profile = (await d.snapshot()).profiles[0]
  const list = await p.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
    profile.id,
  )
  const atlas = list.find((e) => e.name === 'Atlas 1')!
  const action = 'extension:' + atlas.id
  const native = () =>
    d.app.evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id)
      return item && { name: item.label, key: item.accelerator }
    }, action)
  await expect.poll(native).toEqual({
    name: 'Atlas 1',
    key: process.platform === 'darwin' ? 'CommandOrControl+Ctrl+S' : 'CommandOrControl+Shift+8',
  })
  const openBar = async () => {
    await p.locator('.new-tab').first().click()
    const field = p.locator('.command input')
    await field.fill('Atlas 1')
    return field
  }
  const field = await openBar()
  await expect(p.locator('.result.selected')).toContainText('Extension: Atlas 1')
  await d.snap(info.outputPath('extension-command.png'))
  const pending = d.app.waitForEvent('window', { timeout: 7000 })
  await field.press('Enter')
  const popup = await pending
  await expect(popup.locator('h1')).toHaveText('Map 1')
  await expectAtlasFrame(d, popup)
  await popup.close()
  await expect(field).toHaveCount(0)
  // Closing a Chromium target can finish before the native focus
  // transition. The menu routes only to its active browser window.
  const owner = await d.app.browserWindow(p)
  try {
    await expect.poll(() => owner.evaluate((win) => win.isFocused())).toBe(true)
  } finally {
    await owner.dispose()
  }
  const other = d.app.waitForEvent('window', { timeout: 7000 })
  await applicationAction(d, action)
  const next = await other
  await expect(next.locator('h1')).toHaveText('Map 1')
  await expectAtlasFrame(d, next)
  await next.close()
  await p.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'remove', profileId, id }),
    { profileId: profile.id, id: atlas.id },
  )
  await expect.poll(native).toBeFalsy()
  await openBar()
  await expect(p.locator('.result.selected')).toContainText('Atlas 1')
  await expect(p.locator('.result-extension')).toHaveCount(0)
})

test('disabled store and unpacked scripts stay out of the session on restart, preserving pins', async ({
  desktop: d,
}, info) => {
  // Three cold restarts in one test. Keep the same per-interaction timeouts.
  test.setTimeout(90_000)
  const { generateKeyPairSync, createHash } = await import('node:crypto')
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = await d.app.evaluate(
    ({ session }, id) => session.fromPartition('persist:arc-' + id).getStoragePath()!,
    profileId,
  )
  const sandbox = await realpath(d.profile)
  await expect
    .poll(async () => (await realpath(base).catch(() => '')).startsWith(sandbox + '/'))
    .toBe(true)
  const make = async (name: string, store: boolean) => {
    const key = store
      ? generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
          format: 'der',
          type: 'spki',
        })
      : undefined
    const id =
      key &&
      createHash('sha256')
        .update(key)
        .digest('hex')
        .slice(0, 32)
        .replace(/[0-9a-f]/g, (n) => String.fromCharCode(97 + parseInt(n, 16)))
    const dir = id ? join(base, 'Web Store Extensions', id, '1.0.0') : join(d.profile, 'unpacked')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version: '1.0.0',
        action: {},
        key: key?.toString('base64'),
        content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['mark.js'] }],
      }),
    )
    await writeFile(join(dir, 'mark.js'), 'document.body.dataset.' + name + "='loaded'")
    return dir
  }
  const coastManifest = join(await make('coast', true), 'manifest.json')
  await make('port', true)
  const local = await make('atlas', false)
  await d.restart()
  await add(d, [local])
  await d.open()
  await d.ready('Hotel de Russie')
  const loaded = () =>
    d.guest("['atlas','coast','port'].filter(name=>document.body.dataset[name]==='loaded')")
  await expect.poll(loaded).toEqual(['atlas', 'coast', 'port'])
  await d.page.locator('.sidebar .address').hover()
  await d.page.locator('.sidebar .site-trigger').click()
  for (const name of ['atlas', 'coast', 'port']) {
    const tile = d.page
      .locator('.site-ext')
      .filter({ has: d.page.getByRole('button', { name, exact: true }) })
    await tile.hover()
    await tile.locator('.pin-ext').click()
    await expect(tile.locator('.pin-ext')).toHaveAttribute('aria-pressed', 'true')
  }
  await d.page.keyboard.press('Escape')
  const pinNames = () =>
    d.page
      .locator('.sidebar .extension-pin')
      .evaluateAll((items) => items.map((el) => el.getAttribute('aria-label')))
  await expect.poll(pinNames).toEqual(['atlas', 'coast', 'port'])
  await d.open('arc://extensions')
  const change = async (name: string, enabled: boolean) => {
    const toggle = d.page.getByRole('switch', { name: 'Enable ' + name })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', String(enabled))
  }
  await change('atlas', false)
  await change('coast', false)
  await d.snap(info.outputPath('extension-manager.png'))
  await d.restart()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect.poll(loaded).toEqual(['port'])
  await expect.poll(pinNames).toEqual(['port'])
  const management = () => d.page.locator('.side-row').filter({ hasText: 'Extensions' }).first().click()
  await management()
  const manifest = await readFile(coastManifest, 'utf8')
  const coast = (
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      profileId,
    )
  ).find((row) => row.name === 'coast')!
  await writeFile(coastManifest, JSON.stringify({ ...JSON.parse(manifest), key: 'YWJj' }))
  await expect(
    d.page.evaluate(
      ({ profileId, id }) =>
        window.arc.request('extensions', {
          profileId,
          op: 'enable',
          id,
        }),
      { profileId, id: coast.id },
    ),
  ).rejects.toThrow('location has changed')
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      profileId,
    ),
  ).toHaveLength(1)
  await writeFile(coastManifest, manifest)
  await change('coast', true)
  await change('atlas', true)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await expect.poll(loaded).toEqual(['atlas', 'coast', 'port'])
  await expect.poll(pinNames).toEqual(['atlas', 'coast', 'port'])
  await management()
  await change('coast', false)
  await d.page.getByLabel('Remove coast').click()
  await d.page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(d.page.locator('.extension-row')).toHaveCount(2)
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(loaded).toEqual(['atlas', 'port'])
  await expect.poll(pinNames).toEqual(['atlas', 'port'])
})

test('a pinned extension opens at the browser corner over a tab and Peek and consumes the first return press', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page,
    address = p.locator('.sidebar .address')
  await address.hover()
  await address.locator('.site-trigger').click()
  const card = p.locator('.site-card')
  await card.getByRole('button', { name: 'Atlas 1', exact: true }).hover()
  await card.getByRole('button', { name: 'Pin Atlas 1' }).click()
  await p.keyboard.press('Escape')
  const button = address.locator('.extension-pin')
  const open = async () => {
    await address.hover()
    const pending = d.app.waitForEvent('window', { timeout: 7000 })
    await button.click()
    const popup = await pending
    await expect(popup.locator('h1')).toHaveText('Map 1')
    await expectAtlasFrame(d, popup)
    return popup
  }
  const top = await open()
  const welcome = p.locator('.side-row.tab').filter({ hasText: 'Getting Started' })
  const row = (await welcome.boundingBox())!
  await p.mouse.move(row.x + 20, row.y + row.height / 2)
  await p.mouse.down()
  await expect.poll(() => top.isClosed()).toBe(true)
  await p.mouse.up()
  await expect(p.locator('.side-row.current')).toContainText('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const peek = p.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  const floating = await open()
  await expect(peek).toBeVisible()
  await d.snap(info.outputPath('extension-peek.png'))
  await d.guest('window.presses=0;document.addEventListener("mousedown",()=>window.presses++);true')
  await d.guestClick('h1')
  await expect.poll(() => floating.isClosed()).toBe(true)
  await expect(peek).toBeVisible()
  expect(await d.guest('window.presses')).toBe(0)
  await d.guestClick('h1')
  await expect.poll(() => d.guest('window.presses')).toBe(1)
})

test('chrome.action.openPopup keeps a single document at the browser corner as it grows', async ({
  desktop: d,
}) => {
  await d.skip()
  const dir = join(d.profile, 'timetable')
  await mkdir(dir)
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Timetable',
      version: '1.0.0',
      action: { default_popup: 'panel.html' },
      options_ui: { page: 'options.html', open_in_tab: false },
    }),
  )
  await writeFile(join(dir, 'options.html'), '<button>Start</button><script src="options.js"></script>')
  await writeFile(
    join(dir, 'options.js'),
    "document.querySelector('button').onclick=async()=>{await chrome.action.openPopup();document.title='Shown'}",
  )
  await writeFile(
    join(dir, 'panel.html'),
    '<!doctype html><style>body{margin:0;width:270px;height:195px}</style><button>More trains</button><script src="panel.js"></script>',
  )
  await writeFile(
    join(dir, 'panel.js'),
    "document.querySelector('button').onclick=()=>{document.body.style.height='320px'; document.querySelector('button').innerText='Fewer trains'}",
  )
  await add(d, [dir])
  await d.open()
  await d.ready('Hotel de Russie')
  const profileId = (await d.snapshot()).profiles[0].id
  const options = d.app.waitForEvent('window')
  await d.page.evaluate(async (profileId) => {
    const list = await window.arc.request('extensions', { profileId, op: 'list' })
    const id = list.find((e) => e.name === 'Timetable')!.id
    await window.arc.request('extensions', { profileId, op: 'options', id })
  }, profileId)
  const launcher = await options
  const pending = d.app.waitForEvent('window', { timeout: 7000 })
  await launcher.getByText('Start').click()
  const panel = await pending
  const more = panel.getByRole('button')
  await expect(more).toHaveText('More trains')
  const win = await d.app.browserWindow(panel)
  const measure = () =>
    win.evaluate((w) => {
      const bounds = w.getBounds(),
        parent = w.getParentWindow()!.getBounds()
      return [bounds.x - parent.x, bounds.y - parent.y, w.isVisible(), ...w.getContentSize()]
    })
  await expect.poll(measure).toEqual([40, 10, true, 270, 195])
  await expect(launcher).toHaveTitle('Shown')
  expect(await win.evaluate((w) => [w.isResizable(), w.isFullScreenable()])).toEqual([false, false])
  if (process.platform === 'darwin') {
    const frame = await win.evaluate((w) => ({
      top: w.getContentBounds().y - w.getBounds().y,
      title: w.getTitle(),
      canMinimize: w.isMinimizable(),
      canZoom: w.isMaximizable(),
      closable: w.isClosable(),
    }))
    expect(frame.top).toBeGreaterThan(15)
    expect(frame).toMatchObject({ title: ' ', canMinimize: false, canZoom: false, closable: true })
  }
  await expect(panel.evaluate(() => chrome.action.openPopup())).rejects.toThrow(/popup|active window/i)
  await more.click()
  await expect(more).toHaveText('Fewer trains')
  await expect.poll(measure).toEqual([40, 10, true, 270, 320])
  await win.dispose()
  await panel.close()
  await launcher.close()
})

test('Site Control anchors extension and Pin hints to opposite corners and keeps pinned cutouts visible', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const dir = join(d.profile, 'badge')
  await mkdir(dir)
  const name = 'Atlas Travel Lite'
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      version: '1.0',
      name,
      action: {},
    }),
  )
  await add(d, [dir])
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const card = p.locator('.site-card')
  const tile = card.locator('.site-ext')
  const pin = tile.locator('.pin-ext')
  const tip = p.getByRole('tooltip')
  await expect(tile).toBeVisible()
  await expect(card).toHaveCSS('transform', 'none')
  await expect(pin).toHaveCSS('opacity', '0')
  await tile.hover()
  const rect = (await tile.boundingBox())!
  expect(rect).toMatchObject({ width: 48, height: 32 })
  expect(await pin.boundingBox()).toEqual({ x: rect.x + 37, y: rect.y + 21, width: 14, height: 14 })
  await expect(pin).toHaveCSS('transition-delay', '0.35s, 0s, 0s')
  await expect(pin).toHaveCSS('transition-duration', '0.1s, 0.1s, 0.12s')
  await expect(pin).toHaveCSS('opacity', '1')
  await expect(tip).toHaveText(name)
  const box = (await tip.boundingBox())!
  expect(box).toMatchObject({ x: rect.x + 42, y: rect.y + 14 - 43, height: 43 })
  await d.snap(info.outputPath('extension-name-tip.png'))
  await pin.hover()
  await expect(tip).toHaveText('Pin', { timeout: 500 })
  expect(await tip.boundingBox()).toMatchObject({ x: rect.x + 45, y: rect.y + 30, height: 28 })
  await d.snap(info.outputPath('extension-pin-tip.png'))
  await pin.click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(800, 620)
  await expect(pin).toHaveCSS('opacity', '1')
  await expect(tile.locator('.icon-btn')).toHaveCSS('mask-image', 'none')
  await expect(pin.locator('i')).toHaveCSS('mask-composite', 'subtract, subtract')
  await d.snap(info.outputPath('site-pinned.png'))
  await pin.focus()
  await p.keyboard.press('Enter')
  await expect(pin).toHaveAttribute('aria-pressed', 'false')
  await expect(pin).toHaveCSS('opacity', '1')
  await p.keyboard.press('Tab')
  await expect(pin).toHaveCSS('opacity', '0')
})

test('closing a pinned extension popup returns typing to the same field inside Peek', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0')
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const address = p.locator('.sidebar .address')
  await address.hover()
  await address.locator('.site-trigger').click()
  const card = p.locator('.site-card')
  await card.getByRole('button', { name: 'Atlas 1', exact: true }).hover()
  await card.getByRole('button', { name: 'Pin Atlas 1' }).click()
  await p.keyboard.press('Escape')
  await d.guest("document.querySelector('input').value='Parent'")
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const page = p.locator('.page-frame.visible.peek webview')
  const id = await page.evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  const focused = () => d.app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.id)
  await d.guestClick('input')
  await d.guest(
    "window.testField=document.querySelector('input');testField.value='abcdef';testField.setSelectionRange(2,4);void 0",
  )
  await expect.poll(focused).toBe(id)
  for (const [index, way] of ['escape', 'self', 'outside'].entries()) {
    const pending = d.app.waitForEvent('window', { timeout: 6500 })
    await address.hover()
    await address.locator('.extension-pin').click()
    const popup = await pending
    await expect(popup.locator('h1')).toHaveText('Map 1')
    await expect.poll(() => popup.evaluate(() => document.hasFocus())).toBe(true)
    if (way === 'escape')
      await d.app.evaluate(async ({ webContents }) => {
        await new Promise<void>((resolve) => setImmediate(resolve))
        const wc = webContents.getFocusedWebContents()!
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
        if (!wc.isDestroyed()) wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
      })
    else if (way === 'self')
      await popup.evaluate(() => {
        setTimeout(() => window.close(), 20)
      })
    else await d.guestClick('h1')
    await expect.poll(() => popup.isClosed(), { message: way }).toBe(true)
    await expect.poll(focused, { message: way, timeout: 3400 }).toBe(id)
    expect(
      await d.guest(
        '[document.hasFocus(),document.activeElement===testField,testField.selectionStart,testField.selectionEnd]',
      ),
    ).toEqual([true, true, index ? index + 2 : 2, index ? index + 2 : 4])
    await d.app.evaluate(({ webContents }) => webContents.getFocusedWebContents()!.insertText('Z'))
    await expect.poll(() => d.guest('testField.value')).toBe('ab' + 'Z'.repeat(index + 1) + 'ef')
  }
  expect(
    await d.guest("document.querySelector('input').value", '.page-frame.visible:not(.peek) webview'),
  ).toBe('Parent')
})

test('an extension shortcut over Peek leaves the Command Bar in charge if it opens during the popup', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0')
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const profile = (await d.snapshot()).profiles[0]
  const [atlas] = await p.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
    profile.id,
  )
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await d.guestClick('input')
  await d.guest("document.querySelector('input').value='Keep this draft'")
  const pending = d.app.waitForEvent('window', { timeout: 7000 })
  await applicationAction(d, 'extension:' + atlas.id)
  const popup = await pending
  await expect(popup.locator('h1')).toHaveText('Map 1')
  await expect.poll(() => popup.evaluate(() => document.hasFocus())).toBe(true)
  await p.evaluate(() => window.arc.request('command', { id: 'newTab' }))
  const field = p.locator('.command input')
  await expect(field).toBeVisible()
  if (!popup.isClosed())
    await popup.evaluate(() => {
      setTimeout(() => window.close(), 20)
    })
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect.poll(() => p.evaluate(() => document.hasFocus())).toBe(true)
  await expect(field).toBeFocused()
  await d.app.evaluate(({ webContents }) => webContents.getFocusedWebContents()!.insertText('stay here'))
  await expect(field).toHaveValue('stay here')
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep this draft')
})

test('the extension action toggles its popup from the menu or its keyboard shortcut and leaves other text alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const profile = (await d.snapshot()).profiles[0]
  const [atlas] = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
    profile.id,
  )
  const action = 'extension:' + atlas.id
  for (const via of ['shortcut', 'menu']) {
    const owner = await d.app.browserWindow(d.page)
    await expect.poll(() => owner.evaluate((w) => w.isFocused())).toBe(true)
    await owner.dispose()
    const pending = d.app.waitForEvent('window', { timeout: 7000 })
    await applicationAction(d, action)
    const popup = await pending
    await expect(popup.locator('h1')).toHaveText('Map 1')
    await expect.poll(() => popup.evaluate(() => document.hasFocus())).toBe(true)
    const input = popup.locator('input')
    await popup.evaluate(() => document.body.appendChild(document.createElement('input')).focus())
    await popup.keyboard.type('8s')
    await expect(input).toHaveValue('8s')
    if (via === 'menu') await applicationAction(d, action)
    else
      await d.app.evaluate(async ({ webContents }) => {
        await new Promise<void>((resolve) => setImmediate(resolve))
        const wc = webContents.getFocusedWebContents()!
        const mac = process.platform === 'darwin'
        const keyCode = mac ? 'S' : '8'
        const modifiers: Electron.KeyboardInputEvent['modifiers'] = mac
          ? ['control', 'meta']
          : ['control', 'shift']
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        if (!wc.isDestroyed()) wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
      })
    await expect.poll(() => popup.isClosed(), { message: via, timeout: 2500 }).toBe(true)
    await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  }
})

test('a late extension popup cannot take focus after the user continues typing on the page', async ({
  desktop: d,
}) => {
  let image: ServerResponse | undefined
  const server = createServer((req, res) => {
    if (req.url === '/map.png') image = res
    else res.writeHead(404).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const port = (server.address() as { port: number }).port
    await d.skip()
    const dir = join(d.profile, 'map')
    await mkdir(dir)
    await writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Delayed Map',
        version: '1.0',
        action: { default_popup: 'slow.html' },
      }),
    )
    await writeFile(
      join(dir, 'slow.html'),
      '<h1>Loading</h1><img src="http://127.0.0.1:' + port + '/map.png">',
    )
    await add(d, [dir])
    await d.open()
    await d.ready('Hotel de Russie')
    const profile = (await d.snapshot()).profiles[0]
    const [map] = await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      profile.id,
    )
    const popups = () =>
      d.app.evaluate(
        ({ BrowserWindow }, id) =>
          BrowserWindow.getAllWindows()
            .filter((w) => w.webContents.getURL() === 'chrome-extension://' + id + '/slow.html')
            .map((w) => w.isVisible()),
        map.id,
      )
    for (const kind of ['mouse', 'keyboard']) {
      const previous = image
      await applicationAction(d, 'extension:' + map.id)
      await expect.poll(() => !!image && image !== previous).toBe(true)
      await expect.poll(popups).toEqual([false])
      if (kind === 'mouse') {
        await d.guestClick('input')
        await expect.poll(() => d.guest('document.activeElement.tagName')).toBe('INPUT')
        await d.guest("document.querySelector('input').setSelectionRange(3,3)")
      } else {
        await d.guestKey('Right')
        await expect.poll(() => d.guest("document.querySelector('input').selectionStart")).toBe(4)
      }
      if (image && !image.destroyed) image.writeHead(204).end()
      await expect.poll(popups, { timeout: 2700 }).toEqual([])
      await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('three letters keep a matching extension beside the inline address in a crowded Command Bar', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 1)
  const p = d.page
  const profile = (await d.snapshot()).profiles[0].id
  await p.evaluate(async (profileId) => {
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 6; j++)
        await window.arc.request('visit', {
          profileId,
          count: true,
          page: { title: 'Atlas documentation ' + i, url: 'https://atlas.example/docs/' + i },
        })
  }, profile)
  await p.locator('.new-tab').first().click()
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  await field.pressSequentially('at')
  await expect(field).toHaveValue(/^atlas\.example\/docs\//)
  await expect(rows.first()).toContainText('Atlas documentation')
  await expect(rows.nth(2)).toContainText('Atlas documentation')
  await field.press('l')
  await expect(field).toHaveValue(/^atlas\.example\/docs\//)
  await expect(rows.first()).toHaveClass(/selected/)
  await expect(rows.nth(1)).toHaveText('atl')
  const action = rows.nth(2)
  await expect(action).toContainText('Extension: Atlas 1')
  await expect(action).toBeInViewport({ ratio: 1 })
  await expect(rows.nth(3)).toContainText('Atlas documentation')
  await expect(rows.locator('.result-extension')).toHaveCount(1)
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(3)
  await d.snap(info.outputPath('extension-with-history.png'))
  await field.press('ArrowDown')
  await field.press('ArrowDown')
  await expect(action).toHaveClass(/selected/)
  const opening = d.app.waitForEvent('window', { timeout: 7500 })
  await field.press('Enter')
  const popup = await opening
  await expect(popup.locator('h1')).toHaveText('Map 1')
  await expectAtlasFrame(d, popup)
  await popup.close()
  await expect(field).toHaveCount(0)
  await p.locator('.new-tab').first().click()
  await field.pressSequentially('atl')
  await expect(rows.first()).toContainText('Extension: Atlas 1')
  await expect(rows.first()).toHaveClass(/selected/)
  await expect(rows.nth(1)).toHaveText('atl')
})

test('Developer Extensions shows Add and Manage even without extensions and keeps Site Settings separate', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  // Handle the store locally. The real button must open its actual address.
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle(
        'https',
        (request) =>
          new Response(
            '<title>' +
              (request.url === 'https://chromewebstore.google.com/'
                ? 'Store fixture'
                : 'Unexpected page') +
              '</title>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
  }, profile)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const trigger = p.locator('.page-frame.active .dev-toolbar .ext-menu')
  const menu = p.getByRole('dialog', { name: 'Extensions', exact: true })
  await trigger.click()
  await expect(menu.getByRole('button')).toHaveText(['Add Extension…', 'Manage Extensions…'])
  await expect(p.locator('.site-card')).toHaveCount(0)
  await expect(menu).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const add = menu.getByRole('button', { name: 'Add Extension…' })
  const manage = menu.getByRole('button', { name: 'Manage Extensions…' })
  const piece = (await trigger.boundingBox())!
  const x = await p.evaluate(() => innerWidth - 256)
  const y = piece.y + piece.height / 2 + 30
  await expect.poll(() => menu.boundingBox()).toEqual({ x, y, width: 250, height: 96 })
  expect(await add.boundingBox()).toEqual({ x: x + 8, y: y + 8, width: 234, height: 40 })
  expect(await manage.boundingBox()).toEqual({ x: x + 8, y: y + 48, width: 234, height: 40 })
  expect(await menu.locator('.developer-extension-tip').boundingBox()).toMatchObject({
    x: piece.x + piece.width / 2 - 6,
    y: y - 6,
    width: 12,
  })
  await add.hover()
  await d.snap(info.outputPath('detail-extensions-empty.png'))
  // Probe how the same Mac renders the SF text over the black menu.
  const media=await p.context().newCDPSession(p)
  const capture=async (name:string,width:number,height:number)=>{
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const { data }=await media.send('Page.captureScreenshot',{format:'png',fromSurface:true})
    const encoded=Buffer.from(data,'base64')
    expect([encoded.readUInt32BE(16),encoded.readUInt32BE(20)]).toEqual([width*2,height*2])
    await writeFile(info.outputPath('detail-extensions-'+name+'.png'),encoded)
  }
  await media.send('Emulation.setDeviceMetricsOverride',{width:1024,height:640,mobile:false,deviceScaleFactor:2})
  await add.hover()
  await capture('retina',1024,640)
  await media.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1440,mobile:false,deviceScaleFactor:2})
  for (const pt of [12.75,13,13.25,13.5,13.75]) {
  await p.evaluate((pt)=>{
    const layer = document.createElement('div')
    layer.id='mac-grid'
    layer.style.cssText='display:grid;grid-template-columns:repeat(12,160px);grid-template-rows:repeat(24,60px);position:fixed;inset:0;z-index:2147483647;background:black;color:#fff;pointer-events:none;overflow:hidden'
    for(let i=0;i<288;i++){
      const cell=document.createElement('div')
      cell.style.cssText='width:160px;height:60px;text-align:left;overflow:hidden;font-size:14px;line-height:30px;white-space:nowrap;'
      cell.style.fontSize=pt+'px'
      cell.style.fontWeight=String(Math.floor(i/12)*10+580)
      cell.style.letterSpacing=(i%12*.05-.55)+'px'
      const top=document.createElement('div')
      top.style.cssText='padding-left:6px;background:#222;height:30px'
      top.textContent='Add Extension…'
      const bottom=document.createElement('div')
      bottom.style.cssText='padding-left:6px;height:30px'
      bottom.textContent='Manage Extensions…'
      cell.append(top,bottom)
      layer.append(cell)
    }
    document.body.append(layer)
  },pt)
  await capture('matrix-'+(pt*100),1920,1440)
  await p.evaluate(()=>document.getElementById('mac-grid')!.remove())
  }
  await media.send('Emulation.clearDeviceMetricsOverride')
  await media.detach()
  await p.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await p.locator('.page-frame.active .dev-toolbar .site-trigger').click()
  await expect(p.locator('.site-card')).toBeVisible()
  await p.keyboard.press('Escape')
  await trigger.click()
  await p.keyboard.press('ArrowUp')
  await expect(manage).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(p.locator('.web-extensions')).toBeVisible()
  await d.open()
  await d.ready('Hotel de Russie')
  await trigger.click()
  await add.click()
  await d.ready('Store fixture')
  await expect(menu).toHaveCount(0)
})

test('Developer Extensions follows the pinned button, keeps the menu open and runs its action', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 1)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const bar = p.locator('.page-frame.active .dev-toolbar')
  const trigger = bar.locator('.ext-menu')
  const menu = p.getByRole('dialog', { name: 'Extensions', exact: true })
  await trigger.click()
  const action = menu.getByRole('button', { name: 'Atlas 1', exact: true })
  const pin = menu.locator('.developer-pin')
  await expect(action).toBeVisible()
  await expect(pin).toHaveAccessibleName('Pin Atlas 1')
  await expect.poll(async () => (await menu.boundingBox())?.height).toBe(153)
  const { x, y } = (await menu.boundingBox())!
  expect(await menu.locator('.action-icon').boundingBox()).toMatchObject({
    x: x + 16,
    y: y + 16,
    width: 24,
    height: 24,
  })
  expect(await menu.locator('.developer-extension-rule').boundingBox()).toEqual({
    x: x + 12,
    y: y + 56,
    width: 226,
    height: 1,
  })
  expect(await menu.getByRole('button', { name: 'Add Extension…' }).boundingBox()).toEqual({
    x: x + 8,
    y: y + 65,
    width: 234,
    height: 40,
  })
  const before = (await trigger.boundingBox())!
  await p.keyboard.press('ArrowDown')
  await expect(action).toBeFocused()
  await p.keyboard.press('ArrowRight')
  await expect(pin).toBeFocused()
  await pin.click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(pin).toHaveAccessibleName('Unpin Atlas 1')
  await expect(bar.locator('.extension-pin')).toHaveCount(1)
  const after = (await trigger.boundingBox())!
  expect(before.x - after.x).toBe(28)
  const tip = menu.locator('.developer-extension-tip')
  await expect.poll(async () => (await tip.boundingBox())?.x).toBe(after.x + after.width / 2 - 6)
  await action.hover()
  await d.snap(info.outputPath('detail-extensions-pinned.png'))
  await pin.click()
  await expect(bar.locator('.extension-pin')).toHaveCount(0)
  await expect.poll(async () => (await tip.boundingBox())?.x).toBe(before.x + before.width / 2 - 6)
  const pending = d.app.waitForEvent('window')
  await action.click()
  const popup = await pending
  await expect(menu).toHaveCount(0)
  await expect(popup.locator('h1')).toHaveText('Map 1')
  await popup.close()
})

test('Developer Extensions targets the clicked Split View pane and keeps the badge on its page', async ({
  desktop: d,
}) => {
  await d.skip()
  const dir = join(d.profile, 'pane-reporter')
  await mkdir(dir)
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      name: 'Pane Reporter',
      version: '1.0',
      manifest_version: 3,
      permissions: ['tabs'],
      action: {},
      background: { service_worker: 'events.js' },
    }),
  )
  await writeFile(
    join(dir, 'events.js'),
    `
  chrome.action.onClicked.addListener(tab => {
    chrome.action.setBadgeText({ tabId:tab.id, text:tab.url.endsWith('/next') ? 'B' : 'A' })
  })`,
  )
  await add(d, [dir])
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value = 'Leave me here'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const p = d.page
  const menu = p.getByRole('dialog', { name: 'Extensions', exact: true })
  const other = p.locator('.page-frame.visible:not(.active) .dev-toolbar')
  const active = p.locator('.page-frame.active .dev-toolbar')
  const piece = other.locator('.ext-menu')
  const run = menu.getByRole('button', { name: 'Pane Reporter', exact: true })
  const badge = '.bar-pins .action-badge'
  await piece.click()
  await menu.getByRole('button', { name: 'Pin Pane Reporter' }).click()
  await run.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Leave me here')
  await expect(active.locator(badge)).toHaveText('A')
  await expect(other.locator(badge)).toHaveCount(0)
  await piece.click()
  await run.click()
  await d.ready('Italian Gardens')
  await expect(active.locator(badge)).toHaveText('B')
  await expect(other.locator(badge)).toHaveText('A')
})

test('Developer Extensions flips over a lower split, scrolls the list and keeps both footer actions visible', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 9)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'vertical' }))
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const trigger = p.locator('.page-frame.active .dev-toolbar .ext-menu')
  const menu = p.getByRole('dialog', { name: 'Extensions', exact: true })
  await trigger.click()
  const pin = menu.getByRole('button', { name: 'Pin Atlas 9' })
  const add = menu.getByRole('button', { name: 'Add Extension…' })
  const manage = menu.getByRole('button', { name: 'Manage Extensions…' })
  await expect(pin).not.toBeInViewport()
  await expect(menu.locator('.developer-extension')).toHaveCount(9)
  const { y } = (await trigger.boundingBox())!
  await expect.poll(async () => (await menu.boundingBox())?.y).toBe(8)
  const origin = (await add.boundingBox())!
  expect(origin.y + 80 + 8).toBe(y - 16)
  await p.keyboard.press('End')
  await expect(manage).toBeFocused()
  await p.keyboard.press('ArrowUp')
  await expect(add).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(pin).toBeFocused()
  await expect(pin).toBeInViewport({ ratio: 1 })
  expect(await add.boundingBox()).toEqual(origin)
  await d.snap(info.outputPath('detail-extensions-vertical.png'))
  await p.keyboard.press('Home')
  await expect(menu.getByRole('button', { name: 'Atlas 1', exact: true })).toBeFocused()
  await expect(pin).not.toBeInViewport()
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
})

test('Developer art comparison at native and double resolution', async ({ desktop:d }, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p=d.page
  const media=await p.context().newCDPSession(p)
  for(const scale of [2,1]){
    await media.send('Emulation.setDeviceMetricsOverride',{width:840,height:792,mobile:false,deviceScaleFactor:scale})
    await p.evaluate(async (set)=>{
      const {systemMasks} = await window.arc.request('bootstrap',undefined)
      const masks = systemMasks as Record<string,string>
      const grid=document.createElement('div')
      grid.id='toolbar-weights'
      grid.style.cssText='display:grid;grid-template-columns:repeat(35,24px);grid-template-rows:repeat(18,24px);position:fixed;inset:0;z-index:2147483647;background:#38414d;pointer-events:none;overflow:hidden'
      for(let i=0;i<18;i++) for(let step=-2;step<=2;step++) for(let j=0;j<set.length;j++){
        const url=masks['siteTrial'+j+'v'+i]
        const width=Number(set[j][2])+step/2,height=Number(set[j][3])+step/2
        const wrap=document.createElement('div')
        wrap.style.cssText='display:grid;place-items:center;width:24px;height:24px'
        const icon=document.createElement('span')
        if(url) icon.style.cssText='display:block;width:'+width+'px;height:'+height+'px;background:#eff1f4;mask-size:100% 100%;mask-image:url("'+url+'")'
        wrap.append(icon)
        grid.append(wrap)
      }
      document.body.append(grid)
    },[["link","link",15,15],["camera","camera",17,13],["terminal","terminal",16,13],["network","network",14,14],["inspect","scope",17,17],["extension","puzzlepiece.extension",19,13],["split","square.split.2x1",13,13]])
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const { data }=await media.send('Page.captureScreenshot',{format:'png',fromSurface:true})
    const encoded=Buffer.from(data,'base64')
    expect([encoded.readUInt32BE(16),encoded.readUInt32BE(20)]).toEqual([840*scale,792*scale])
    await writeFile(info.outputPath('detail-developer-art-'+scale+'.png'),encoded)
    await p.evaluate(()=>document.getElementById('toolbar-weights')!.remove())
  }
  await media.send('Emulation.clearDeviceMetricsOverride')
  await media.detach()
})
