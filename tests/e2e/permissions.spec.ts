import { test, expect, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { askSiteAccess } from './sitePermission'

test('a permission prompt belongs to its page and expires on document navigation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const prompt = p.locator('.permission')
  const ask = async () => {
    await d.guest('void Notification.requestPermission().then(v=>window.answer=v)')
    await expect(prompt).toContainText('send notifications')
  }
  await ask()
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(prompt).toHaveCount(0)
  const origin = new URL(d.url).origin
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await ask()
  await p.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
  await expect(prompt).toHaveCount(0)
  await p.locator('.side-row').filter({ hasText: 'Italian Gardens' }).first().click()
  await expect(prompt).toContainText('send notifications')
  await pick(d, prompt.getByLabel('Permission options'), ['Block'], false, 'left')
  await expect.poll(() => d.guest('window.answer')).toBe('denied')
  expect((await d.snapshot()).profiles[0].sites[origin].permissions?.notifications).toBe('deny')
  await d.restart()
  await d.ready('Italian Gardens')
  expect(await d.guest('Notification.requestPermission()')).toBe('denied')
  await expect(d.page.locator('.permission')).toHaveCount(0)
})

test('site controls clear cookies and cache only for the selected origin', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const entry = 'fetch("/cached").then(r=>r.text())'
  const store = 'localStorage.setItem("note","first");document.cookie="first=yes"'
  await d.guest(store)
  const first = await d.guest(entry)
  expect(await d.guest(entry)).toBe(first)
  const original = await d.page.locator('.page-frame.active .web-container').getAttribute('data-page-id')
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.open(other)
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('location.href')).toBe(other)
  await d.guest('localStorage.setItem("note","other");document.cookie="other=yes"')
  const second = await d.guest(entry)
  expect(second).not.toBe(first)
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate((arg) => window.arc.request('clear', { ...arg, kinds: ['cookies', 'cache'] }), {
    profileId,
    origin: new URL(d.url).origin,
  })
  const current = '[localStorage.getItem("note"),document.cookie]'
  expect(await d.guest(current)).toEqual(['other', 'other=yes'])
  expect(await d.guest(entry)).toBe(second)
  const firstGuest = '[data-page-id="' + original + '"] webview'
  expect(await d.guest(current, firstGuest)).toEqual([null, ''])
  expect(await d.guest(entry, firstGuest)).not.toBe(first)
})

async function expectAnchor(d: Desktop) {
  const button = d.page.locator('[data-permission-open]')
  await expect(button).toBeVisible()
  const pin = await button.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      center: rect.left + rect.width / 2,
      bottom: el.closest('.address, .page-toolbar')!.getBoundingClientRect().bottom,
    }
  })
  const popover = d.page.locator('.permission-anchor')
  const box = (await popover.boundingBox())!
  const tip = Number(await popover.locator('.popover-surface').getAttribute('data-tip-x'))
  expect(box.x + tip).toBeCloseTo(pin.center, 0)
  expect(box.y).toBeCloseTo(pin.bottom + 9, 0)
  expect(box.width).toBe(236)
  expect(box.x).toBeGreaterThanOrEqual(3)
  expect(box.x + box.width).toBeLessThanOrEqual((await d.page.evaluate(() => innerWidth)) - 3)
  return box
}

test('camera and microphone point to the site sliders and follow a change of toolbar without granting access', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  // The host and the three-line question match the reference. The page and
  // both devices are supplied entirely by the test.
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle(
        'https',
        () =>
          new Response(
            '<!doctype html><title>Call</title><style>body{background:#aaa;font:21px sans-serif}</style><body>Meeting room</body>',
            { headers: { 'Content-Type': 'text/html' } },
          ),
      )
  }, profileId)
  const origin = 'https://meet.google.com'
  await d.open(origin)
  await d.ready('Call')
  await applicationAction(d, 'dark')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest(
    "window.answer=null;void navigator.mediaDevices.getUserMedia({video:true,audio:true}).then(s=>{window.answer='granted';s.getTracks().forEach(t=>t.stop())},e=>window.answer=e.name)",
  )
  const card = p.locator('.permission')
  await expect(card).toHaveAccessibleName('Allow meet.google.com to access your camera, microphone?')
  await expect(p.locator('.sidebar .url-actions')).toHaveCSS('opacity', '1')
  await expect(card).toHaveCSS('color', 'rgba(255, 255, 255, 0.67)')
  await d.snap(info.outputPath('permission-camera.png'))
  const box = await expectAnchor(d)
  expect(box.height).toBe(119)
  expect(await card.locator('.permission-badge').boundingBox()).toEqual({
    x: box.x + 10,
    y: box.y + 10,
    width: 32,
    height: 32,
  })
  expect(await card.locator('h3').boundingBox()).toEqual({
    x: box.x + 50,
    y: box.y + 10,
    width: 176,
    height: 51,
  })
  for (const [index, name] of ['Not Now', 'Allow'].entries()) {
    expect(await card.getByRole('button', { name, exact: true }).boundingBox()).toEqual({
      x: box.x + 10 + index * 112,
      y: box.y + 77,
      width: 104,
      height: 32,
    })
  }
  await applicationAction(d, 'toolbar')
  await expect(p.locator('.page-toolbar .site-trigger[data-permission-open]')).toBeVisible()
  await d.snap(info.outputPath('permission-camera-toolbar.png'))
  await expectAnchor(d)
  await p.mouse.move(521, 375)
  await applicationAction(d, 'sidebar')
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await applicationAction(d, 'toolbar')
  await expect(card.getByLabel('Change site permissions')).toBeVisible()
  await expect(p.locator('[data-permission-open]')).toHaveCount(0)
  expect(await d.guest('window.answer')).toBeNull()
  await applicationAction(d, 'sidebar')
  await expect(p.locator('.sidebar .site-trigger[data-permission-open]')).toBeVisible()
  await d.snap(info.outputPath('permission-camera-restored.png'))
  await expectAnchor(d)
  expect(await d.guest('window.answer')).toBeNull()
  await card.getByText('Not Now').click()
  await expect.poll(() => d.guest('window.answer')).toBe('NotAllowedError')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await expect(p.locator('[data-permission-open]')).toHaveCount(0)
})

test('Little Arc keeps the inset permission card below its toolbar', async ({ desktop: d }, info) => {
  await d.skip()
  const main = d.page
  const opened = d.app.waitForEvent('window')
  await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
  try {
    const p = (d.page = await opened)
    await d.ready('Hotel de Russie')
    await d.guest('void Notification.requestPermission().then(v=>window.answer=v)')
    const card = p.locator('.permission')
    await expect(card).toBeVisible()
    await expect(card).toHaveCSS('background-color', 'rgb(5, 6, 39)')
    await d.snap(info.outputPath('permission-card-little.png'))
    const frame = (await p.locator('.page-frame.active .web-container').boundingBox())!
    const box = (await card.boundingBox())!
    expect(box).toEqual({ x: frame.x + 12, y: frame.y + 12, width: 232, height: 126 })
    expect(await card.locator('.permission-badge').boundingBox()).toEqual({
      x: box.x + 16,
      y: box.y + 20,
      width: 24,
      height: 24,
    })
    for (const [index, name] of ['Not Now', 'Allow'].entries()) {
      const button = card.getByRole('button', { name, exact: true })
      expect(await button.boundingBox()).toEqual({
        x: box.x + 16 + index * 104,
        y: box.y + 78,
        width: 96,
        height: 32,
      })
    }
    await expect(card.getByLabel('Change site permissions')).toBeVisible()
    await card.getByText('Not Now').click()
    await expect.poll(() => d.guest('window.answer')).toBe('denied')
  } finally {
    d.page = main
  }
})

test('the two-button permission popover answers only on request', async ({ desktop: d }, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const origin = new URL(d.url).origin
  const card = p.locator('.permission')
  const ask = async () => {
    await d.guest('window.answer=null;void Notification.requestPermission().then(v=>window.answer=v)')
    await expect(card).toBeVisible()
    await expect(card).toContainText('Allow ' + new URL(origin).host + ' to send notifications?')
  }
  await ask()
  await d.snap(info.outputPath('permission-card.png'))
  await expectAnchor(d)
  await d.guestClick('input')
  await expect(card).toBeVisible()
  expect(await d.guest('document.activeElement.tagName')).toBe('INPUT')
  await card.getByText('Not Now').click()
  await expect.poll(() => d.guest('window.answer')).toBe('denied')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await ask()
  await pick(d, card.getByLabel('Permission options'), ['Change site permissions…'], false, 'left')
  await expect(p.locator('.site-permissions')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(card).toBeVisible()
  await card.getByText('Allow', { exact: true }).click()
  await expect.poll(() => d.guest('window.answer')).toBe('granted')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions?.notifications).toBe('allow')
})

test('a request in the second split follows its own page and stays unanswered behind the other pane', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const p = d.page
  await d.guest('void Notification.requestPermission().then(v=>window.answer=v)')
  const card = p.locator('.permission')
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('permission-split.png'))
  await expectAnchor(d)
  await p.locator('.pane-chip').first().click()
  await expect(card).toHaveCount(0)
  await p.locator('.pane-chip').last().click()
  await expect(card).toBeVisible()
  expect(await d.guest('window.answer')).toBeUndefined()
  await pick(d, card, ['Allow Once'])
  await expect.poll(() => d.guest('window.answer')).toBe('granted')
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions).toBeUndefined()
})

test('a decision made from the lock resolves the open question exactly once', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    'window.answers=[]; void Notification.requestPermission().then(v=>window.answers.push(v))',
  )
  const p = d.page
  await pick(d, p.locator('.permission'), ['Change site permissions…'])
  const choices = p.locator('.site-permissions')
  await choices.getByLabel('Notifications').selectOption('deny')
  await expect.poll(() => d.guest('window.answers')).toEqual(['denied'])
  await p.keyboard.press('Escape')
  await expect(p.locator('.permission')).toHaveCount(0)
  expect(await d.guest('window.answers')).toEqual(['denied'])
})

for (const [permission, route, label] of [
  ['window-management', 'windowManagement', 'manage windows on all your displays'],
  ['idle-detection', 'idleDetection', 'know when you’re using this device'],
] as const) {
  test(
    permission + ' asks on the active page and respects the Profile setting after restart',
    async ({ desktop: d }, info) => {
      await d.skip()
      await d.open()
      await d.ready('Hotel de Russie')
      const origin = new URL(d.url).origin
      const ask = () => askSiteAccess(d, permission)
      await ask()
      const prompt = d.page.locator('.permission')
      await expect(prompt).toContainText(label)
      await d.snap(info.outputPath(route + '-prompt.png'))
      await prompt.getByText('Allow', { exact: true }).click()
      await expect.poll(() => d.guest('window.answer')).toBe('granted')
      expect((await d.snapshot()).profiles[0].sites[origin].permissions?.[permission]).toBe('allow')
      await d.open('arc://settings/content/' + route)
      const web = d.page.locator('.web-settings')
      await expect(web.getByText(origin, { exact: true })).toBeVisible()
      await web.getByRole('radio', { name: /Don't allow sites/ }).check()
      await web.getByRole('button', { name: 'More actions for ' + origin }).click()
      await web.getByRole('menuitem', { name: 'Remove' }).click()
      await expect
        .poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.permissions?.[permission])
        .toBeUndefined()
      await d.restart()
      await d.open()
      await d.ready('Hotel de Russie')
      await ask()
      await expect.poll(() => d.guest('window.answer')).toMatch(/^(denied|NotAllowedError)$/)
      await expect(d.page.locator('.permission')).toHaveCount(0)
    },
  )
}
