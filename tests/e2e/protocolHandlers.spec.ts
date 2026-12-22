import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

const message = 'mailto:hello@example.test?subject=Arc%20on%20Mac&body=One%20%26%20two'
async function site(d: Desktop, url = d.url) {
  await d.open(url)
  await d.ready('Hotel de Russie')
  return d.page.locator('.permission.protocol-handler')
}
async function enroll(d: Desktop, scheme = 'mailto', template = '/next?open=%s') {
  await d.guest(
    'navigator.registerProtocolHandler(' + JSON.stringify(scheme) + ',' + JSON.stringify(template) + ')',
  )
}
async function follow(d: Desktop, url: string, id = '#link') {
  await d.guest('document.querySelector(' + JSON.stringify(id) + ').href=' + JSON.stringify(url))
  await d.guestClick(id)
}

test('direct mail links use the chosen web app after restart, including links in new tabs', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  await d.skip()
  const card = await site(d)
  const { origin, host } = new URL(d.url)
  await enroll(d)
  await expect(card).toHaveAccessibleName('Allow ' + host + ' to open all email links?')
  await d.snap(info.outputPath('mail-handler.png'))
  // The registering document can own keyboard focus before the first
  // click. Deliver Escape through Electron's actual guest input path.
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].sites[origin]?.handlers).toBeUndefined()
  await enroll(d)
  await card.getByRole('button', { name: 'Allow' }).click()
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.handlers)
    .toEqual([{ scheme: 'mailto', state: 'default', url: origin + '/next?open=%s' }])
  await d.restart()
  await site(d)
  const n = await d.page.locator('.today .tab').count()
  await follow(d, message)
  const address = origin + '/next?open=' + encodeURIComponent(message)
  await expect.poll(() => d.guest('location.href').catch(() => undefined)).toBe(address)
  await expect(d.page.locator('.today .tab')).toHaveCount(n)
  await follow(d, message + '2', '#new')
  await expect.poll(() => d.guest('location.href').catch(() => undefined)).toBe(address + '2')
  await expect(d.page.locator('.today .tab')).toHaveCount(n + 1)
  await expect(d.page.locator('.permission')).toHaveCount(0)
})

test('web calendar providers require confirmation to replace each other and can be changed in Site settings', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const card = await site(d)
  const { host, origin } = new URL(d.url)
  const other = new URL(d.url.replace('127.0.0.1', 'localhost'))
  await enroll(d, 'webcal')
  await card.getByRole('button', { name: 'Allow' }).click()
  await site(d, other.href)
  await enroll(d, 'webcal')
  await expect(card).toHaveAccessibleName(
    'Allow ' + other.host + ' to open all web calendar links instead of ' + host + '?',
  )
  await card.getByRole('button', { name: 'Allow' }).click()
  await d.open('arc://settings/content')
  const prefs = d.page.locator('.web-settings')
  await prefs.getByRole('button', { name: 'Protocol handlers' }).click()
  await expect(prefs).toHaveAttribute('data-route', 'handlers')
  const provider = (name: string) =>
    d.page.getByRole('button', { name: 'More actions for ' + name, exact: true })
  await expect(prefs.locator('.ws-row').filter({ has: provider(other.host) })).toContainText('(Default)')
  await d.snap(info.outputPath('webcal-settings.png'))
  await pick(d, () => provider(host).click(), ['Set as default'])
  await expect(prefs.locator('.ws-row').filter({ has: provider(host) })).toContainText('(Default)')
  await pick(d, () => provider(other.host).click(), ['Remove'])
  await expect(provider(other.host)).toHaveCount(0)
  await site(d, other.href)
  const calendar = 'webcal://example.test/rome.ics'
  await follow(d, calendar)
  await expect
    .poll(() => d.guest('location.href').catch(() => undefined))
    .toBe(origin + '/next?open=' + encodeURIComponent(calendar))
})

test('a provider cannot register cross-origin, clear a user block, or take an unapproved link', async ({
  desktop: d,
}) => {
  await d.skip()
  const card = await site(d)
  const { origin, host } = new URL(d.url)
  expect(
    await d.guest(`[['https','/open?url=%s'],['arc','/settings?%s'],['mailto','https://other.invalid/%s'],['web+maps','/missing']].map(args=>{
   try{navigator.registerProtocolHandler(...args);return 'allowed'}catch(e){return e.name}
 })`),
  ).toEqual(['SecurityError', 'SecurityError', 'SecurityError', 'SyntaxError'])
  await enroll(d, 'web+maps')
  await card.getByRole('button', { name: 'Block' }).click()
  await d.guest("navigator.unregisterProtocolHandler('web+maps','/next?open=%s')")
  await enroll(d, 'web+maps', '/elsewhere?%s')
  await d.guest("void document.querySelector('#link').click()")
  await d.ready('Italian Gardens')
  await expect(card).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].sites[origin]?.handlers).toEqual([
    { scheme: 'web+maps', state: 'blocked' },
  ])
  await d.open('arc://settings/handlers')
  const prefs = d.page.locator('.web-settings')
  await prefs.getByRole('button', { name: 'Remove ' + host + ' for web+maps' }).click()
  await expect(prefs.getByText('Not allowed to handle protocols')).toHaveCount(0)
  await prefs.getByRole('radio', { name: "Don't allow sites to handle protocols" }).check()
  await site(d)
  await enroll(d, 'web+maps')
  await follow(d, 'web+maps:rome')
  await expect(card).toHaveCount(0)
  expect(await d.guest('location.href')).toBe(d.url)
  expect((await d.snapshot()).profiles[0].sites[origin]?.handlers).toBeUndefined()
})

test('changing tabs cancels registration and only exact unregistration retires a provider', async ({
  desktop: d,
}) => {
  await d.skip()
  const card = await site(d)
  const { origin } = new URL(d.url)
  await enroll(d, 'web+maps')
  await expect(card).toBeVisible()
  await d.page.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
  await expect(card).toHaveCount(0)
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await d.ready('Hotel de Russie')
  await expect(card).toHaveCount(0)
  await enroll(d, 'web+maps')
  await card.getByRole('button', { name: 'Allow' }).click()
  await d.guest("navigator.unregisterProtocolHandler('web+maps','/elsewhere?%s')")
  await follow(d, 'web+maps:rome')
  await expect
    .poll(() => d.guest('location.href').catch(() => undefined))
    .toBe(origin + '/next?open=web%2Bmaps%3Arome')
  await d.guest("navigator.unregisterProtocolHandler('web+maps','/next?open=%s')")
  await expect.poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.handlers).toBeUndefined()
})

test('an Incognito window does not route mail to a Profile website or offer to replace it', async ({
  desktop: d,
}) => {
  await d.skip()
  const card = await site(d)
  await enroll(d)
  await card.getByRole('button', { name: 'Allow' }).click()
  await d.app.evaluate(({ app }) => {
    app.getApplicationNameForProtocol = () => 'Local Mail'
  })
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await next
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await enroll(d, 'webcal')
  await follow(d, message)
  await expect(d.page.locator('.permission.app-link')).toContainText('Local Mail')
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.permission')).toHaveCount(0)
  expect(await d.guest('location.href')).toBe(d.url)
})
