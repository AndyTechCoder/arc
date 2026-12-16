import { test, expect } from './browser'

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
  await prompt.getByText('Block', { exact: true }).click()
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
