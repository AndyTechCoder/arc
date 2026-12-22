import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { AddressInfo } from 'node:net'
import { test, expect } from './browser'
import { applicationAction } from './nativeMenu'

test('Back works from a failed navigation and Reload keeps a single entry after recovery', async ({
  desktop: d,
}, info) => {
  let serve = false
  const server = createServer((request, response) => {
    if (!serve) {
      request.socket.destroy()
      return
    }
    response.setHeader('content-type', 'text/html')
    response.end('<title>Train timetable</title>Roma Termini')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/timetable'
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const profileId = (await d.snapshot()).profiles[0].id
    const history = () =>
      p.evaluate(
        (profileId) => window.arc.request('history', { profileId, query: 'timetable' }),
        profileId,
      )
    const back = p.getByRole('button', { name: 'Back', exact: true }).first()
    const forward = p.getByRole('button', { name: 'Forward', exact: true }).first()
    await expect(back).toBeDisabled()
    await d.guest('location.assign(' + JSON.stringify(url) + ')')
    const failed = p.locator('.page-frame.visible .load-failed')
    await expect(failed).toContainText('ERR_EMPTY_RESPONSE')
    await expect(failed.getByRole('heading')).toHaveText('This page isn’t working')
    await expect(failed).toContainText('127.0.0.1 didn’t send any data.')
    await d.snap(info.outputPath('empty-response.png'))
    await expect(back).toBeEnabled()
    await expect(forward).toBeDisabled()
    expect(await history()).toEqual([])
    await back.click()
    await d.ready('Hotel de Russie')
    await expect(failed).toBeHidden()
    await expect(forward).toBeEnabled()
    await forward.click()
    await expect(failed).toContainText('ERR_EMPTY_RESPONSE')
    serve = true
    await failed.getByRole('button', { name: 'Reload' }).click()
    await d.ready('Train timetable')
    await expect(failed).toBeHidden()
    await expect.poll(history).toMatchObject([{ url, title: 'Train timetable', visits: 1 }])
    await back.click()
    await d.ready('Hotel de Russie')
    await expect(back).toBeDisabled()
    await expect(forward).toBeEnabled()
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('moving an error page preserves its address and Back stack without logging a visit', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Requires live handoff between browser windows.')
  const main = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const url = 'http://127.0.0.1:1/tram-line'
  const profileId = (await d.snapshot()).profiles[0].id
  const guestId = () =>
    d.page
      .locator('.page-frame.active webview')
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const id = await guestId()
  await d.guest('location.assign(' + JSON.stringify(url) + ')')
  await expect(main.locator('.page-frame.visible .load-failed')).toContainText('ERR_UNSAFE_PORT')
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'browser' }))
  d.page = await next
  await d.waitForWindowFocus(d.page)
  await d.page.keyboard.press('Escape')
  await d.page.locator('.side-row.tab').filter({ hasText: '127.0.0.1' }).first().click()
  const failed = d.page.locator('.page-frame.visible .load-failed')
  await expect(failed).toContainText('ERR_UNSAFE_PORT')
  expect(await guestId()).toBe(id)
  const data = await d.snapshot()
  const tab = data.items[data.spaces[0].today[0]]
  expect(tab).toMatchObject({ pages: [{ url }] })
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'tram-line' }),
      profileId,
    ),
  ).toEqual([])
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Hotel de Russie')
  await expect(failed).toHaveCount(0)
})

test('an untrusted certificate stays blocked and belongs only to the failed document', async ({
  desktop: d,
}, info) => {
  const key = join(d.profile, 'fixture.key')
  const cert = join(d.profile, 'fixture.crt')
  await promisify(execFile)('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    key,
    '-out',
    cert,
    '-subj',
    '/CN=Fixture Railway',
  ])
  let requests = 0
  const server = secureServer({ key: await readFile(key), cert: await readFile(cert) }, (_, res) => {
    requests++
    res.end('Do not load')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const id = await p
      .locator('.page-frame.active webview')
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    const origin = 'https://127.0.0.1:' + (server.address() as AddressInfo).port
    await d.guest('location.assign(' + JSON.stringify(origin + '/trains?ticket=never-in-message') + ')')
    const failed = p.locator('.page-frame.visible .load-failed')
    await expect(failed).toContainText('ERR_CERT_')
    const reason = (await failed.innerText()).match(/ERR_CERT_[A-Z_]+/)![0]
    const read = (site: string) =>
      p.evaluate((args) => window.arc.request('failedCertificate', args), { id, origin: site, reason })
    expect(await read(origin)).toMatchObject({ subject: 'Fixture Railway', issuer: 'Fixture Railway' })
    expect(await read('https://other.invalid')).toBeUndefined()
    expect(await failed.innerText()).not.toContain('never-in-message')
    await expect(failed.getByRole('heading', { name: 'Your connection is not private' })).toBeVisible()
    await d.snap(info.outputPath('certificate-warning.png'))
    await failed.getByRole('button', { name: 'Advanced' }).click()
    await expect(failed.locator('dd').first()).toHaveText('Fixture Railway')
    await expect(failed.locator('.certificate-dates')).toContainText('Expires on')
    await expect(failed.getByRole('button', { name: /proceed|ignore/i })).toHaveCount(0)
    await d.snap(info.outputPath('certificate-details.png'))
    await failed.getByRole('button', { name: 'Hide advanced' }).click()
    await expect(failed.locator('.certificate-dates')).toHaveCount(0)
    await failed.getByRole('button', { name: 'Back to safety' }).click()
    await d.ready('Hotel de Russie')
    await expect(failed).toHaveCount(0)
    expect(await read(origin)).toBeUndefined()
    expect(requests).toBe(0)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('a redirect loop offers site settings without clearing data', async ({ desktop: d }, info) => {
  const server = createServer((_, response) => {
    response.writeHead(302, { Location: '/loop' })
    response.end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    await d.skip()
    const host = '127.0.0.1:' + (server.address() as AddressInfo).port
    const p = d.page
    await d.open('http://' + host + '/loop')
    const failed = p.locator('.page-frame.visible .load-failed')
    await expect(failed).toContainText('ERR_TOO_MANY_REDIRECTS')
    await failed.getByRole('button', { name: 'Details' }).click()
    await expect(failed).toContainText('may sign you out')
    await d.snap(info.outputPath('redirect-loop.png'))
    await failed.getByRole('button', { name: 'Try deleting your cookies' }).click()
    await expect(p.locator('.ws-site-details')).toBeVisible()
    await expect(p.locator('.ws-toprow h2')).toHaveText(host)
    expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('offline instructions clear on a successful retry without losing the address', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const id = await p
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  async function offline(enabled: boolean) {
    await d.app.evaluate(
      async ({ webContents }, { id, enabled }) => {
        const guest = webContents.fromId(id)!
        if (enabled) {
          guest.debugger.attach()
          await guest.debugger.sendCommand('Network.enable')
          await guest.debugger.sendCommand('Network.emulateNetworkConditions', {
            offline: true,
            latency: 0,
            downloadThroughput: -1,
            uploadThroughput: -1,
          })
        } else guest.debugger.detach()
      },
      { id, enabled },
    )
  }
  await applicationAction(d, 'dark')
  await offline(true)
  const failed = p.locator('.page-frame.visible .load-failed')
  try {
    await d.guest("location.assign('/')")
    await expect(failed).toContainText('ERR_INTERNET_DISCONNECTED')
    await expect(failed.getByRole('heading')).toHaveText('No internet')
    await expect(failed).toHaveCSS('background-color', 'rgb(32, 33, 36)')
    await d.snap(info.outputPath('offline.png'))
  } finally {
    await offline(false)
  }
  await failed.getByRole('button', { name: 'Reload' }).click()
  await d.ready('Hotel de Russie')
  await expect(failed).toHaveCount(0)
  expect(await d.guest('location.href')).toBe(d.url)
})

test('a refused connection offers details and edits the failed URL in the Command Bar', async ({
  desktop: d,
}, info) => {
  const server = createServer()
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/guide'
  await new Promise<void>((ok) => server.close(() => ok()))
  await d.skip()
  await d.open(url)
  const p = d.page
  const failed = p.locator('.page-frame.visible .load-failed')
  await expect(failed).toContainText('ERR_CONNECTION_REFUSED')
  await expect(failed).toContainText('127.0.0.1 refused to connect.')
  await d.snap(info.outputPath('connection-refused.png'))
  await failed.getByRole('button', { name: 'Checking the proxy and the firewall' }).click()
  await expect(failed.getByRole('button', { name: 'Hide details' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await failed.getByRole('button', { name: 'Edit Address' }).click()
  const input = p.getByRole('combobox', { name: /Search or Enter URL|Developer URL/ })
  await expect(input).toHaveValue(url)
  await input.fill(d.url)
  await input.press('Enter')
  await d.ready('Hotel de Russie')
  await expect(failed).toHaveCount(0)
})
