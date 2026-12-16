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
