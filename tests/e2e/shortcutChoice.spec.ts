import { test, expect, primary, type Desktop } from './browser'

async function start(d: Desktop, priority: 'both' | 'web' | 'browser') {
  await d.skip()
  const ready = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
  )
  const prefs = await ready
  await prefs.getByRole('searchbox').fill('Show/Hide Sidebar')
  await prefs.getByRole('button', { name: 'Show/Hide Sidebar', exact: true }).click()
  await expect(prefs.getByLabel('Shortcut priority')).toHaveValue('both')
  if (priority !== 'both') {
    await prefs.getByLabel('Shortcut priority').selectOption(priority)
    await expect.poll(async () => (await d.snapshot()).settings.priorities.sidebar).toBe(priority)
  }
  const handle = await d.app.browserWindow(prefs)
  const closed = prefs.waitForEvent('close')
  await handle.evaluate((w) => w.close())
  await closed
  await handle.dispose()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`
    window.canceled=true;window.presses=0
    window.addEventListener('keydown',event=>{
      if(event.code==='KeyS'){
        window.presses++
        if(window.canceled){
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      }
    },true)
    true`)
}

test('a numbered Space keeps website priority even when it has a native menu shortcut', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const space = d.page.locator('.space-name').first()
  await d.guest(`
    window.switches = 0
    addEventListener('keydown', event => {
      if(event.code !== 'Digit2' && event.key !== '2') return
      window.switches++
      if(window.switches === 1) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }, true)
    true
  `)
  const modifier = process.platform === 'darwin' ? 'control' : 'alt'
  await d.guestKey('2', [modifier])
  await expect.poll(() => d.guest('window.switches')).toBe(1)
  await expect(space).toHaveText('Personal')
  await d.guestKey('2', [modifier])
  await expect(space).toHaveText('Work')
  await d.page.getByLabel('Switch to Personal', { exact: true }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.switches')).toBe(2)
})

test('Use Both waits for a page and offers a second press, intercepted before the site', async ({
  desktop: d,
}, info) => {
  await start(d, 'both')
  const p = d.page
  const app = p.locator('.app')
  await d.guestKey('S', [primary])
  const prompt = p.getByRole('status').filter({ hasText: 'again to Hide Sidebar' })
  await expect(prompt).toBeVisible()
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(1)
  await expect(prompt.locator('kbd')).toHaveText(process.platform === 'darwin' ? '⌘S' : 'Ctrl+S')
  const edit = prompt.getByRole('button', { name: 'Edit the shortcut' })
  await expect(edit).toBeVisible()
  const frame = (await prompt.boundingBox())!
  const right = await p.evaluate(() => innerWidth)
  expect(frame.height).toBeCloseTo(46, 0)
  expect(right - frame.x - frame.width).toBeCloseTo(19, 0)
  expect(await edit.boundingBox()).toMatchObject({
    x: right - 142,
    y: frame.y + 47,
    width: 111,
    height: 19,
  })
  await d.snap(info.outputPath('shortcut-choice.png'))
  await d.guestKey('S', [primary])
  await expect(app).toHaveClass(/sidebar-hidden/)
  await expect(prompt).toHaveCount(0)
  expect(await d.guest('window.presses')).toBe(1)
  await d.guest('window.canceled=false')
  await d.guestKey('S', [primary])
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(2)
  await d.guest('window.canceled=true')
  await d.guestKey('S', [primary])
  await expect(prompt).toBeVisible()
  await expect.poll(() => p.locator('.page-frame.active').boundingBox()).toMatchObject({ x: 228 })
  const ready = d.app.waitForEvent('window')
  await edit.click()
  const settings = await ready
  await expect(settings.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute('aria-selected', 'true')
  await expect(settings.getByRole('button', { name: 'Show/Hide Sidebar', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(settings.getByLabel('Shortcut priority')).toHaveValue('both')
  await expect(settings.getByRole('searchbox')).toHaveValue('')
  await expect(settings.locator('.shortcut-name').first()).toHaveText('Add Split View')
})

test('Prefer Websites respects a consumed command and returns an unused one to the browser', async ({
  desktop: d,
}) => {
  await start(d, 'web')
  const app = d.page.locator('.app')
  await d.guestKey('S', [primary])
  await d.guestKey('S', [primary])
  await expect.poll(() => d.guest('window.presses')).toBe(2)
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  await expect(d.page.getByText('Edit the shortcut')).toHaveCount(0)
  await d.guest('window.canceled=false')
  await d.guestKey('S', [primary])
  await expect(app).toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(3)
})

test('Prefer Arc keeps the shortcut out of the page', async ({ desktop: d }) => {
  await start(d, 'browser')
  await d.guestKey('S', [primary])
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(0)
})

test('Preferences gives the site first use, and Use Both changes its prompt when the Sidebar is hidden', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.page.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await d.page.getByRole('switch', { name: 'Developer Mode' }).click()
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.page-toolbar')).toHaveCount(0)
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) =>
    w.webContents.send('arc:notice:appearance', { dark: true, systemDark: true }),
  )
  await win.dispose()
  await d.guest(`
    window.shortcutsSeen = []
    addEventListener('keydown', e => {
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.code === 'Comma' || e.key === ',') window.shortcutsSeen.push('settings')
      else if (e.code === 'KeyS') window.shortcutsSeen.push('sidebar')
      else return
      e.preventDefault()
    })
    true`)
  const p = d.page
  const app = p.locator('.app')
  const preferences = p.getByRole('status').filter({ hasText: 'Preferences' })
  const windows = d.app.windows().length
  await d.guestKey(',', [primary])
  await expect.poll(() => d.guest('window.shortcutsSeen')).toEqual(['settings'])
  await d.guestKey('S', [primary])
  await expect(p.getByText('again to Hide Sidebar')).toBeVisible()
  await expect(preferences).toHaveCount(0)
  expect(d.app.windows()).toHaveLength(windows)
  await d.guestKey('S', [primary])
  await expect(app).toHaveClass(/sidebar-hidden/)
  await expect(p.locator('.shortcut-hint')).toHaveCount(0)
  await d.guestKey('S', [primary])
  const hint = p.locator('.shortcut-hint')
  await expect(hint).toContainText('again to Show Sidebar')
  await expect(hint.getByRole('button', { name: 'Edit the shortcut' })).toBeVisible()
  await expect(hint).toHaveClass(/deep/)
  expect(await hint.boundingBox()).toMatchObject({ y: 18, height: 46 })
  await d.snap(info.outputPath('shortcut-show.png'))
  expect(await d.guest('window.shortcutsSeen')).toEqual(['settings', 'sidebar', 'sidebar'])
  await d.guestKey('S', [primary])
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  await expect(hint).toHaveCount(0)
})

for (const priority of ['web', 'browser'] as const) {
  test(`Exit priority in Shortcuts determines who gets Escape in Peek (${priority})`, async ({
    desktop: d,
  }) => {
    await d.skip()
    const ready = d.app.waitForEvent('window')
    await d.page.evaluate(() =>
      window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
    )
    const prefs = await ready
    await prefs.getByRole('searchbox').fill('Exit')
    await prefs.getByRole('button', { name: 'Exit', exact: true }).click()
    const choice = prefs.getByLabel('Shortcut priority')
    await expect(choice).toHaveValue('both')
    await choice.selectOption(priority)
    await expect.poll(async () => (await d.snapshot()).settings.priorities.escape).toBe(priority)
    const handle = await d.app.browserWindow(prefs)
    const closed = prefs.waitForEvent('close')
    await handle.evaluate((w) => w.close())
    await closed
    await handle.dispose()

    await d.open()
    await d.ready('Hotel de Russie')
    await d.guestClick('#link', ['shift'])
    await d.ready('Italian Gardens')
    const peek = d.page.locator('.page-frame.visible.peek')
    const confirm = d.page.getByRole('button', { name: 'Confirm Close Peek' })
    await d.guest(`window.presses = 0
      window.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return
        localStorage.setItem('escapes', String(++window.presses))
        if (window.presses < 3) e.preventDefault()
      }, true)
      true`)
    if (priority === 'web') {
      // The first two presses both belong to the site. No confirmation,
      // and the second press mustn't force the Peek to close.
      for (const n of [1, 2]) {
        await d.guestKey('Escape')
        await expect.poll(() => d.guest('window.presses')).toBe(n)
        await expect(peek).toBeVisible()
        await expect(confirm).toHaveCount(0)
      }
    }
    await d.guestKey('Escape')
    await expect(peek).toHaveCount(0)
    await d.ready('Hotel de Russie')
    expect(await d.guest('Number(localStorage.getItem("escapes"))')).toBe(priority === 'web' ? 3 : 0)
  })
}

test('Arc priority defaults give sites the numbered items and History and share Print and Pin', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const prompt = p.getByRole('status').filter({ hasText: 'Edit the shortcut' })
  await d.guest(`window.keys = []
    addEventListener('keydown', event => {
      if (!['KeyY', 'Digit1', 'KeyP', 'KeyD'].includes(event.code)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      window.keys.push(event.code)
    }, true)
    true`)
  await d.guestKey('Y', [primary])
  await d.guestKey('1', [primary])
  await expect.poll(() => d.guest('window.keys')).toEqual(['KeyY', 'Digit1'])
  await expect(prompt).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await d.guestKey('P', [primary])
  await expect(prompt).toContainText('again to Print')
  await d.guestKey('D', [primary])
  await expect(prompt).toContainText('again to Pin/Unpin Tab')
  await expect(p.locator('.pinned .side-row.current')).toHaveCount(0)
  await d.snap(info.outputPath('shortcut-pin-choice.png'))
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toContainText('Hotel de Russie')
  await expect(prompt).toHaveCount(0)
  expect(await d.guest('window.keys')).toEqual(['KeyY', 'Digit1', 'KeyP', 'KeyD'])
})

test('a late site answer can retire only its own Use Both prompt, even on the same shortcut', async ({
  desktop: d,
}) => {
  await start(d, 'both')
  const p = d.page
  const app = p.locator('.app')
  const prompt = p.getByRole('status').filter({ hasText: 'Edit the shortcut' })
  const win = await d.app.browserWindow(p)
  const guestId = await p
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  const seen = await p.evaluateHandle(() => {
    const offers: number[] = []
    const answers: number[] = []
    const off = window.arc.on('pageKey', ({ offerId, handled }) => {
      if (offerId !== undefined) (handled ? offers : answers).push(offerId)
    })
    return { offers, answers, off }
  })
  // Hold back one question to the page. The real key still reaches it.
  // Release the corresponding notice at a precise point in the shell
  // instead of relying on either renderer winning a scheduling race.
  async function offer() {
    await d.app.evaluate(({ webContents }, id) => {
      const guest = webContents.fromId(id)!
      const send = guest.send.bind(guest)
      guest.send = (name, ...args) => {
        if (name !== 'arc:page-key') return send(name, ...args)
        guest.send = send
      }
    }, guestId)
    await d.guestKey('S', [primary])
    await expect(prompt).toBeVisible()
    const id = await seen.evaluate(({ offers }) => offers.at(-1))
    expect(id).toBeGreaterThan(0)
    return id!
  }
  async function reply(offerId: number) {
    await win.evaluate((w, key) => w.webContents.send('arc:notice:pageKey', key), {
      guestId,
      offerId,
      stroke: 'Mod+S',
      cmd: 'sidebar',
      handled: false,
    })
    await expect.poll(() => seen.evaluate(({ answers }) => answers.at(-1))).toBe(offerId)
  }
  try {
    const first = await offer()
    await d.guestKey('S', [primary])
    await expect(app).toHaveClass(/sidebar-hidden/)
    await expect(prompt).toHaveCount(0)
    const second = await offer()
    expect(second).not.toBe(first)
    await reply(first)
    await expect(prompt).toContainText('again to Show Sidebar')
    await expect(app).toHaveClass(/sidebar-hidden/)
    await reply(second)
    await expect(prompt).toHaveCount(0)
    await expect(app).not.toHaveClass(/sidebar-hidden/)
    expect(await d.guest('window.presses')).toBe(2)
  } finally {
    await seen.evaluate(({ off }) => off())
    await seen.dispose()
    await win.dispose()
  }
})
