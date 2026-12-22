import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect } from './browser'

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
