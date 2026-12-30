import { test, expect, primary } from './browser'
import { pick } from './nativeMenu'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

test('the developer refresh choice changes the HTTP cache policy for this host across tabs, ports and restarts', async ({
  desktop: d,
}, info) => {
  const loads: string[] = []
  const server = createServer((req, res) => {
    if (req.url === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    loads.push(req.headers['cache-control'] ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' })
    res.end('<!doctype html><title>Visit ' + loads.length + '</title><body><p>Ready</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
  try {
    await d.skip()
    await d.open(url)
    await d.ready('Visit 1')
    const run = async (title: string) =>
      pick(d, d.page.getByLabel('Reload Options'), [title], false, 'left')
    const refresh = () => d.page.getByLabel('Reload', { exact: true })
    const ignoring = () => expect(refresh()).toHaveAttribute('data-ignore-cache', 'true')
    const ordinary = () => expect(refresh()).not.toHaveAttribute('data-ignore-cache', 'true')
    await expect(refresh()).toBeVisible()
    expect(await refresh().boundingBox()).toMatchObject({ width: 19, height: 32 })
    expect(await d.page.getByLabel('Reload Options').boundingBox()).toMatchObject({
      width: 14,
      height: 32,
    })
    await d.guestKey('R', [primary, 'shift'])
    await d.ready('Visit 2')
    expect(loads.at(-1)).toBe('no-cache')
    await ordinary()
    await run('Refresh (Ignore Cache)')
    await d.ready('Visit 3')
    expect(loads.at(-1)).toBe('no-cache')
    await ignoring()
    await d.snap(info.outputPath('dev-refresh.png'))
    await d.guestKey('R', [primary])
    await d.ready('Visit 4')
    expect(loads.at(-1)).toBe('no-cache')
    await d.open(d.url)
    await d.ready('Hotel de Russie')
    await ignoring()
    await d.open(d.url.replace('127.0.0.1', 'localhost'))
    await d.ready('Hotel de Russie')
    await expect(refresh()).toBeVisible()
    await ordinary()
    await d.page.locator('.side-row.tab').filter({ hasText: 'Visit 4' }).click()
    await ignoring()
    await d.restart()
    await d.ready('Visit 5')
    await ignoring()
    await d.guest('document.cookie="pref=day";localStorage.setItem("keep","a draft")')
    await run('Clear Cookies and Refresh')
    await d.ready('Visit 6')
    expect(await d.guest('document.cookie')).toBe('')
    expect(await d.guest('localStorage.getItem("keep")')).toBe('a draft')
    await ignoring()
    await run('Reload')
    await d.ready('Visit 7')
    await expect(refresh()).toBeVisible()
    await ordinary()
    expect(loads.at(-1)).not.toBe('no-cache')
    expect((await d.snapshot()).profiles[0].ignoreCacheHosts).toEqual([])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Developer Mode follows the hostname across ports and a restart without sharing site permissions', async ({
  desktop: d,
}) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<!doctype html><title>Another Port</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const other = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const developer = () => d.page.locator('.page-frame.active .dev-toolbar')
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    await developer().getByLabel('Site Settings').click()
    const card = d.page.locator('.site-card')
    await card.getByRole('switch', { name: 'Developer Mode' }).click()
    await card.getByRole('button', { name: 'Insecure', exact: true }).click()
    await card.getByLabel('Notifications').selectOption('deny')
    await d.page.keyboard.press('Escape')
    await expect(developer()).toHaveCount(0)
    await d.open(other)
    await d.ready('Another Port')
    await expect(developer()).toHaveCount(0)
    await expect(d.page.locator('.side-row.tab.developer')).toHaveCount(0)
    await d.restart()
    await d.ready('Another Port')
    await expect(developer()).toHaveCount(0)
    const profile = (await d.snapshot()).profiles[0]
    expect(profile.sites[new URL(d.url).origin].permissions?.notifications).toBe('deny')
    expect(profile.sites[other]?.permissions?.notifications).toBeUndefined()
    await d.page.evaluate(() => window.arc.request('command', { id: 'devMode' }))
    await expect(developer()).toBeVisible()
    await expect(d.page.locator('.side-row.tab.developer small')).toHaveCount(2)
    for (const url of [d.url, other])
      await expect(
        d.page.locator('.side-row.tab.developer').getByText(new URL(url).host, { exact: true }),
      ).toHaveCount(1)
    await d.open(d.url.replace('127.0.0.1', 'localhost'))
    await d.ready('Hotel de Russie')
    await expect(developer()).toBeVisible()
    await d.page.evaluate(() => window.arc.request('command', { id: 'devMode' }))
    await expect(developer()).toHaveCount(0)
    await expect(d.page.locator('.side-row.tab.developer small')).toHaveCount(2)
    expect((await d.snapshot()).profiles[0].developerHosts).toEqual({
      '127.0.0.1': true,
      localhost: false,
    })
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Developer Mode matches the separate Mac hover targets and anchors Reload Options at the click', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const rail = p.locator('.window-header')
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const start = (await grip.boundingBox())!
  const width = Number(await grip.getAttribute('aria-valuenow'))
  await p.mouse.move(start.x + start.width / 2, 210)
  await p.mouse.down()
  await p.mouse.move(start.x + start.width / 2 + 262 - width, 210, { steps: 5 })
  await p.mouse.up()
  await expect(grip).toHaveAttribute('aria-valuenow', '262')
  const reload = rail.locator('.refresh-button')
  const options = rail.getByLabel('Reload Options')
  for (const [target, x, w] of [
    [rail.getByLabel('Hide Sidebar'), 77, 32],
    [rail.getByLabel('Back', { exact: true }), 155, 32],
    [rail.getByLabel('Forward', { exact: true }), 189, 32],
    [reload, 223, 19],
    [options, 242, 14],
  ] as const) {
    await expect.poll(() => target.boundingBox()).toEqual({ x, y: 8, width: w, height: 32 })
  }
  const menu = await d.app.evaluateHandle(({ Menu }) => {
    const state: { entries: string[]; x?: number; y?: number; close?: () => void } = { entries: [] }
    const original = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = original
      state.entries = this.items.map((item) => item.label)
      state.x = options?.x
      state.y = options?.y
      state.close = () => options?.callback?.()
    }
    return state
  })
  await options.click({ position: { x: 10, y: 22 } })
  await expect(options).toHaveAttribute('aria-expanded', 'true')
  await p.mouse.move(26, 158)
  const { entries, x, y } = await menu.evaluate(({ entries, x, y }) => ({ entries, x, y }))
  expect(entries).toEqual(['Reload', 'Refresh (Ignore Cache)', '', 'Clear Cookies and Refresh'])
  expect({ x, y }).toEqual({ x: 252, y: 30 })
  // The press highlight lives on the artwork so its 14 pt hit area stays put.
  const highlight = () => options.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)
  await expect.poll(highlight).not.toBe('rgba(0, 0, 0, 0)')
  await d.snap(info.outputPath('reload-options-open.png'))
  await menu.evaluate((m) => m.close?.())
  await menu.dispose()
  await expect(options).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(highlight).toBe('rgba(0, 0, 0, 0)')
  await pick(d, options, ['Refresh (Ignore Cache)'], false, 'left')
  await expect(reload).toHaveAttribute('data-ignore-cache', 'true')
  await expect.poll(() => reload.boundingBox()).toEqual({ x: 208, y: 8, width: 32, height: 32 })
  await expect.poll(() => options.boundingBox()).toEqual({ x: 242, y: 8, width: 14, height: 32 })
  await reload.hover()
  await d.snap(info.outputPath('double-arrow-hover.png'))
})

test('Command-clicking Reload duplicates the tab behind its unsubmitted form and Shift brings a copy forward', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const p = d.page
  const rows = p.locator('.today .side-row.tab')
  const active = p.locator('.page-frame.active .web-container')
  const source = await active.getAttribute('data-page-id')
  const button = p.locator('.window-header .refresh-button')
  const key = process.platform === 'darwin' ? 'Meta' : 'Control'
  await d.guest('document.querySelector("input").value = "A draft"; window.firstDocument = true')
  await expect(button).toHaveAccessibleName('Reload')
  await button.click({ modifiers: [key] })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveClass(/current/)
  await expect(active).toHaveAttribute('data-page-id', source!)
  expect(await d.guest('[document.querySelector("input").value,window.firstDocument]')).toEqual([
    'A draft',
    true,
  ])
  const firstCopy = (await d.snapshot()).spaces[0].today[1]
  await button.click({ modifiers: [key, 'Shift'] })
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(1)).toHaveClass(/current/)
  await expect(active).not.toHaveAttribute('data-page-id', source!)
  await d.ready('Italian Gardens')
  expect(await d.guest('[location.href,!!window.firstDocument]')).toEqual([d.url + 'next', false])
  expect((await d.snapshot()).spaces[0].today[2]).toBe(firstCopy)
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Hotel de Russie')
  await rows.first().click()
  await d.ready('Italian Gardens')
  expect(await d.guest('[document.querySelector("input").value,window.firstDocument]')).toEqual([
    'A draft',
    true,
  ])
})
