import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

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
  await pick(d, top.last(), ['Unpin from Toolbar'])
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
  // Electron doesn't load service-worker preloads with --no-sandbox.
  // In the restricted Linux fixture, register the same event handler in
  // the extension’s options page. Standard launches use a real MV3 worker.
  const pageListener = await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox'))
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
      ...(pageListener
        ? { options_page: 'options.html' }
        : { background: { service_worker: 'events.js' } }),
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
  if (pageListener)
    await writeFile(join(dir, 'options.html'), '<script src="events.js"></script><h1>Listening</h1>')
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
  if (pageListener) {
    const ready = d.app.waitForEvent('window', { timeout: 7000 })
    const profile = (await d.snapshot()).profiles[0]
    await p.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'options' }),
      { profileId: profile.id, id: profile.pinnedExtensions![0] },
    )
    const options = await ready
    await expect(options.locator('h1')).toHaveText('Listening')
    await p.bringToFront()
    await p.locator('.sidebar .address').hover()
  }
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
  await expect
    .poll(native)
    .toEqual({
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
  await popup.close()
  await expect(field).toHaveCount(0)
  const other = d.app.waitForEvent('window', { timeout: 7000 })
  await applicationAction(d, action)
  const next = await other
  await expect(next.locator('h1')).toHaveText('Map 1')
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
