import { addStudioProfile } from './studio'
import { applicationAction, dockAction, focusNativeWindow, pick } from './nativeMenu'
import { test, expect, primary, type Desktop } from './browser'

type Dialogs = typeof globalThis & { asked: Electron.MessageBoxSyncOptions[] }
async function answer(d: Desktop, choices: number[]) {
  await d.app.evaluate(({ dialog }, choices) => {
    const records = ((globalThis as Dialogs).asked = [] as Electron.MessageBoxSyncOptions[])
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      records.push(args.at(-1) as Electron.MessageBoxSyncOptions)
      return choices.shift() ?? 1
    }
  }, choices)
}
// A failed assertion may leave the next mocked response on Cancel,
// preventing Playwright from closing its isolated browser during teardown.
test.afterEach(async ({ desktop: d }, info) => {
  if (info.status !== info.expectedStatus && d.running)
    await d.app
      .evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
      })
      .catch(() => {})
})

const questions = (d: Desktop) => d.app.evaluate(() => (globalThis as Dialogs).asked)
async function draft(d: Desktop, property = false) {
  await d.guestClick('input')
  await d.guest(`
    document.querySelector('input').value='Unsent note'
    window.askCount=0
    if(${property}) window.onbeforeunload=()=>{window.askCount++;return "Do not display site text"}
    else window.addEventListener('beforeunload',e=>{window.askCount++;e.preventDefault();e.returnValue=true})
    true`)
}
const command = (d: Desktop, id: string) =>
  d.page.evaluate((id) => window.arc.request('command', { id }), id)
const verify = async (d: Desktop, count: number) => {
  await expect.poll(async () => (await questions(d)).length).toBe(count)
  expect((await questions(d))[count - 1]).toMatchObject({
    type: 'warning',
    message: 'Leave site?',
    buttons: ['Cancel', 'OK'],
    cancelId: 0,
  })
  expect((await questions(d))[count - 1].detail).toBe(
    'Changes that you made may not be saved.\n\n' + new URL(d.url).origin,
  )
  expect(await d.guest('window.askCount')).toBe(count)
  expect(await d.guest("document.querySelector('input').value")).toBe('Unsent note')
}

test('a site vetoes navigation, then an accepted retry reaches the next page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d)
  await d.guestClick('#link')
  await verify(d, 1)
  expect(await d.guest('location.href')).toBe(d.url)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  expect(await questions(d)).toHaveLength(2)
})

test('declining Archive or Clear keeps every tab and the live draft, and the next attempt asks again', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 0, 1])
  await draft(d, true)
  const ids = (await d.snapshot()).spaces[0].today
  await d.guestKey('W', [primary])
  await verify(d, 1)
  await command(d, 'clearToday')
  await verify(d, 2)
  expect((await d.snapshot()).spaces[0].today).toEqual(ids)
  expect((await d.snapshot()).archive).toHaveLength(0)
  await command(d, 'clearToday')
  await expect.poll(async () => (await d.snapshot()).archive.length).toBe(2)
  expect(await questions(d)).toHaveLength(3)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})

test('Cancel preserves the split and its current document, then OK closes only that pane', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await answer(d, [0, 1])
  await draft(d)
  await command(d, 'removePane')
  await verify(d, 1)
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(0)
  expect(await questions(d)).toHaveLength(2)
})

test('Cancel on a window close and repeated Quit neither loses the page nor skips a later prompt', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 0, 0, 1])
  await draft(d)
  await d.page.evaluate(() => window.arc.request('window', 'close'))
  await verify(d, 1)
  for (const count of [2, 3]) {
    await d.app.evaluate(({ app }) => app.quit())
    await verify(d, count)
    // A veto must leave both directions of keyboard focus available.
    await d.guestKey('L', [primary])
    const address = d.page.locator('.command').getByRole('combobox', { name: 'Developer URL' })
    await expect(address).toBeFocused()
    await address.press('Escape')
    await expect(address).toBeHidden()
    await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  }
  const closed = d.app.waitForEvent('close')
  await d.app.evaluate(({ app }) => app.quit()).catch(() => {})
  await closed
  await d.launch()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Testing')
})

test('changing Profile or deleting a Space cannot discard a canceled draft', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await answer(d, [0, 0, 1])
  await draft(d)
  const source = (await d.snapshot()).spaces[0]
  await command(d, 'newProfile')
  const profile = p.getByRole('dialog', { name: 'New Profile' })
  await profile.getByLabel('Profile name').fill('Travel')
  await profile.getByRole('button', { name: /Create Profile/ }).click()
  await verify(d, 1)
  expect((await d.snapshot()).profiles).toHaveLength(1)
  await profile.getByRole('button', { name: /Cancel/ }).click()
  await pick(d, p.getByLabel('Switch to Personal', { exact: true }), ['Delete Space'])
  const remove = p
    .getByRole('dialog', { name: /Delete your .*Personal/ })
    .getByRole('button', { name: /Delete/ })
  await remove.click()
  await verify(d, 2)
  expect((await d.snapshot()).spaces[0].id).toBe(source.id)
  await remove.click()
  await expect.poll(async () => (await d.snapshot()).spaces.length).toBe(1)
  expect(await questions(d)).toHaveLength(3)
})

test('changing or deleting the last Space of a Profile protects drafts in its Favorites', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await command(d, 'favorite')
  await expect(p.locator('.favorite')).toHaveClass(/current/)
  const before = await d.snapshot()
  const [personal, studio] = before.profiles
  await answer(d, [0, 0, 1])
  await draft(d)
  await command(d, 'profile')
  const change = p.getByRole('dialog', { name: 'Change Profile' })
  await change.getByRole('combobox').selectOption(studio.id)
  await change.getByRole('button', { name: /Change Profile/ }).click()
  await verify(d, 1)
  expect((await d.snapshot()).spaces[0].profileId).toBe(personal.id)
  await change.getByRole('button', { name: /Cancel/ }).click()
  await pick(d, p.getByLabel('Switch to Personal', { exact: true }), ['Delete Space'])
  const remove = p
    .getByRole('dialog', { name: /Delete your .*Personal/ })
    .getByRole('button', { name: /Delete/ })
  await remove.click()
  await verify(d, 2)
  expect((await d.snapshot()).spaces[0].profileId).toBe(personal.id)
  await remove.click()
  await expect.poll(async () => (await d.snapshot()).spaces.length).toBe(1)
  expect(await questions(d)).toHaveLength(3)
  expect((await d.snapshot()).profiles[0].favorites).toEqual(personal.favorites)
  await expect(p.locator('.favorite')).toHaveCount(0)
})

test('a background document with an edited field stays protected from idle cleanup until the next navigation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const tab = (await d.snapshot()).spaces[0].activeId!
  expect(
    await d.guest(
      "document.querySelector('input').focus();document.execCommand('insertText',false,' unsent')",
    ),
  ).toBe(true)
  expect(await d.guest("document.querySelector('input').value")).toContain(' unsent')
  const kept = () => d.page.evaluate(() => window.arc.request('protectedTabs', undefined))
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await expect.poll(kept).toContain(tab)
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.page.locator('.side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await expect.poll(kept).not.toContain(tab)
})

test('a declined Command Bar address keeps the original tab, its title, and its per-page settings', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d)
  await command(d, 'devMode')
  await expect(d.page.locator('.dev-toolbar')).toHaveCount(0)
  await command(d, 'zoomIn')
  const currentPage = async () => {
    const data = await d.snapshot()
    const tab = data.items[data.spaces[0].activeId!]
    return tab.kind === 'tab' ? tab.pages[0] : undefined
  }
  await expect.poll(async () => (await currentPage())?.zoom).toBeDefined()
  // The color sample commits after the first two presented frames.
  // Compare two settled documents, keeping every saved property.
  await expect.poll(async () => (await currentPage())?.toolbarColor).toBeDefined()
  const original = await currentPage()
  const go = async () => {
    await d.guestKey('L', [primary])
    await d.enter(d.url + 'next')
  }
  await go()
  await verify(d, 1)
  expect(await currentPage()).toEqual(original)
  expect(await d.guest('location.href')).toBe(d.url)
  await go()
  await d.ready('Italian Gardens')
  await expect.poll(async () => (await currentPage())?.url).toBe(d.url + 'next')
  expect(await questions(d)).toHaveLength(2)
})

test('a native tear-off keeps a live draft, while declining a reload leaves the tab in place', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d)
  const original = (await d.snapshot()).spaces[0].today[0]
  const transfer = () =>
    d.page.evaluate(
      (id) => window.arc.request('transferTabs', { ids: [id], point: { x: 400, y: 300 } }),
      original,
    )
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    const main = d.page
    const [space] = (await d.snapshot()).spaces
    const identity = () =>
      d.page
        .locator('.page-frame.active webview')
        .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
    const first = await identity()
    const next = d.app.waitForEvent('window')
    expect(await transfer()).toBe(true)
    d.page = await next
    await d.ready('Hotel de Russie')
    expect(await identity()).toBe(first)
    expect(await d.guest('[document.querySelector("input").value,window.askCount]')).toEqual([
      'Unsent note',
      0,
    ])
    expect(await questions(d)).toHaveLength(0)
    const blank = d.page
    const closed = blank.waitForEvent('close')
    await blank
      .evaluate((spaceId) => window.arc.request('transferTabs', { spaceId }), space.id)
      .catch((error) => {
        if (!blank.isClosed()) throw error
      })
    await closed
    d.page = main
    await d.ready('Hotel de Russie')
    expect(await identity()).toBe(first)
    expect(await d.guest('[document.querySelector("input").value,window.askCount]')).toEqual([
      'Unsent note',
      0,
    ])
    expect(await questions(d)).toHaveLength(0)
    await d.guestKey('W', [primary])
    await verify(d, 1)
    await answer(d, [1])
    return
  }
  expect(await transfer()).toBe(false)
  await verify(d, 1)
  expect(d.app.windows().filter((w) => w.url().startsWith('file:'))).toHaveLength(1)
  const next = d.app.waitForEvent('window')
  expect(await transfer()).toBe(true)
  const b = await next
  await expect(b.locator('.blank-header')).toContainText('This Window')
  expect((await d.snapshot()).items[original]).toBeUndefined()
  expect(await questions(d)).toHaveLength(2)
})

test('declining to move a draft between regular windows refocuses the live document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await d.app.browserWindow(d.page)
  await answer(d, [0, 1])
  await draft(d)
  await d.guest(
    'document.querySelector("input").select();document.execCommand("insertText",false,"Unsent note")',
  )
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await second
  await expect(b.locator('.command')).toBeVisible()
  await b.keyboard.press('Escape')
  await b.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    await expect(d.page.locator('.elsewhere')).toBeVisible()
    await expect
      .poll(() =>
        b
          .locator('webview')
          .evaluate((view: Electron.WebviewTag) =>
            view.executeJavaScript('document.querySelector("input").value'),
          ),
      )
      .toBe('Unsent note')
    expect(await questions(d)).toHaveLength(0)
    await b.evaluate(() => window.arc.request('command', { id: 'close' }))
    await expect.poll(async () => (await questions(d)).length).toBe(1)
    await expect(b.locator('webview')).toHaveCount(1)
    await answer(d, [1])
    await first.dispose()
    return
  }
  await verify(d, 1)
  await expect.poll(() => first.evaluate((w) => w.isFocused())).toBe(true)
  await expect(b.locator('.elsewhere')).toBeVisible()
  const handle = await d.app.browserWindow(b)
  await handle.evaluate((w) => w.focus())
  await expect(b.locator('webview')).toHaveCount(1)
  await expect(d.page.locator('webview')).toHaveCount(0)
  expect(await questions(d)).toHaveLength(2)
  await handle.dispose()
  await first.dispose()
})

test('canceling a sidebar restore leaves the original live draft untouched', async ({ desktop: d }) => {
  await d.skip()
  await command(d, 'restoreData')
  const panel = d.page.getByRole('dialog', { name: 'Restore Data' })
  await panel.getByText('Save Backup').click()
  await expect(panel.getByRole('button', { name: /Saved Backup/ })).toBeEnabled()
  await panel.getByText('Cancel').click()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d, true)
  await command(d, 'restoreData')
  await panel.getByRole('button', { name: /Saved Backup/ }).click()
  const apply = async () => {
    await panel.getByText('Restore…').click()
    await d.page.locator('.backup-confirm .primary').click()
  }
  await apply()
  await verify(d, 1)
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: /Before Restore/ })).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  await apply()
  await expect(panel).toHaveCount(0)
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  expect(await questions(d)).toHaveLength(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})

test('a restore checks a background window and publishes the new sidebar to both windows after consent', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const first = d.page
  await command(d, 'restoreData')
  const copies = first.locator('.dialog.recovery')
  await copies.getByText('Save Backup').click()
  await expect(copies.getByRole('button', { name: /Saved Backup/ })).toBeEnabled()
  await copies.getByText('Cancel').click()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await answer(d, [0, 1])
  await draft(d)
  const opened = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const second = await opened
  await expect(second.locator('.command')).toBeVisible()
  await second.keyboard.press('Escape')
  await second.evaluate(() => window.arc.request('command', { id: 'restoreData' }))
  const panel = second.locator('.dialog.recovery')
  await panel.getByRole('button', { name: /Saved Backup/ }).click()
  const apply = async () => {
    await panel.getByText('Restore…').click()
    await second.locator('.backup-confirm .primary').click()
  }
  await apply()
  await verify(d, 1)
  await expect(panel).toBeVisible()
  await expect(first.locator('.side-row.current')).toContainText('A postcard from Rome')
  await apply()
  await expect(panel).toHaveCount(0)
  await expect(first.locator('webview')).toHaveCount(0)
  await expect(first.locator('.side-row').filter({ hasText: 'A postcard from Rome' })).toHaveCount(0)
  await expect(first.locator('.side-row').filter({ hasText: 'Hotel de Russie' })).toHaveCount(1)
  await expect(second.locator('.side-row.current')).toContainText('Hotel de Russie')
  await expect(second.locator('.page-frame.active webview')).toHaveCount(1)
  expect(await questions(d)).toHaveLength(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})

test('cancelling a swipe dismissal of Peek preserves the unsent draft', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await answer(d, [0, 1])
  await draft(d)
  const card = d.page.locator('.page-frame.visible.peek')
  await expect.poll(async () => Math.round((await card.boundingBox())!.x)).toBe(308)
  const p = d.page
  await p.mouse.move(252, 350)
  await d.scrollPhase('begin')
  await p.mouse.wheel(-105, 0)
  await expect(p.locator('.panes')).toHaveAttribute('data-peek-swipe', 'held')
  await d.scrollPhase('end')
  await verify(d, 1)
  await expect(card).toBeVisible()
  await expect.poll(async () => Math.round((await card.boundingBox())!.x)).toBe(308)
  await expect(p.locator('.panes')).not.toHaveAttribute('data-peek-swipe', 'held')
  await p.getByLabel('Close Peek', { exact: true }).click()
  await expect(card).toHaveCount(0)
  expect(await questions(d)).toHaveLength(2)
  await d.ready('Hotel de Russie')
})

// The Profile warning precedes the site's independent leave decision.
async function confirmWork(d: Desktop) {
  const prompt = d.page.getByRole('dialog', { name: 'Move tab to Work?' })
  await prompt.getByRole('button', { name: 'Move it' }).click()
}

test('a Little Arc move to another Profile can be cancelled and never takes cookies or forms across', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const browser = d.page
  const next = d.app.waitForEvent('window')
  await browser.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
  const little = await next
  d.page = little
  await d.ready('Hotel de Russie')
  await d.guest('document.cookie="signed=yes"')
  await answer(d, [0, 1])
  await draft(d, true)
  async function work() {
    await little.getByLabel('Choose Space').click()
    await little.locator('.open-in-menu button').filter({ hasText: 'Work' }).click()
    await confirmWork(d)
  }
  await work()
  await verify(d, 1)
  expect(await d.guest('document.cookie')).toBe('signed=yes')
  expect((await d.snapshot()).spaces[1].today).toHaveLength(0)
  const closed = little.waitForEvent('close')
  // An accepted transfer can dispose of the native panel before the
  // final mouse-up acknowledgement reaches Playwright.
  await work().catch((error) => {
    if (!little.isClosed()) throw error
  })
  await closed
  d.page = browser
  await d.ready('Hotel de Russie')
  await expect(browser.locator('.space-name')).toHaveText('Work')
  expect(await questions(d)).toHaveLength(2)
  expect(await d.guest('[document.cookie,document.querySelector("input").value]')).toEqual([
    '',
    'Testing',
  ])
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('a Blank Window asks before discarding a draft and keeps the new Profile independent', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const browser = d.page
  const [, work] = (await d.snapshot()).spaces
  const next = d.app.waitForEvent('window')
  await browser.evaluate(() => window.arc.request('openWindow', { mode: 'blank' }))
  const blank = await next
  d.page = blank
  await expect(blank.locator('.blank-header')).toBeVisible()
  if (await blank.locator('.command').isVisible()) await blank.keyboard.press('Escape')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.cookie="signed=yes"')
  await answer(d, [0, 1])
  await draft(d)
  const move = async () => {
    const [result] = await Promise.all([
      blank.evaluate((spaceId) => window.arc.request('transferTabs', { spaceId }), work.id),
      confirmWork(d),
    ])
    return result
  }
  expect(await move()).toBe(false)
  await verify(d, 1)
  expect(await d.guest('document.cookie')).toBe('signed=yes')
  const closed = blank.waitForEvent('close')
  await move().catch((error) => {
    if (!blank.isClosed()) throw error
  })
  await closed
  d.page = browser
  await d.ready('Hotel de Russie')
  await expect(browser.locator('.space-name')).toHaveText('Work')
  expect(await questions(d)).toHaveLength(2)
  expect(await d.guest('[document.cookie,document.querySelector("input").value]')).toEqual([
    '',
    'Testing',
  ])
  expect((await d.snapshot()).archive).toHaveLength(0)
})
test('named Undo waits for the page to agree and Redo returns the tab only after approval', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = await d.snapshot()
  const p = d.page
  await answer(d, [0, 1])
  await draft(d)
  const act = async (title: string) => {
    await command(d, 'newTab')
    const field = p.locator('.command input')
    await field.fill('/ ' + title)
    const row = p.locator('.result.selected').first()
    await expect(row.locator('strong')).toHaveText(title)
    const [undo, redo] = process.platform === 'darwin' ? ['⌘Z', '⇧⌘Z'] : ['Ctrl+Z', 'Ctrl+Shift+Z']
    await expect(row.locator('kbd')).toHaveText(title.startsWith('Redo') ? redo : undo)
    await field.press('Enter')
  }
  await act('Undo New Tab')
  await verify(d, 1)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Unsent note')
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
  await act('Undo New Tab')
  await expect.poll(async () => (await questions(d)).length).toBe(2)
  expect((await questions(d))[1]).toMatchObject({ message: 'Leave site?', cancelId: 0 })
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toHaveLength(0)
  await act('Redo New Tab')
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
  expect(await questions(d)).toHaveLength(2)
})
test('Window and Actions close only Little Arc windows, as one cancellable group', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const label = 'Close Little Arc Windows'
  const offered = () =>
    d.app.evaluate(({ Menu }) => {
      const windowMenu = Menu.getApplicationMenu()?.items.find((item) => item.label === 'Window')
      const row = windowMenu?.submenu?.getMenuItemById('closeLittle')
      return row?.visible && row.enabled ? row.label : null
    })
  const open = async (path: string, title: string) => {
    const next = d.app.waitForEvent('window')
    await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url + path)
    d.page = await next
    await d.ready(title)
    return d.page
  }
  expect(await offered()).toBe(null)
  const first = await open('next', 'Italian Gardens')
  const second = await open('', 'Hotel de Russie')
  await expect.poll(offered).toBe(label)
  await answer(d, [0, 1])
  await draft(d)
  await applicationAction(d, 'closeLittle')
  await verify(d, 1)
  expect(first.isClosed()).toBe(false)
  expect(second.isClosed()).toBe(false)
  expect(await offered()).toBe(label)
  d.page = main
  await focusNativeWindow(d, main)
  await command(d, 'newTab')
  const field = main.locator('.command input')
  const row = main
    .locator('.result:has(.result-command) strong')
    .filter({ hasText: /^Close Little Arc Windows$/ })
  await field.fill(label)
  await expect(main.locator('.result.selected .result-search').first()).toBeVisible()
  await expect(row).toHaveCount(0)
  await field.fill('/ ' + label)
  await expect(row).toHaveCount(1)
  await expect(main.locator('.result.selected strong').first()).toHaveText(label)
  const settled = Promise.all([first.waitForEvent('close'), second.waitForEvent('close')])
  await field.press('Enter')
  await settled
  expect(await questions(d)).toHaveLength(2)
  expect(main.isClosed()).toBe(false)
  await expect.poll(offered).toBe(null)
  await expect
    .poll(async () =>
      (await d.snapshot()).archive
        .filter((row) => row.reason === 'little')
        .map((row) => row.tab.pages[0].url)
        .sort(),
    )
    .toEqual([d.url, d.url + 'next'])
  await command(d, 'newTab')
  await field.fill('/ ' + label)
  await expect(main.locator('.command .scope')).toHaveText('Actions')
  await expect(row).toHaveCount(0)
})

test('the macOS Dock restores Little Arc panels and a veto prevents a partial group close', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'Requires the native application Dock')
  await d.skip()
  const main = d.page
  const offered = () =>
    d.app.evaluate(({ app }) =>
      ['showLittle', 'closeLittle'].map((id) => app.dock?.getMenu()?.getMenuItemById(id)?.enabled),
    )
  const archived = () =>
    main.evaluate(async () =>
      (await window.arc.request('bootstrap', undefined)).data.archive
        .filter((row) => row.reason === 'little')
        .map((row) => row.tab.pages[0].url)
        .sort(),
    )
  expect(await offered()).toEqual([false, false])
  const open = async (path: string, title: string) => {
    const next = d.app.waitForEvent('window')
    await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url + path)
    d.page = await next
    await d.ready(title)
    return d.page
  }
  const first = await open('next', 'Italian Gardens')
  const second = await open('', 'Hotel de Russie')
  await expect.poll(offered).toEqual([true, true])
  await answer(d, [0, 1])
  await draft(d)
  const a = await d.app.browserWindow(first),
    b = await d.app.browserWindow(second)
  await a.evaluate((w) => w.hide())
  await b.evaluate((w) => w.hide())
  await dockAction(d, 'showLittle')
  await expect.poll(() => a.evaluate((w) => w.isVisible())).toBe(true)
  await expect.poll(() => b.evaluate((w) => w.isVisible())).toBe(true)
  await dockAction(d, 'closeLittle')
  await verify(d, 1)
  expect(await archived()).toEqual([])
  expect(first.isClosed()).toBe(false)
  expect(second.isClosed()).toBe(false)
  const settled = Promise.all([first.waitForEvent('close'), second.waitForEvent('close')])
  await dockAction(d, 'closeLittle')
  await settled
  d.page = main
  await expect.poll(offered).toEqual([false, false])
  await expect.poll(archived).toEqual([d.url, d.url + 'next'])
  expect(await questions(d)).toHaveLength(2)
  expect(main.isClosed()).toBe(false)
  await a.dispose()
  await b.dispose()
})

test('resetting every pin lets the live page veto the navigation before the address changes', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await answer(d, [0, 1])
  await draft(d)
  await command(d, 'resetSpace')
  await expect.poll(async () => (await questions(d)).length).toBe(1)
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('Unsent note')
  await expect(d.page.locator('.side-row.current')).toHaveClass(/away/)
  await command(d, 'resetSpace')
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.side-row.current')).not.toHaveClass(/away/)
  await expect.poll(async () => (await questions(d)).length).toBe(2)
})

test('dragging a Library row across Profiles consults the live document before moving the tab', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d)
  const [first, second] = (await d.snapshot()).spaces
  const row = first.activeId!
  expect(first.profileId).not.toBe(second.profileId)
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const cards = p.locator('.manager-card')
  const move = async () => {
    const source = cards.first().locator('[data-entry="' + row + '"]')
    await source.hover()
    const to = (await cards.last().locator('[data-zone="today"]').boundingBox())!
    await p.mouse.down()
    await p.mouse.move(to.x + 60, to.y + 24, { steps: 12 })
    await p.mouse.up()
    await confirmWork(d)
  }
  await move()
  await expect.poll(async () => (await questions(d)).length).toBe(1)
  await expect(cards).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].today).toContain(row)
  expect((await d.snapshot()).spaces[1].today).not.toContain(row)
  expect(await d.guest("document.querySelector('input').value")).toBe('Unsent note')
  await move()
  await expect.poll(async () => (await d.snapshot()).spaces[1].today).toContain(row)
  expect((await questions(d)).length).toBe(2)
  await cards
    .last()
    .locator('[data-entry="' + row + '"]')
    .click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Testing')
})

test('closing a tab on a Library Space card respects Cancel and leaves the Library open after OK', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await draft(d)
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const deck = p.locator('.manager')
  const row = deck.locator('.manager-item').filter({ hasText: 'Hotel de Russie' })
  await row.hover()
  const close = deck.getByLabel('Archive Hotel de Russie', { exact: true })
  await close.click()
  await verify(d, 1)
  await expect(row).toBeVisible()
  expect((await d.snapshot()).archive).toHaveLength(0)
  await close.click()
  await expect(row).toHaveCount(0)
  expect(await questions(d)).toHaveLength(2)
  await expect(p.locator('.app')).toHaveClass(/with-library/)
  await p.keyboard.press('Escape')
  await d.ready('Italian Gardens')
})
test('cancelling the Peek prompt on a Favorite double-click preserves the draft and the page underneath', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await command(d, 'favorite')
  const tile = d.page.locator('.favorite')
  await expect(tile).toHaveClass(/current/)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("window.detour = 'live'")
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await answer(d, [0, 1])
  await draft(d)
  await tile.dblclick()
  await verify(d, 1)
  await expect(d.page.locator('.page-frame.visible.peek')).toBeVisible()
  expect(await d.guest('window.detour', '.page-frame.visible:not(.peek) webview')).toBe('live')
  await tile.dblclick()
  await d.ready('Hotel de Russie')
  expect(await questions(d)).toHaveLength(2)
  await expect(d.page.locator('.page-frame.visible.peek')).toHaveCount(0)
})

for (const kind of ['embedded', 'open', 'closed', 'embedded-closed']) {
  const embedded = kind.startsWith('embedded')
  const mode = kind === 'open' ? 'open' : 'closed'
  test(
    'a trusted edit keeps the tab awake until navigation in ' +
      (kind === 'embedded'
        ? 'nested frames'
        : mode + ' shadow DOM' + (embedded ? ' inside a frame' : '')),
    async ({ desktop: d }) => {
      await d.skip()
      await d.open()
      await d.ready('Hotel de Russie')
      const tab = (await d.snapshot()).spaces[0].activeId!
      const kept = () => d.page.evaluate(() => window.arc.request('protectedTabs', undefined))
      await d.guest(`(async()=>{
      const frame=doc=>new Promise(resolve=>{
        const item=doc.createElement('iframe')
        item.onload=()=>resolve(item.contentDocument)
        item.srcdoc='<body></body>'
        doc.body.append(item)
      })
      const owner=${embedded ? 'await frame(await frame(document))' : 'document'}
      const root=${kind === 'embedded' ? 'owner.body' : 'owner.body.appendChild(owner.createElement("section")).attachShadow({mode:"' + mode + '"})'}
      window.field=owner.createElement('textarea')
      root.append(field)
      field.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
      return true
    })()`)
      const away = async () => {
        await d.open(d.url + 'postcard')
        await d.ready('A postcard from Rome')
      }
      const home = async () => {
        await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
        await d.ready('Hotel de Russie')
      }
      await away()
      await expect.poll(kept).not.toContain(tab)
      await home()
      expect(
        await d.guest("field.focus();field.ownerDocument.execCommand('insertText',false,'unfinished')"),
      ).toBe(true)
      await away()
      await expect.poll(kept, { timeout: 3500 }).toContain(tab)
      await home()
      expect(await d.guest('field.value')).toBe('unfinished')
      await d.guestClick('#link')
      await d.ready('Italian Gardens')
      await away()
      await expect.poll(kept).not.toContain(tab)
    },
  )
}

test('closing a tab honors a child form veto under its own visible origin and leaves a canceled draft alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    f.id='form'
    f.srcdoc='<body style="margin:0"><textarea style="width:100%;height:100%">unfinished</textarea>'
    f.onload=()=>{
      window.asks=0
      f.contentWindow.onbeforeunload=()=>{window.asks++;return 'Untrusted message'}
      resolve(true)
    }
    document.body.prepend(f)
  })`)
  await answer(d, [0, 1])
  await d.guestClick('#form')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await questions(d)).length).toBe(1)
  const [dialog] = await questions(d)
  expect(dialog.message).toBe('Leave site?')
  expect(dialog.detail).toContain(new URL(d.url).origin)
  expect(dialog.detail).not.toContain('Untrusted message')
  expect(await d.guest('asks')).toBe(1)
  expect(await d.guest('form.contentDocument.querySelector("textarea").value')).toBe('unfinished')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(0)
  expect(await questions(d)).toHaveLength(2)
})

test('typing inside an inaccessible frame protects the tab without granting the page access to the field', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const tab = (await d.snapshot()).spaces[0].activeId!
  const protectedTabs = () => d.page.evaluate(() => window.arc.request('protectedTabs', undefined))
  const away = async () => {
    await d.open(d.url + 'postcard')
    await d.ready('A postcard from Rome')
  }
  const home = async () => {
    await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
    await d.ready('Hotel de Russie')
  }
  expect(
    await d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    f.id='sandboxed'
    f.setAttribute('sandbox','allow-scripts')
    f.srcdoc='<body><textarea></textarea><script>window.onmessage=()=>document.querySelector("textarea").focus(); document.oninput=()=>parent.postMessage(true,"*")</script>'
    f.onload=()=>resolve(f.contentDocument===null)
    window.changed=false
    window.addEventListener('message',e=>{
      if(e.source===f.contentWindow && e.data===true) window.changed=true
    })
    document.body.prepend(f)
  })`),
  ).toBe(true)
  const focus = async () => {
    await d.guest('sandboxed.contentWindow.postMessage(true,"*")')
    await expect.poll(() => d.guest('document.activeElement.id')).toBe('sandboxed')
  }
  await focus()
  await d.guestKey('Right')
  await away()
  await expect.poll(protectedTabs).not.toContain(tab)
  await home()
  await focus()
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  await expect
    .poll(() =>
      d.app.evaluate(({ webContents }, id) => {
        const view = webContents.fromId(id)!
        return !!view.focusedFrame && view.focusedFrame !== view.mainFrame
      }, id),
    )
    .toBe(true)
  await d.app.evaluate(async ({ webContents }, id) => {
    await new Promise<void>((resolve) => setImmediate(resolve))
    const view = webContents.fromId(id)!
    view.focus()
    view.sendInputEvent({ type: 'keyDown', keyCode: 'A' })
    view.sendInputEvent({ type: 'keyUp', keyCode: 'A' })
    view.debugger.attach()
    try {
      await view.debugger.sendCommand('Input.insertText', { text: 'a' })
    } finally {
      view.debugger.detach()
    }
  }, id)
  await expect.poll(() => d.guest('changed')).toBe(true)
  await away()
  await expect.poll(protectedTabs, { timeout: 3500 }).toContain(tab)
  await home()
  expect(await d.guest('sandboxed.contentDocument===null')).toBe(true)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await away()
  await expect.poll(protectedTabs).not.toContain(tab)
})

test('a top-level close handler can retire a form without asking about its old document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    f.id='discarded'
    f.srcdoc='<body><textarea>old form</textarea>'
    f.onload=()=>{
      f.contentWindow.onbeforeunload=()=>'obsolete veto'
      window.onbeforeunload=()=>{f.remove()}
      resolve(true)
    }
    document.body.prepend(f)
  })`)
  await answer(d, [1])
  await d.guestClick('#discarded')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(0)
  expect(await questions(d)).toHaveLength(0)
})

for (const kind of ['tab', 'Peek', 'parked Peek']) {
  test(
    'deleting a Space from another window respects an unsent ' + kind + ' draft',
    async ({ desktop: d }) => {
      await d.skip()
      await d.open()
      await d.ready('Hotel de Russie')
      if (kind !== 'tab') {
        await d.guestClick('#link', ['shift'])
        await d.ready('Italian Gardens')
      }
      await answer(d, [0, 1])
      await draft(d)
      if (kind === 'parked Peek') {
        await d.page.getByLabel('Switch to Work', { exact: true }).click()
        await expect(d.page.locator('.space-name')).toHaveText('Work')
      }
      const { spaces } = await d.snapshot()
      const opening = d.app.waitForEvent('window')
      await d.page.evaluate(
        ({ spaceId, url }) => window.arc.request('openWindow', { mode: 'browser', spaceId, url }),
        { spaceId: spaces[1].id, url: d.url + 'postcard' },
      )
      const second = await opening
      await expect(second.locator('.space-name')).toHaveText('Work')
      await pick(d, second.getByLabel('Switch to Personal', { exact: true }), ['Delete Space'])
      const remove = second
        .getByRole('dialog', { name: /Delete your .*Personal/ })
        .getByRole('button', { name: 'Delete', exact: true })
      await remove.click()
      await expect
        .poll(async () => [(await questions(d)).length, (await d.snapshot()).spaces.length])
        .toEqual([1, 2])
      if (kind === 'parked Peek') {
        await d.page.getByLabel('Switch to Personal', { exact: true }).click()
        await d.ready('Italian Gardens')
      }
      await verify(d, 1)
      await expect(remove).toBeVisible()
      await remove.click()
      await expect.poll(async () => (await d.snapshot()).spaces.length).toBe(1)
      expect(await questions(d)).toHaveLength(2)
      await expect(d.page.locator('.space-name')).toHaveText('Work')
      await expect(d.page.locator('.page-frame.peek')).toHaveCount(0)
    },
  )
}

test('a late tab in the Space is never swept into an earlier Delete confirmation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [1, 1])
  await draft(d)
  const { spaces } = await d.snapshot()
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ spaceId, url }) => window.arc.request('openWindow', { mode: 'browser', spaceId, url }),
    { spaceId: spaces[1].id, url: d.url + 'postcard' },
  )
  const second = await opening
  await expect(second.locator('.space-name')).toHaveText('Work')
  await pick(d, second.getByLabel('Switch to Personal', { exact: true }), ['Delete Space'])
  const remove = second
    .getByRole('dialog', { name: /Delete your .*Personal/ })
    .getByRole('button', { name: 'Delete', exact: true })
  const guestId = await d.page
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  const first = await d.app.browserWindow(d.page)
  const shell = await first.evaluate((win) => win.webContents.id)
  // Synchronize the second edit with the native leave check. Use the
  // actual Duplicate Tab command so the first window also sees the edit.
  await d.app.evaluate(
    ({ webContents }, { guestId, shell }) => {
      const guest = webContents.fromId(guestId)!
      const original = guest.executeJavaScriptInIsolatedWorld.bind(guest)
      guest.executeJavaScriptInIsolatedWorld = async (...args) => {
        if (args[0] === 218) {
          guest.executeJavaScriptInIsolatedWorld = original
          webContents.fromId(shell)!.send('arc:notice:command', 'duplicate')
          await webContents.fromId(shell)!.executeJavaScript(`(async()=>{
          for(let i=0;i<60;i++){
            const {data}=await window.arc.request('bootstrap')
            if(data.spaces[0].today.length===2) break
            await new Promise(resolve=>setTimeout(resolve,10))
          }
        })()`)
        }
        return original(...args)
      }
    },
    { guestId, shell },
  )
  await remove.click()
  await expect.poll(async () => (await questions(d)).length).toBe(1)
  await expect(second.getByRole('alert')).toHaveText(
    'This Space changed. Review its tabs and try again.',
  )
  const after = await d.snapshot()
  expect(after.spaces.map((s) => [s.name, s.today.length])).toEqual([
    ['Personal', 2],
    ['Work', 1],
  ])
  await expect(remove).toBeVisible()
  await remove.click()
  await expect.poll(async () => (await d.snapshot()).spaces.length).toBe(1)
  expect(await questions(d)).toHaveLength(2)
})

async function editWhileClosing(d: Desktop, sourceId: number, targetId = sourceId) {
  // Keep the real page, Chromium user activation and preload. Deliver the
  // edit after a clean answer but before the batch of answers is used.
  await d.app.evaluate(
    ({ webContents }, { sourceId, targetId }) => {
      const guest = webContents.fromId(sourceId)!
      const target = webContents.fromId(targetId)!
      const original = guest.executeJavaScriptInIsolatedWorld.bind(guest)
      guest.executeJavaScriptInIsolatedWorld = async (...args) => {
        if (args[0] !== 218) return original(...args)
        guest.executeJavaScriptInIsolatedWorld = original
        const result = await original(...args)
        const seen = new Promise<void>((resolve) => target.ipc.once('arc:edited', () => resolve()))
        await target.insertText('Late draft')
        await seen
        return result
      }
    },
    { sourceId, targetId },
  )
}

async function currentGuestId(d: Desktop) {
  return d.page
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
}

test('closing a window cannot discard the first edit in a different page while another tab answers', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guestClick('header')
  const original = await currentGuestId(d)
  await d.open()
  await d.ready('Hotel de Russie')
  await answer(d, [0, 1])
  await d.guest(`const field=document.querySelector('input')
    field.value=''
    field.focus()
    window.addEventListener('beforeunload',event=>{
      if(field.value){event.preventDefault();event.returnValue=true}
    })
    true`)
  await editWhileClosing(d, original, await currentGuestId(d))
  const close = () => d.page.evaluate(() => window.arc.request('window', 'close'))
  await close()
  await expect.poll(() => d.guest("document.querySelector('input').value")).toBe('Late draft')
  await d.guestClick('input')
  expect(await questions(d)).toHaveLength(0)
  await close()
  await expect.poll(() => questions(d)).toHaveLength(1)
  expect((await questions(d))[0].message).toBe('Leave site?')
  expect(await d.guest("document.querySelector('input').value")).toBe('Late draft')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})

test('a live edit after the page answered a close check cannot inherit the earlier answer', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('input')
  await answer(d, [0, 1])
  await d.guest(`const field=document.querySelector('input')
    field.value=''
    window.addEventListener('beforeunload',event=>{
      if(field.value){event.preventDefault();event.returnValue=true}
    })
    true`)
  const data = await d.snapshot()
  const tab = data.items[data.spaces[0].today[0]]
  if (tab.kind !== 'tab') throw Error('Missing fixture tab')
  await editWhileClosing(d, await currentGuestId(d))
  const check = () => d.page.evaluate((id) => window.arc.request('confirmPages', [id]), tab.pages[0].id)
  const original = await check()
  expect(await d.guest("document.querySelector('input').value")).toBe('Late draft')
  expect(await questions(d)).toHaveLength(0)
  expect(original).toBe(false)
  expect(await check()).toBe(false)
  expect(await check()).toBe(true)
  expect((await questions(d)).map((q) => q.message)).toEqual(['Leave site?', 'Leave site?'])
})
