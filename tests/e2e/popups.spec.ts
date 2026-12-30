import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, mod, type Desktop } from './browser'
import { pick, applicationAction } from './nativeMenu'

async function begin(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  return d.page.locator('.sidebar .address').getByRole('button', { name: 'Pop-ups Blocked' })
}

const quiet = (d: Desktop, script: string) =>
  d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((node, js) => (node as Electron.WebviewTag).executeJavaScript(js, false), script)

test('unsolicited tabs and windows stay on the page until a single web address is chosen', async ({
  desktop: d,
}, info) => {
  const button = await begin(d)
  const p = d.page
  const windows = () => d.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.id))
  const before = await windows()
  expect(
    await quiet(
      d,
      `[
    window.open('/next')===null,
    window.open('/elsewhere','offer','width=320,height=270')===null,
    window.open()===null,
  ]`,
    ),
  ).toEqual([true, true, true])
  await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (3)')
  expect(await windows()).toEqual(before)
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await quiet(d, "history.pushState(null,'','#section');void 0")
  await expect(button).toBeVisible()
  await p.mouse.move(380, 185)
  const rest = await button.boundingBox()
  await d.snap(info.outputPath('blocked-popup.png'))
  await button.hover()
  await expect(p.locator('.sidebar .url-actions')).toHaveCSS('opacity', '1')
  expect(await button.boundingBox()).toEqual(rest)
  await pick(d, button, [d.url + 'next'], false, 'left')
  await d.ready('Italian Gardens')
  expect(await d.guest('!opener')).toBe(true)
  await expect(button).toHaveCount(0)
  await expect(p.locator('.today .tab')).toHaveCount(2)
  await applicationAction(d, 'close')
  await d.ready('Hotel de Russie')
  await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (2)')
  await pick(d, button, ['Keep Blocking'], false, 'left')
  await expect(button).toHaveCount(0)
  await expect(p.locator('.today .tab')).toHaveCount(1)
  expect(
    (await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions?.popups,
  ).toBeUndefined()
})

test('one click opens one child and a new document clears the old blocked list', async ({
  desktop: d,
}) => {
  const button = await begin(d)
  await quiet(
    d,
    `
    document.getElementById('link').onclick=e=>{
      e.preventDefault()
      window.first=window.open('/next')
      window.second=window.open('/elsewhere')
    }
    void 0`,
  )
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.today .tab')).toHaveCount(2)
  await d.page.keyboard.press(mod + '+w')
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.second === null')).toBe(true)
  await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (1)')
  await quiet(d, "document.getElementById('link').onclick=null;void 0")
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(button).toHaveCount(0)
  expect(await quiet(d, "window.open('/elsewhere')===null")).toBe(true)
  await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (1)')
  await d.guest("document.getElementById('new').focus()")
  await d.guestKey('Enter')
  await d.ready('Around Rome')
})

test('Always Allow is per site, applies to the next attempt and respects the Profile setting', async ({
  desktop: d,
}) => {
  const button = await begin(d)
  const p = d.page
  const { host, origin } = new URL(d.url)
  expect(await quiet(d, "window.open('/next')===null")).toBe(true)
  await pick(d, button, ['Always Allow Pop-ups from ' + host], false, 'left')
  await expect(button).toHaveCount(0)
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.permissions?.popups)
    .toBe('allow')
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await quiet(d, "window.open('/next');void 0")
  await d.ready('Italian Gardens')
  await d.open('arc://settings/content/popups')
  const settings = p.locator('.web-settings')
  const block = settings.getByRole('radio', { name: "Don't allow sites to send pop-ups" })
  await expect(block).toBeChecked()
  const choice = settings.getByLabel('Permission for ' + origin)
  await expect(choice).toHaveAccessibleDescription(/^Allowed to /)
  await choice.getByRole('button', { name: 'More actions for ' + origin }).click()
  await settings.getByRole('menuitem', { name: 'Block' }).click()
  await expect(choice).toHaveAccessibleDescription(/^Not allowed to /)
  await settings.getByRole('radio', { name: 'Sites can send pop-ups', exact: true }).check()
  await expect.poll(async () => (await d.snapshot()).profiles[0].allowPopups).toBe(true)
  await p.keyboard.press(mod + '+w')
  await d.ready('Italian Gardens')
  expect(await quiet(d, "window.open('/next')===null")).toBe(true)
  await expect(button).toBeVisible()
  await d.open('arc://settings/content/popups')
  await settings.getByRole('button', { name: 'More actions for ' + origin }).click()
  await settings.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(choice).toHaveCount(0)
  await p.keyboard.press(mod + '+w')
  await d.ready('Italian Gardens')
  await quiet(d, "window.open('/elsewhere');void 0")
  await d.ready('Around Rome')
})

test('a blocked form is not submitted or replayed and the queue is bounded', async ({ desktop: d }) => {
  const button = await begin(d)
  const requests: string[] = []
  const receiver = createServer((req, res) => {
    requests.push(req.method ?? '')
    res.end('received')
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  try {
    const port = (receiver.address() as AddressInfo).port
    await quiet(
      d,
      `
    document.body.insertAdjacentHTML('afterbegin','<form method="post" target="_blank" action="http://127.0.0.1:${port}/next"><input name="message" value="Do not submit"></form>')
    document.querySelector('form').submit()
  `,
    )
    await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (1)')
    expect(JSON.stringify(await d.snapshot())).not.toContain('Do not submit')
    expect(
      await quiet(
        d,
        "Array.from({length:40},(_,i)=>window.open('/next?offer='+i)===null).every(Boolean)",
      ),
    ).toBe(true)
    await expect(button).toHaveAttribute('data-tip', 'Pop-ups Blocked (25+)')
    await pick(d, button, ['Always Allow Pop-ups from ' + new URL(d.url).host], false, 'left')
    await expect(button).toHaveCount(0)
    await expect(d.page.locator('.today .tab')).toHaveCount(1)
    expect(await d.guest("document.querySelector('form input').value")).toBe('Do not submit')
    expect(requests).toEqual([])
  } finally {
    receiver.close()
    receiver.closeAllConnections()
  }
})

test('a clicked site-sized window keeps its viewport, opener and script close', async ({
  desktop: d,
}) => {
  const button = await begin(d)
  const main = d.page
  await quiet(
    d,
    `
    document.getElementById('link').onclick=e=>{
      e.preventDefault()
      window.child=window.open('/elsewhere','directions','popup,width=430,height=220,left=90,top=90')
    }
    void 0`,
  )
  const next = d.app.waitForEvent('window')
  await d.guestClick('#link')
  const popup = await next
  await expect(popup).toHaveTitle('Around Rome')
  const frame = await d.app.browserWindow(popup)
  try {
    expect(await frame.evaluate((w) => w.getContentSize())).toEqual([430, 220])
    expect(await popup.evaluate(() => window.opener?.child === window)).toBe(true)
    expect(await popup.evaluate(() => typeof window.arc)).toBe('undefined')
    const closed = popup.waitForEvent('close')
    await popup.evaluate(() => window.close()).catch(() => {})
    await closed
  } finally {
    await frame.dispose()
  }
  await expect(button).toHaveCount(0)
  await expect(main.locator('.today .tab')).toHaveCount(1)
  await d.ready('Hotel de Russie')
})
