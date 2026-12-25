import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { testCertificate } from './certificate'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

test.use({ mapSecureFixture: true })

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
