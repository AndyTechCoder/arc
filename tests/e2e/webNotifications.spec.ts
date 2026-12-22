import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { test as base, expect, primary } from './browser'
import { focusNativeWindow } from './nativeMenu'

const test = base.extend<{ clickNotice: (title: string) => Promise<void> }>({
  clickNotice: async ({ desktop: d }, use) => {
    const service = spawn(
      'dbus-run-session',
      ['--', '/usr/bin/python3', 'tests/e2e/fixtures/notifications.py'],
      { stdio: ['pipe', 'pipe', 'inherit'] },
    )
    const exit = once(service, 'exit')
    const lines = createInterface({ input: service.stdout })
    const notifications = new Map<string, number>()
    let address: string | undefined
    lines.on('line', (line) => {
      const row = JSON.parse(line)
      if (row.address) address = row.address
      if (row.title) notifications.set(row.title, row.id)
    })
    try {
      await expect.poll(() => !!address).toBe(true)
      await d.restart(address)
      expect(
        await d.app.evaluate(({ Notification }) => Notification.isSupported()),
        'Electron needs libnotify and a desktop notification service on the private bus',
      ).toBe(true)
      await d.skip()
      await d.open()
      await d.ready('Hotel de Russie')
      await d.guest('void Notification.requestPermission().then(v=>window.answer=v)')
      await d.page.locator('.permission .grant').click()
      await expect.poll(() => d.guest('window.answer')).toBe('granted')
      await use(async (title) => {
        await expect.poll(() => [...notifications.keys()]).toContain(title)
        service.stdin.write(String(notifications.get(title)) + '\n')
      })
    } finally {
      try {
        await d.shutdown()
      } finally {
        service.stdin.end()
        await exit
        lines.close()
      }
    }
  },
})

test.skip(process.platform !== 'linux', 'The private desktop notification service uses D-Bus')

test('a desktop notification selects its original live split pane in another Space', async ({
  desktop: d,
  clickNotice,
}) => {
  const page = d.page
  const source = await page.locator('.page-frame.active .web-container').getAttribute('data-page-id')
  const original = '[data-page-id="' + source + '"] webview'
  await d.guest(`document.querySelector("input").value="Rooftop terrace"
    window.events = []
    window.notice = new Notification("Rome")
    notice.onclick = e => events.push(e.isTrusted)
    notice.onshow = () => window.shown = true
    void 0`)
  await expect.poll(() => d.guest('window.shown')).toBe(true)
  await page.evaluate(() => window.arc.request('command', { id: 'splitLeft' }))
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await page.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(page.locator('.space-name').first()).toHaveText('Work')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const before = await d.snapshot()
  await d.guest('notice.dispatchEvent(new Event("click"))', original)
  await expect.poll(() => d.guest('events', original)).toEqual([false])
  await expect(page.locator('.space-name')).toHaveText('Work')
  await clickNotice('Rome')
  await expect.poll(() => d.guest('events', original)).toEqual([false, true])
  await d.ready('Hotel de Russie')
  await expect(page.locator('.page-frame.visible.split')).toHaveCount(2)
  expect(await d.guest('document.querySelector("input").value')).toBe('Rooftop terrace')
  expect(Object.keys((await d.snapshot()).items)).toEqual(Object.keys(before.items))
})

test('a notification follows its page to the new native window without reopening the address', async ({
  desktop: d,
  clickNotice,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Live transfers require native page views')
  const first = d.page
  expect(
    await d.guest(`class Update extends Notification {}
    window.notice = new Update('Dinner', {body: '8 pm', data: {guests: 2}})
    notice.onclick = () => window.received = true;
    [notice instanceof Notification, notice instanceof Update, Notification.prototype.constructor === Notification, notice.body, notice.data.guests]`),
  ).toEqual([true, true, true, '8 pm', 2])
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const destination = await second
  await expect(destination.locator('.command')).toBeVisible()
  await focusNativeWindow(d, destination)
  await destination.keyboard.press('Escape')
  await destination.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  d.page = destination
  await d.ready('Hotel de Russie')
  expect(await d.guest('notice.data.guests')).toBe(2)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await focusNativeWindow(d, first)
  await clickNotice('Dinner')
  await d.waitForWindowFocus(destination)
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.received')).toBe(true)
  await expect(first.locator('.side-row.current')).toContainText('Around Rome')
})

test('resetting the permission while a notice is displayed prevents it from taking focus', async ({
  desktop: d,
  clickNotice,
}) => {
  const page = d.page
  const source = await page.locator('.page-frame.active .web-container').getAttribute('data-page-id')
  const original = '[data-page-id="' + source + '"] webview'
  await d.guest(`window.notice = new Notification('Late arrival')
    notice.onclick = () => window.received = true
    notice.onshow = () => window.shown = true
    void 0`)
  await expect.poll(() => d.guest('window.shown')).toBe(true)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await page.evaluate(async (origin) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'remove', path: ['profiles', 0, 'sites', origin, 'permissions', 'notifications'] },
    ])
  }, new URL(d.url).origin)
  await expect.poll(() => d.guest('Notification.permission', original)).not.toBe('granted')
  await clickNotice('Late arrival')
  await expect.poll(() => d.guest('window.received', original)).toBe(true)
  await expect(page.locator('.side-row.current')).toContainText('Italian Gardens')
})

test('a real desktop click can open one destination from a background tab', async ({
  desktop: d,
  clickNotice,
}) => {
  const page = d.page
  const source = await page.locator('.page-frame.active .web-container').getAttribute('data-page-id')
  const original = '[data-page-id="' + source + '"] webview'
  await d.guest(`window.notice = new Notification('New postcard')
    notice.onclick = () => {
      window.opened = window.open('/elsewhere')
      window.extra = window.open('/next')
      window.result = [opened !== null, extra !== null]
    }
    notice.onshow = () => window.shown=true
    void 0`)
  await expect.poll(() => d.guest('window.shown')).toBe(true)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest('notice.dispatchEvent(new Event("click"));void 0', original)
  expect(await d.guest('result', original)).toEqual([false, false])
  await expect(page.locator('.today .tab')).toHaveCount(2)
  await clickNotice('New postcard')
  await expect.poll(() => d.guest('result', original)).toEqual([true, false])
  await d.ready('Around Rome')
  await expect(page.locator('.today .tab')).toHaveCount(3)
})
