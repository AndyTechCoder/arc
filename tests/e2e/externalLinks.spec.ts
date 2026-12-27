import { test, expect, primary, type Desktop } from './browser'

const first = 'mailto:hello@example.test?subject=Rome'
const second = 'mailto:store@example.test?subject=Rome'
type Apps = { opened: string[]; names: Record<string, string> }

// Exercise the real Chromium navigation. Replace only the OS boundary
// so no test opens a composer, sends a message or launches another app.
async function install(d: Desktop) {
  await d.app.evaluate(({ app, shell }) => {
    const state: Apps = {
      opened: [],
      names: { 'mailto:': 'Mail', 'tel:': 'Phone', 'sms:': 'Messages', 'spotify:': 'Spotify' },
    }
    Object.assign(globalThis, { testApps: state })
    app.isDefaultProtocolClient = () => false
    app.getApplicationNameForProtocol = (scheme) => state.names[scheme] ?? ''
    shell.openExternal = async (href) => {
      state.opened.push(href)
    }
  })
}
function opened(d: Desktop) {
  return d.app.evaluate(() => (globalThis as typeof globalThis & { testApps: Apps }).testApps.opened)
}
async function links(d: Desktop) {
  await d.guest(`document.querySelector('#link').href='${first}'
    document.querySelector('#new').href='${second}'
    void 0`)
  return d.page.locator('.permission.app-link')
}
async function start(d: Desktop) {
  await d.skip()
  await install(d)
  await d.open()
  await d.ready('Hotel de Russie')
  return links(d)
}

test('mail links ask for the correct app, support one-time approval and open without an empty tab', async ({
  desktop: d,
}, info) => {
  const card = await start(d)
  await d.guestClick('#link')
  await expect(card).toHaveAccessibleName('“' + new URL(d.url).host + '” wants to open “Mail”')
  expect(await opened(d)).toEqual([])
  await d.snap(info.outputPath('mail-consent.png'))
  await card.getByRole('button', { name: 'Cancel' }).click()
  await expect(card).toHaveCount(0)
  expect(await opened(d)).toEqual([])
  await d.guestClick('#new')
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Open', exact: true }).click()
  await expect.poll(() => opened(d)).toEqual([second])
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  await d.guestClick('#link')
  await expect(card).toBeVisible()
  await d.page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  expect(await opened(d)).toEqual([second])
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions).toBeUndefined()
})

test('Always open is limited to the same origin, link type, receiver and direct click', async ({
  desktop: d,
}) => {
  const card = await start(d)
  await d.guestClick('#link')
  await card.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first])
  await d.guestClick('#new')
  await expect.poll(() => opened(d)).toEqual([first, second])
  await expect(card).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.profiles[0].sites[new URL(d.url).origin]?.permissions?.['open:mailto:Mail']).toBe('allow')
  expect(JSON.stringify(data)).not.toContain('hello@example.test')
  await d.guest(`document.querySelector('#link').href='tel:+123'`)
  await d.guestClick('#link')
  await expect(card).toContainText('Phone')
  await card.getByRole('button', { name: 'Cancel' }).click()
  await d.app.evaluate(() => {
    ;(globalThis as typeof globalThis & { testApps: Apps }).testApps.names['mailto:'] = 'Second Mail App'
  })
  await d.guestClick('#new')
  await expect(card).toContainText('Second Mail App')
  await card.getByRole('button', { name: 'Cancel' }).click()
  await d.app.evaluate(() => {
    ;(globalThis as typeof globalThis & { testApps: Apps }).testApps.names['mailto:'] = 'Mail'
  })
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.open(other)
  await d.ready('Hotel de Russie')
  await links(d)
  await d.guestClick('#link')
  await expect(card).toContainText('“' + new URL(other).host + '”')
  expect(await opened(d)).toEqual([first, second])
})

test('an app choice survives restart and can be revoked from Site Settings', async ({ desktop: d }) => {
  const card = await start(d)
  await d.guestClick('#link')
  await card.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first])
  await d.restart()
  await install(d)
  await d.ready('Hotel de Russie')
  const dialog = await links(d)
  await d.guestClick('#new')
  await expect.poll(() => opened(d)).toEqual([second])
  const p = d.page
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  const controls = p.locator('.site-card')
  await controls.getByRole('button', { name: 'Insecure', exact: true }).click()
  const choice = controls.getByLabel('Open email links in Mail')
  await expect(choice).toHaveValue('allow')
  await choice.selectOption('ask')
  await p.keyboard.press('Escape')
  await expect(controls).toHaveCount(0)
  await d.guestClick('#link')
  await expect(dialog).toBeVisible()
  expect(await opened(d)).toEqual([second])
})

test('app links from scripts cannot reuse approval and a new navigation dismisses pending consent', async ({
  desktop: d,
}) => {
  const card = await start(d)
  await d.guestClick('#link')
  await card.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first])
  // Wait for an observable navigation attempt instead of relying on the network.
  await d.app.evaluate(({ webContents }, url) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    page.once('will-navigate', (e) => Object.assign(globalThis, { blockedLink: e.defaultPrevented }))
  }, d.url)
  await d.guest("document.querySelector('#link').click()")
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'blockedLink'))).toBe(true)
  await expect(card).toHaveCount(0)
  expect(await opened(d)).toEqual([first])
  await d.guest(`document.querySelector('#link').addEventListener('click', e=>{
     e.preventDefault()
     location.href='mailto:changed@example.test'
  },{once:true})`)
  await d.guestClick('#link')
  await expect(card).toContainText('Mail')
  await expect(card.getByRole('button', { name: 'Always open' })).toHaveCount(0)
  expect(await opened(d)).toEqual([first])
  await d.guest('location.href="/next";void 0')
  await d.ready('Italian Gardens')
  await expect(card).toHaveCount(0)
  expect(await opened(d)).toEqual([first])
})

test('a media app can ask from a button without opening an empty window', async ({ desktop: d }) => {
  const card = await start(d)
  await d.guest(`document.body.insertAdjacentHTML('afterbegin','<button id="play">Open in desktop app</button>')
    document.getElementById('play').onclick=()=>window.open('spotify:album:abc')
    void 0`)
  await d.guestClick('#play')
  await expect(card).toContainText('“Spotify”')
  await expect(card.getByRole('button', { name: 'Always open' })).toHaveCount(0)
  await card.getByRole('button', { name: 'Open', exact: true }).click()
  await expect.poll(() => opened(d)).toEqual(['spotify:album:abc'])
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  await d.ready('Hotel de Russie')
})

test('a click can ask to open Music through a child frame but a frame cannot reuse the permission', async ({
  desktop: d,
}) => {
  const card = await start(d)
  await d.app.evaluate(() => {
    ;(globalThis as typeof globalThis & { testApps: Apps }).testApps.names['musics:'] = 'Music'
  })
  await d.guest(`document.body.insertAdjacentHTML('afterbegin','<button id="play">Open in Music</button>')
    document.getElementById('play').onclick=()=>{
      const frame=document.createElement('iframe')
      frame.hidden=true
      frame.src='musics://music.apple.com/song/123'
      document.body.appendChild(frame)
    }
    void 0`)
  await d.guestClick('#play')
  await expect(card).toContainText('“Music”')
  await expect(card.getByRole('button', { name: 'Always open' })).toHaveCount(0)
  await card.getByRole('button', { name: 'Open', exact: true }).click()
  await expect.poll(() => opened(d)).toEqual(['musics://music.apple.com/song/123'])
  await d.ready('Hotel de Russie')
})

test('pending app requests end when leaving a tab or replacing the receiver', async ({ desktop: d }) => {
  const card = await start(d)
  await d.guestClick('#link')
  await expect(card).toBeVisible()
  await d.page.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
  await expect(card).toHaveCount(0)
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await d.ready('Hotel de Russie')
  await expect(card).toHaveCount(0)
  await d.guestClick('#link')
  await expect(card).toContainText('“Mail”')
  await d.app.evaluate(() => {
    ;(globalThis as typeof globalThis & { testApps: Apps }).testApps.names['mailto:'] = 'Other Mail App'
  })
  await card.getByRole('button', { name: 'Always open' }).click()
  await expect(card).toHaveCount(0)
  expect(await opened(d)).toEqual([])
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions).toBeUndefined()
})

test('Incognito asks again for an approved link and forgets its own decision on close', async ({
  desktop: d,
}) => {
  const normal = await start(d)
  await d.guestClick('#link')
  await normal.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first])
  const main = d.page
  async function launchPrivate() {
    const next = d.app.waitForEvent('window')
    await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
    d.page = await next
    await d.enter(d.url)
    await d.ready('Hotel de Russie')
    const card = await links(d)
    await d.guestClick('#new')
    await expect(card).toBeVisible()
    return card
  }
  const initial = await launchPrivate()
  await initial.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first, second])
  const incognito = await d.app.browserWindow(d.page)
  await incognito.evaluate((w) => w.close())
  await incognito.dispose()
  await expect.poll(() => d.page.isClosed()).toBe(true)
  const next = await launchPrivate()
  await next.getByRole('button', { name: 'Cancel' }).click()
  expect(await opened(d)).toEqual([first, second])
})

test('keyboard activation supports email links and no receiver leaves the original document alone', async ({
  desktop: d,
}) => {
  const card = await start(d)
  await d.guest("document.querySelector('#link').focus()")
  await d.guestKey('Return')
  await expect(card).toContainText('“Mail”')
  await card.getByRole('button', { name: 'Cancel' }).click()
  await d.guest("document.querySelector('#new').href='facetime:hello@example.test'")
  await d.guestClick('#new')
  await expect(d.page.locator('.toast')).toContainText('No app is set to open facetime links.')
  await expect(card).toHaveCount(0)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  expect(await opened(d)).toEqual([])
})

test('The Command Bar confirms a typed app address once and preserves the page on cancellation or a changed app', async ({
  desktop: d,
}, info) => {
  await start(d)
  await d.app.evaluate(({ dialog }) => {
    const state = (globalThis as typeof globalThis & { testApps: Apps }).testApps
    state.names['todoist:'] = 'Todoist'
    const questions: Electron.MessageBoxOptions[] = []
    Object.assign(globalThis, { questions })
    dialog.showMessageBox = async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      questions.push(options)
      if (questions.length === 2) state.names['mailto:'] = 'Another App'
      return { response: questions.length === 1 ? 0 : 1, checkboxChecked: false }
    }
  })
  const questions = () =>
    d.app.evaluate(
      () => (globalThis as typeof globalThis & { questions: Electron.MessageBoxOptions[] }).questions,
    )
  const p = d.page
  const before = await d.snapshot()
  const input = p.locator('.command input')
  const rows = p.locator('.command').getByRole('option')
  await d.guestKey('L', [primary])
  await input.fill(first)
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Open email link')
  await expect(rows.first()).not.toContainText('hello@example.test')
  await d.snap(info.outputPath('typed-app-link.png'))
  await input.press('Enter')
  await expect
    .poll(questions)
    .toMatchObject([{ message: 'Open Mail?', buttons: ['Cancel', 'Open'], defaultId: 0, cancelId: 0 }])
  await expect(input).toHaveValue(first)
  expect(await opened(d)).toEqual([])
  await input.press('Shift+Enter')
  await expect(p.locator('.toast')).toContainText('The default app changed')
  expect(await opened(d)).toEqual([])
  await input.press('Enter')
  await expect.poll(() => opened(d)).toEqual([first])
  await expect(input).toHaveCount(0)
  expect((await questions()).at(-1)?.message).toBe('Open Another App?')
  expect(JSON.stringify(await questions())).not.toContain('hello@example.test')
  await d.ready('Hotel de Russie')
  await d.open('todoist://')
  await expect.poll(() => opened(d)).toEqual([first, 'todoist://'])
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
  const profileId = before.spaces[0].profileId
  const memory = await p.evaluate(
    ({ profileId, query }) => window.arc.request('commandMemory', { profileId, query }),
    { profileId, query: first },
  )
  expect(memory?.choice).toBeUndefined()
  expect(JSON.stringify(await d.snapshot())).not.toContain('hello@example.test')
})

test('Unrecognized app addresses, attachments and absent handlers stay local on Return and Shift Return', async ({
  desktop: d,
}) => {
  await start(d)
  const before = await d.snapshot()
  const input = d.page.locator('.command input')
  await d.page.locator('.side-row.new-tab').click()
  for (const url of [
    'unregistered://example',
    'notes:private',
    'com.example.editor:read?file=sample',
    'mailto:local@example.test?attach=file:///tmp/note',
    'web+maps:unknown',
    'ssh://user@example.test',
  ]) {
    await input.fill(url)
    await expect(d.page.locator('.command').getByRole('option')).toContainText(
      'This link can’t be opened',
    )
    await input.press('Enter')
    await expect(input).toHaveValue(url)
    await input.press('Shift+Enter')
    await expect(input).toHaveValue(url)
  }
  await input.fill('facetime:+12125551234')
  await input.press('Enter')
  await expect(d.page.locator('.toast')).toContainText('No app is set to open facetime links.')
  await input.press('Escape')
  expect(await opened(d)).toEqual([])
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
})

test('Always open still checks the requested operation on each mail link', async ({ desktop: d }) => {
  const card = await start(d)
  await d.guestClick('#link')
  await card.getByRole('button', { name: 'Always open' }).click()
  await expect.poll(() => opened(d)).toEqual([first])
  await d.guest(
    "document.querySelector('#link').href='mailto:local@example.test?attach=file:///tmp/note'",
  )
  await d.guestClick('#link')
  await d.guestClick('#new')
  await expect.poll(() => opened(d)).toEqual([first, second])
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})
