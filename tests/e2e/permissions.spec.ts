import { test, expect } from './browser'
import { pick } from './nativeMenu'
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

test('the two-button permission card is inset from its page, sits below a toolbar and answers only on request', async ({
  desktop: d,
}, info) => {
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
  await expect(card).toHaveCSS('background-color', 'rgb(5, 6, 39)')
  await d.snap(info.outputPath('permission-card.png'))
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
  await d.guestClick('input')
  await expect(card).toBeVisible()
  expect(await d.guest('document.activeElement.tagName')).toBe('INPUT')
  await card.getByText('Not Now').click()
  await expect.poll(() => d.guest('window.answer')).toBe('denied')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await ask()
  await card.getByLabel('Change site permissions').click()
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
  const frame = (await p.locator('.page-frame.active .web-container').boundingBox())!
  const box = (await card.boundingBox())!
  expect([box.x, box.y]).toEqual([frame.x + 12, frame.y + 12])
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
  await p.getByLabel('Change site permissions').click()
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
      await web.getByRole('radio', { name: /Don’t allow sites/ }).check()
      await web.getByLabel('Remove ' + origin).click()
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
