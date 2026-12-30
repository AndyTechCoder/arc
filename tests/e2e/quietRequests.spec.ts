import { test, expect, type Desktop } from './browser'

async function openChoices(d: Desktop, key: 'location' | 'notifications') {
  await d.open('arc://settings/content/' + key)
  const web = d.page.locator('.web-settings:visible')
  await expect(web).toHaveAttribute('data-route', 'content/' + key)
  return web
}

async function ask(d: Desktop) {
  await d.guest('window.answer=null;void Notification.requestPermission().then(v=>window.answer=v)')
}
const pending = (d: Desktop) =>
  d.page.getByRole('button', { name: 'Review notification request' }).first()

test('request display survives restart independently for Location and Notifications and hides while blocked', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const web = await openChoices(d, 'location')
  await expect(
    web.getByRole('radio', { name: 'Collapse unwanted requests (recommended)' }),
  ).toBeChecked()
  await web.getByRole('radio', { name: 'Expand all requests' }).check()
  await web.screenshot({ path: info.outputPath('location-request-display.png') })
  await openChoices(d, 'notifications')
  await expect(
    web.getByRole('radio', { name: 'Collapse unwanted requests (recommended)' }),
  ).toBeChecked()
  await web.getByRole('radio', { name: 'Collapse all requests in the address bar' }).check()
  await web.getByRole('radio', { name: "Don't allow sites to send notifications" }).check()
  await expect(web.getByRole('radiogroup', { name: 'How to show requests' })).toHaveCount(0)
  await web.getByRole('radio', { name: 'Sites can ask to send notifications' }).check()
  await expect(
    web.getByRole('radio', { name: 'Collapse all requests in the address bar' }),
  ).toBeChecked()
  const choices = () => d.snapshot().then((s) => s.profiles[0].requestPresentation)
  const expected = { geolocation: 'expand', notifications: 'quiet' }
  await expect.poll(choices).toEqual(expected)
  await d.shutdown()
  await d.launch()
  expect(await choices()).toEqual(expected)
  const again = await openChoices(d, 'notifications')
  await expect(
    again.getByRole('radio', { name: 'Collapse all requests in the address bar' }),
  ).toBeChecked()
  await again.getByRole('radio', { name: 'Collapse unwanted requests (recommended)' }).check()
  await expect.poll(choices).toEqual({ geolocation: 'expand' })
})

test('a collapsed notification waits at its own address without stopping browsing and expires on navigation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const web = await openChoices(d, 'notifications')
  await web.getByRole('radio', { name: 'Collapse all requests in the address bar' }).check()
  await d.open()
  await d.ready('Hotel de Russie')
  const prompt = d.page.locator('.permission')
  const origin = new URL(d.url).origin
  const badge = pending(d)
  await ask(d)
  await expect(badge).toBeVisible()
  await expect(prompt).toHaveCount(0)
  await d.snap(info.outputPath('quiet-request.png'))
  await d.guestClick('input')
  expect(await d.guest('document.activeElement.tagName')).toBe('INPUT')
  expect(await d.guest('window.answer')).toBe(null)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(badge).toHaveCount(0)
  await expect(prompt).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await ask(d)
  await badge.click()
  await expect(prompt).toContainText('Allow ' + new URL(origin).host + ' to send notifications?')
  await expect(badge).toHaveCount(0)
  expect(await d.guest('window.answer')).toBe(null)
  await prompt.getByText('Not Now').click()
  await expect.poll(() => d.guest('window.answer')).toBe('denied')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
})

test('three explicit dismissals collapse the next request, an allowed request resets the session count', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const card = d.page.locator('.permission')
  const badge = pending(d)
  for (let i = 0; i < 3; i++) {
    await ask(d)
    await expect(card).toBeVisible()
    await card.getByText('Not Now').click()
    await expect.poll(() => d.guest('window.answer')).toBe('denied')
  }
  await ask(d)
  await expect(badge).toBeVisible()
  await expect(card).toHaveCount(0)
  await badge.click()
  await card.getByText('Allow', { exact: true }).click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('window.answer')).toBe('granted')
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions).toBeUndefined()
  await ask(d)
  await expect(card).toBeVisible()
  await expect(badge).toHaveCount(0)
  await card.getByText('Not Now').click()
})

test('a collapsed request remains attached to its own split and can be reviewed after switching panes', async ({
  desktop: d,
}) => {
  await d.skip()
  const web = await openChoices(d, 'notifications')
  await web.getByRole('radio', { name: 'Collapse all requests in the address bar' }).check()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const badge = d.page.locator('.sidebar .quiet-request')
  const card = d.page.locator('.permission')
  await ask(d)
  await expect(badge).toBeVisible()
  await d.page.locator('.pane-chip').first().click()
  await expect(badge).toHaveCount(0)
  await expect(card).toHaveCount(0)
  await d.page.locator('.pane-chip').last().click()
  await badge.click()
  await expect(card).toBeVisible()
  expect(await d.guest('window.answer')).toBe(null)
  await card.getByText('Not Now').click()
  await expect.poll(() => d.guest('window.answer')).toBe('denied')
})

test('a waiting location request leaves ordinary notification prompts live on the same page', async ({
  desktop: d,
}) => {
  await d.skip()
  const web = await openChoices(d, 'location')
  await web.getByRole('radio', { name: 'Collapse all requests in the address bar' }).check()
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  // No location provider is required. The fixture has a synthetic position
  // and asks only for the denial result.
  await d.app.evaluate(async ({ webContents }, id) => {
    const view = webContents.fromId(id)!
    view.debugger.attach()
    await view.debugger.sendCommand('Emulation.setGeolocationOverride', {
      latitude: 0,
      longitude: 0,
      accuracy: 10,
    })
  }, id)
  try {
    await d.guest(
      "window.geo=null;navigator.geolocation.getCurrentPosition(()=>window.geo='granted',()=>window.geo='denied');void 0",
    )
    const badge = d.page.getByRole('button', { name: 'Review location request' }).first()
    const card = d.page.locator('.permission')
    await expect(badge).toBeVisible()
    await expect(card).toHaveCount(0)
    await ask(d)
    await expect(card).toContainText('send notifications')
    await card.getByText('Not Now').click()
    await expect.poll(() => d.guest('window.answer')).toBe('denied')
    expect(await d.guest('window.geo')).toBe(null)
    await badge.click()
    await expect(card).toContainText('location')
    await card.getByText('Not Now').click()
    await expect.poll(() => d.guest('window.geo')).toBe('denied')
    await expect(badge).toHaveCount(0)
  } finally {
    await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.debugger.detach(), id)
  }
})
