import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { testCertificate } from './certificate'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

test.use({ mapSecureFixture: true })

test('the Command Bar opens a local IDN over HTTP and keeps the address spelling after the host', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  // Confine the test to loopback even if a regression chooses Search.
  await d.app.evaluate(
    ({ session }, id) =>
      session.fromPartition('persist:arc-' + id).setProxy({
        mode: 'fixed_servers',
        proxyRules: '127.0.0.1:1',
        proxyBypassRules: 'xn--bcher-kva.localhost.,xn--bcher-kva.localhost',
      }),
    profile,
  )
  const suffix = ':' + new URL(d.url).port + '/Admin?Page=One#Here'
  await d.open('Bücher。LocalHost.' + suffix)
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe('http://xn--bcher-kva.localhost.' + suffix)
  await expect(d.page.locator('.page-frame.active .dev-toolbar')).toBeVisible()
})

test('single-label addresses visit the local port and an invalid port stays in the field', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  // Only reach the loopback aliases configured for this fixture.
  await d.app.evaluate(
    ({ session }, id) =>
      session.fromPartition('persist:arc-' + id).setProxy({
        mode: 'fixed_servers',
        proxyRules: '127.0.0.1:1',
        proxyBypassRules: 'openwrt,xn--bcher-kva',
      }),
    profile,
  )
  const { port } = new URL(d.url)
  await d.open('openwrt:' + port)
  await d.ready('Hotel de Russie')
  expect(await d.guest('location.href')).toBe('http://openwrt:' + port + '/')
  const field = d.page.locator('.command input')
  await d.page.locator('.side-row.new-tab').click()
  const bad = 'openwrt:70000/admin?view=local'
  await field.fill(bad)
  await expect(d.page.locator('.command').getByRole('option')).toContainText('This link can’t be opened')
  await field.press('Enter')
  await expect(field).toHaveValue(bad)
  await field.press('Shift+Enter')
  await expect(field).toHaveValue(bad)
  await d.enter('bücher:' + port + '/next#reading')
  await d.ready('Italian Gardens')
  expect(await d.guest('location.href')).toBe('http://xn--bcher-kva:' + port + '/next#reading')
  expect(JSON.stringify(await d.snapshot())).not.toContain('view=local')
})

async function strict(d: Desktop) {
  await d.skip()
  // Resolve only the reserved fixture name to our loopback server and
  // keep every other non-local destination offline in this test Profile.
  await d.app.evaluate(
    ({ session }, id) =>
      session.fromPartition('persist:arc-' + id).setProxy({
        mode: 'fixed_servers',
        proxyRules: '127.0.0.1:1',
        proxyBypassRules: 'timetable.test',
      }),
    (await d.snapshot()).profiles[0].id,
  )
  await d.open('arc://settings/security')
  const panel = d.page.locator('.web-settings')
  const enable = panel.getByRole('switch', { name: 'Always use secure connections' })
  await expect(enable).not.toBeChecked()
  await enable.click()
  await expect(panel.getByRole('radio', { name: 'Warns you for insecure public sites' })).toBeChecked()
  await panel.getByRole('radio', { name: /Warns you for insecure public & private sites/ }).check()
  expect((await d.snapshot()).profiles[0].httpsFirst).toBe('strict')
}
test('only an explicit visit sends HTTP after an unsuccessful upgrade, and the next visit asks again', async ({
  desktop: d,
}, info) => {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.method + ' ' + req.url)
    res.setHeader('content-type', 'text/html')
    res.end('<title>Train timetable</title>Roma Termini')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    await strict(d)
    const p = d.page
    await d.snap(info.outputPath('secure-connections.png'))
    const origin = 'http://timetable.test:' + (server.address() as AddressInfo).port
    const address = origin + '/trains?line=four#station'
    await d.open(address)
    const failed = p.locator('.page-frame.visible .load-failed')
    await expect(failed).toContainText('This site doesn’t support a secure connection')
    await expect(failed).toContainText(new URL(address).host)
    await expect(failed).not.toContainText('line=four')
    await d.snap(info.outputPath('secure-warning.png'))
    expect(requests).toEqual([])
    await failed.getByRole('button', { name: 'Continue to site' }).click()
    await d.ready('Train timetable')
    expect(requests.filter((r) => r.includes('/trains'))).toEqual(['GET /trains?line=four'])
    expect(await d.guest('location.href')).toBe(address)
    // Continuing replaces the failed upgrade. Back must never lead to
    // a duplicate warning for the address the user just accepted.
    const history = await p
      .locator('.page-frame.active webview')
      .evaluate(async (v: Electron.WebviewTag) =>
        window.arc.request('guest', { id: v.getWebContentsId(), op: 'history' }),
      )
    expect(history).toMatchObject({ index: 0, entries: [{ url: address }] })
    await d.guest('location.assign("/trains?line=six")')
    await expect(failed.getByRole('button', { name: 'Continue to site' })).toBeVisible()
    expect(requests.filter((r) => r.includes('/trains'))).toEqual(['GET /trains?line=four'])
    await failed.getByRole('button', { name: 'Go back' }).click()
    await d.ready('Train timetable')
    expect(await d.guest('location.href')).toBe(address)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('an upgrade that reaches an untrusted HTTPS server never offers an HTTP alternative', async ({
  desktop: d,
}) => {
  let requests = 0
  const server = secureServer(await testCertificate(d.profile), (_, res) => {
    requests++
    res.end('Do not load')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    await strict(d)
    const port = (server.address() as AddressInfo).port
    await d.open('http://timetable.test:' + port + '/trains')
    const warning = d.page.locator('.page-frame.visible .load-failed')
    await expect(warning).toContainText('ERR_CERT_')
    await warning.getByRole('button', { name: 'Advanced' }).click()
    await expect(warning.locator('dd').first()).toHaveText('Fixture Railway')
    await expect(warning.getByRole('button', { name: /Continue|Proceed|Ignore/i })).toHaveCount(0)
    expect(requests).toBe(0)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('IPv6 keeps a dotted decimal tail out of search and visits the loopback server', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  // Only allow the local test server, even if a search was selected.
  await d.app.evaluate(
    ({ session }, id) =>
      session.fromPartition('persist:arc-' + id).setProxy({
        mode: 'fixed_servers',
        proxyRules: '127.0.0.1:1',
        proxyBypassRules: '[::ffff:7f00:1]',
      }),
    profile,
  )
  const { port } = new URL(d.url)
  const suffix = ':' + port + '/Admin?Page=One#Here'
  await d.page.locator('.side-row.new-tab').click()
  const field = d.page.locator('.command input')
  const row = d.page.locator('.result.selected')
  await field.fill('[::1]:8080')
  await expect(row).toContainText('Go to URL')
  const bad = '[::ffff:127.0.0.1]:65536/Admin'
  await field.fill(bad)
  await expect(row).toContainText('This link can’t be opened')
  await field.press('Enter')
  await expect(field).toHaveValue(bad)
  await field.fill('[::FFFF:127.0.0.1]' + suffix)
  await expect(row).toContainText('Go to URL')
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe('http://[::ffff:7f00:1]' + suffix)
})
