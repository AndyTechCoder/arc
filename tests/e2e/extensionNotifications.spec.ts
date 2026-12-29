import { test, expect, type Desktop } from './browser'
import { installNotebook, notebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

const worker = `
const events = []
const api = chrome.notifications
api?.onPermissionLevelChanged?.addListener(level=>events.push(['permission',level]))
api?.onClicked?.addListener(id => events.push(['clicked',id]))
api?.onButtonClicked?.addListener((id,which) => events.push(['button',id,which]))
api?.onClosed?.addListener((id,user) => events.push(['closed',id,user]))
chrome.runtime.onMessage.addListener((message,_sender,send) => {
  if(message === 'events') {send(events);return}
  if(!api?.create) {send('absent'); return}
  if(message === 'list') {api.getAll(send);return true}
  if(message === 'permission') {api.getPermissionLevel(send);return true}
  api.create(message,id => send(id))
  return true
})`

const note = {
  type: 'basic' as const,
  title: 'Reminders',
  message: 'A postcard from Rome',
  iconUrl:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  silent: true,
}

type Recorder = typeof globalThis & { notices: Electron.Notification[]; closedNotices: number }

// The real Electron objects remain in the browser process. Intercept
// delivery before macOS can display an alert or ask for system permission.
async function intercept(d: Desktop) {
  await d.app.evaluate(({ Notification }) => {
    const log = globalThis as Recorder
    log.notices = []
    log.closedNotices = 0
    Notification.isSupported = () => true
    Notification.prototype.show = function () {
      log.notices.push(this)
    }
    Notification.prototype.close = function () {
      log.closedNotices++
      this.emit('close', {} as Electron.Event)
    }
  })
}

test('two reminders from a worker get distinct ids and a Chrome notification map', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['notifications'])
  await intercept(d)
  const send = (payload: string | typeof note) =>
    page.evaluate((x) => chrome.runtime.sendMessage(x), payload)
  expect(await send('permission')).toBe('granted')
  const first = await send(note)
  const second = await send({ ...note, title: 'Second' })
  expect(typeof first).toBe('string')
  expect(first).toBeTruthy()
  expect(second).toBeTruthy()
  expect(second).not.toEqual(first)
  expect(await send('list')).toEqual({ [first]: true, [second]: true })
})

test('notification permission is scoped to the declaring extension', async ({ desktop: d }) => {
  const page = await notebook(d, false, worker, ['tabs'])
  await intercept(d)
  expect(await page.evaluate(() => typeof chrome.notifications?.create)).toBe('undefined')
  expect(await page.evaluate(() => chrome.runtime.sendMessage('permission'))).toBe('absent')
})

function message(page: Page, what: string) {
  return page.evaluate((what) => chrome.runtime.sendMessage(what), what)
}
function create(page: Page, id = 'today') {
  return page.evaluate(
    ({ id, note }) =>
      new Promise((resolve) => {
        chrome.notifications.create(
          id,
          { ...note, buttons: [{ title: 'Done' }, { title: 'Later' }] },
          (result) => resolve(chrome.runtime.lastError?.message ?? result),
        )
      }),
    { id, note },
  )
}

test('updates preserve a single notification and route native actions, click and close to its worker', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['notifications'])
  await intercept(d)
  expect(await create(page)).toBe('today')
  await writeFile(
    join(d.profile, 'Notebook', 'symbol.png'),
    Buffer.from(note.iconUrl.split(',')[1], 'base64'),
  )
  expect(
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          chrome.notifications.update(
            'today',
            {
              message: 'The Borghese Gardens',
              silent: false,
              iconUrl: chrome.runtime.getURL('symbol.png'),
            },
            resolve,
          ),
        ),
    ),
  ).toBe(true)
  expect(await message(page, 'list')).toEqual({ today: true })
  const visible = await d.app.evaluate(() => {
    const [old, current] = (globalThis as Recorder).notices
    old.emit('click', {})
    old.emit('close', { reason: 'userCanceled' })
    current.emit('action', { actionIndex: 1 }, 1, 0)
    current.emit('click', {})
    return {
      title: current.title,
      body: current.body,
      silent: current.silent,
      buttons: current.actions.map((a) => a.text),
    }
  })
  expect(visible).toMatchObject({
    body: 'The Borghese Gardens',
    silent: false,
    buttons: ['Done', 'Later'],
  })
  expect(visible.title).toContain('Reminders')
  await expect
    .poll(() => message(page, 'events'))
    .toEqual([
      ['button', 'today', 1],
      ['clicked', 'today'],
    ])
  expect(await message(page, 'list')).toEqual({ today: true })
  await d.app.evaluate(() => {
    ;(globalThis as Recorder).notices.at(-1)!.emit('close', { reason: 'userCanceled' })
  })
  await expect
    .poll(() => message(page, 'events'))
    .toEqual([
      ['button', 'today', 1],
      ['clicked', 'today'],
      ['closed', 'today', true],
    ])
  expect(await message(page, 'list')).toEqual({})
  expect(
    await page.evaluate(
      () =>
        new Promise((resolve) => chrome.notifications.update('today', { title: 'Missing' }, resolve)),
    ),
  ).toBe(false)
})

test('two extensions can own the same notification id without seeing or clearing each other’s reminders', async ({
  desktop: d,
}) => {
  const first = await notebook(d, false, worker, ['notifications'])
  await intercept(d)
  const second = await installNotebook(d, {
    name: 'Another Notebook',
    worker,
    search: ['notifications'],
  })
  expect(await create(first)).toBe('today')
  expect(await message(second, 'list')).toEqual({})
  expect(await create(second)).toBe('today')
  const clear = () =>
    first.evaluate(() => new Promise((resolve) => chrome.notifications.clear('today', resolve)))
  expect(await clear()).toBe(true)
  expect(await clear()).toBe(false)
  expect(await message(first, 'list')).toEqual({})
  expect(await message(second, 'list')).toEqual({ today: true })
  await expect.poll(() => message(first, 'events')).toEqual([['closed', 'today', false]])
  expect(await message(second, 'events')).toEqual([])
})

test('the notification switch closes reminders and tells the worker about both changes', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['notifications'])
  await intercept(d)
  expect(await create(page)).toBe('today')
  const id = new URL(page.url()).hostname
  await focusNativeWindow(d, d.page)
  await d.open('arc://extensions/?id=' + id)
  const control = d.page.getByRole('switch', { name: 'Allow notifications' })
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'false')
  expect(await message(page, 'permission')).toBe('denied')
  expect(await message(page, 'list')).toEqual({})
  await expect.poll(() => message(page, 'events')).toEqual([['permission', 'denied']])
  expect(await create(page)).toMatch(/turned off/i)
  expect(await d.app.evaluate(() => (globalThis as Recorder).notices.length)).toBe(1)
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await expect
    .poll(() => message(page, 'events'))
    .toEqual([
      ['permission', 'denied'],
      ['permission', 'granted'],
    ])
  expect(await create(page)).toBe('today')
})

test('the same extension in two Profiles has independent reminders and mute choices after restart', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  const personal = await notebook(d, true, worker, ['notifications'])
  await intercept(d)
  const [a, b] = (await d.snapshot()).profiles
  const id = new URL(personal.url()).hostname
  expect(await create(personal)).toBe('today')
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const extensions = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'add' }),
    b.id,
  )
  expect(extensions.some((e) => e.id === id)).toBe(true)
  async function options(profileId: string) {
    const pending = d.app.waitForEvent('window')
    await d.page.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'options' }),
      { profileId, id },
    )
    const page = await pending
    await expect(page.getByText('Notebook settings')).toBeVisible()
    return page
  }
  const work = await options(b.id)
  expect(await message(work, 'list')).toEqual({})
  expect(await create(work)).toBe('today')
  await focusNativeWindow(d, d.page)
  await d.open('arc://extensions/?id=' + id)
  const control = d.page.getByRole('switch', { name: 'Allow notifications' })
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'false')
  expect(await message(work, 'list')).toEqual({})
  expect(await message(work, 'permission')).toBe('denied')
  expect(await message(personal, 'list')).toEqual({ today: true })
  expect(await message(personal, 'permission')).toBe('granted')
  await d.restart()
  await intercept(d)
  const restoredWork = await options(b.id)
  expect(await message(restoredWork, 'permission')).toBe('denied')
  const restoredPersonal = await options(a.id)
  expect(await message(restoredPersonal, 'permission')).toBe('granted')
  expect(await message(restoredPersonal, 'list')).toEqual({})
})

test('notification promises report failures, retain the previous value and close on disable', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['notifications'])
  await intercept(d)
  const id = new URL(page.url()).hostname
  const result = await page.evaluate(async (note) => {
    // The pinned declaration file exposes only the older callback signatures.
    const api = chrome.notifications as unknown as {
      create(id: string, options: typeof note): Promise<string>
      update(id: string, options: chrome.notifications.NotificationOptions): Promise<boolean>
      getAll(): Promise<Record<string, boolean>>
    }
    const key = await api.create('', note)
    let invalid = false
    try {
      await api.update(key, { iconUrl: 'https://example.test/notice.png' })
    } catch {
      invalid = true
    }
    const all = await api.getAll()
    return { key, all, invalid }
  }, note)
  expect(result.key).toBeTruthy()
  expect(result.all).toEqual({ [result.key]: true })
  expect(result.invalid).toBe(true)
  // Replacing a displayed reminder can also fail at the OS boundary.
  await d.app.evaluate(({ Notification }) => {
    Notification.prototype.show = () => {
      throw Error('Simulated display failure')
    }
  })
  const failed = await page.evaluate(async (key) => {
    const api = chrome.notifications as unknown as {
      update(id: string, options: chrome.notifications.NotificationOptions): Promise<boolean>
      getAll(): Promise<Record<string, boolean>>
    }
    const rejected = await api.update(key, { message: 'Replacement' }).then(
      () => false,
      () => true,
    )
    return { rejected, all: await api.getAll() }
  }, result.key)
  expect(failed).toEqual({ rejected: true, all: result.all })
  expect(await d.app.evaluate(() => (globalThis as Recorder).closedNotices)).toBe(0)
  const profileId = (await d.snapshot()).profiles[0].id
  await focusNativeWindow(d, d.page)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'disable', profileId, id }),
    { profileId, id },
  )
  await expect.poll(() => d.app.evaluate(() => (globalThis as Recorder).closedNotices)).toBe(1)
})

test('optional notifications require review and close immediately on removal without reviving old alerts', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await installNotebook(d, {
    search: ['storage'],
    optional: ['notifications', 'tabs'],
    worker,
    openPage: true,
  })
  await intercept(d)
  const grant = { permissions: ['notifications', 'tabs'] }
  const id = new URL(page.url()).hostname
  await focusNativeWindow(d, d.page)
  const request = async () => {
    const pending = page.evaluate((grant) => chrome.permissions.request(grant), grant)
    const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
    await expect(sheet).toContainText('Show desktop notifications')
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
    expect(await pending).toBe(true)
  }
  expect(await create(page)).toMatch(/permission is required/i)
  await request()
  expect(await message(page, 'permission')).toBe('granted')
  expect(await create(page)).toBe('today')
  expect(await message(page, 'list')).toEqual({ today: true })
  expect(await page.evaluate((grant) => chrome.permissions.remove(grant), grant)).toBe(true)
  expect(await d.app.evaluate(() => (globalThis as Recorder).closedNotices)).toBe(1)
  expect(await create(page)).toMatch(/permission is required/i)
  await request()
  expect(await message(page, 'list')).toEqual({})
  expect(await create(page)).toBe('today')
  await d.app.evaluate(() => {
    const log = globalThis as Recorder
    log.notices[0].emit('click', {})
    log.notices[1].emit('click', {})
  })
  await expect.poll(() => message(page, 'events')).toEqual([['clicked', 'today']])
  await d.open('arc://extensions/?id=' + id)
  const toggle = d.page.getByRole('switch', { name: 'Allow notifications' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await message(page, 'permission')).toBe('denied')
  expect(await d.app.evaluate(() => (globalThis as Recorder).closedNotices)).toBe(2)
  const remove = d.page.getByRole('button', { name: 'Remove optional access', exact: true })
  const single = d.page.getByRole('button', { name: 'Remove notifications permission' })
  await expect(single).toBeVisible()
  await d.snap(info.outputPath('optional-notifications.png'))
  await single.click()
  await expect(toggle).toHaveCount(0)
  expect(await page.evaluate(() => chrome.permissions.contains({ permissions: ['tabs'] }))).toBe(true)
  expect(
    await page.evaluate(() => chrome.permissions.contains({ permissions: ['notifications'] })),
  ).toBe(false)
  expect(await create(page)).toMatch(/permission is required/i)
  // Revoking and requesting the API again must not undo the separate mute.
  await request()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await create(page)).toMatch(/turned off/i)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await page.evaluate((msg) => chrome.runtime.sendMessage(msg), note)).toBeTruthy()
  await remove.click()
  await expect(toggle).toHaveCount(0)
  expect(await d.app.evaluate(() => (globalThis as Recorder).closedNotices)).toBe(3)
  expect(await page.evaluate((grant) => chrome.permissions.contains(grant), grant)).toBe(false)
  expect(await page.evaluate(() => chrome.permissions.contains({ permissions: ['tabs'] }))).toBe(false)
})
