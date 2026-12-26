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
    expect(await refresh().boundingBox()).toMatchObject({ width: 20, height: 32 })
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
