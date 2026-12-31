import { test, expect, primary, type Desktop } from './browser'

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
  await expect(card).toHaveAccessibleName('Make ' + host + ' your default mail app?')
  await expect(card).toContainText('Only for email links in this Profile.')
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
  await prefs.getByRole('button', { name: 'Additional permissions' }).click()
  await prefs.getByRole('button', { name: 'Protocol handlers' }).click()
  await expect(prefs).toHaveAttribute('data-route', 'handlers')
  const provider = (name: string) =>
    d.page.getByRole('button', { name: 'More actions for ' + name, exact: true })
  await expect(prefs.locator('.ws-row').filter({ has: provider(other.host) })).toContainText('Default')
  await d.snap(info.outputPath('webcal-settings.png'))
  await provider(host).click()
  await prefs.getByRole('menuitem', { name: 'Set as default' }).click()
  await expect(prefs.locator('.ws-row').filter({ has: provider(host) })).toContainText('Default')
  await provider(other.host).click()
  await prefs.getByRole('menuitem', { name: 'Remove' }).click()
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
    app.isDefaultProtocolClient = () => false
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

type MailQuestions = typeof globalThis & {
  questions: Electron.MessageBoxOptions[]
  applications: string[]
  answer: (response: number) => void
}

// Simulate only the two OS edges. Never ask an installed mail client to
// compose a message and never put test data on the system clipboard.
async function installMail(d: Desktop) {
  await d.app.evaluate(({ dialog, shell }) => {
    const log = globalThis as MailQuestions
    log.questions = []
    log.applications = []
    shell.openExternal = async (text) => {
      log.applications.push('shell:' + text)
    }
    if (process.platform === 'darwin') {
      const req = process
        .getBuiltinModule('node:module')!
        .createRequire(process.cwd() + '/dist/main.cjs')
      const binding = req('./window.node')
      if (typeof binding.openAppleMail !== 'function') throw Error('Missing native Mail handler')
      binding.openAppleMail = async (text: string) => {
        log.applications.push(text)
        return true
      }
    }
    dialog.showMessageBox = (...args: unknown[]) =>
      new Promise<Electron.MessageBoxReturnValue>((resolve) => {
        log.questions.push(args.at(-1) as Electron.MessageBoxOptions)
        log.answer = (response) => resolve({ response, checkboxChecked: false })
      })
  })
}
async function fromAnotherApp(d: Desktop, link = message) {
  await d.app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), link)
}
function questions(d: Desktop) {
  return d.app.evaluate(() => (globalThis as MailQuestions).questions)
}
function answerMail(d: Desktop, response: number) {
  return d.app.evaluate((_, id) => (globalThis as MailQuestions).answer(id), response)
}
function applications(d: Desktop) {
  return d.app.evaluate(() => (globalThis as MailQuestions).applications)
}

test('incoming mail asks about the active Profile, serializes requests, and cancels a stale destination', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const card = await site(d)
  const { origin, host } = new URL(d.url)
  await enroll(d)
  await card.getByRole('button', { name: 'Allow' }).click()
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.handlers?.[0].state)
    .toBe('default')
  await installMail(d)
  const windows = () =>
    d.app.evaluate(({ BaseWindow }) =>
      BaseWindow.getAllWindows()
        .filter((w) => w.isVisible())
        .map((w) => w.id),
    )
  const original = await windows()
  await fromAnotherApp(d, 'mailto:a@test?attach=file:///tmp/other')
  await fromAnotherApp(d)
  await fromAnotherApp(d, message + '2')
  await expect.poll(() => questions(d)).toHaveLength(1)
  const first = (await questions(d))[0]
  expect(first).toMatchObject({
    message: 'Open this email link in ' + host + '?',
    buttons: ['Cancel', 'Open'],
    cancelId: 0,
    defaultId: 0,
  })
  expect(first.detail).toContain('hello@example.test')
  expect(first.detail).toContain('Default')
  expect(first.detail).not.toContain('One')
  expect(JSON.stringify(await d.snapshot())).not.toContain('hello@example.test')
  await answerMail(d, 0)
  await expect.poll(() => questions(d)).toHaveLength(2)
  await answerMail(d, 1)
  const expected = origin + '/next?open=' + encodeURIComponent(message + '2')
  await expect.poll(() => d.guest('location.href').catch(() => undefined)).toBe(expected)
  await d.open('arc://settings/handlers')
  const more = d.page.getByRole('button', { name: 'More actions for ' + host, exact: true })
  await expect(more).toBeVisible()
  await fromAnotherApp(d)
  await expect.poll(() => questions(d)).toHaveLength(3)
  await more.click()
  await d.page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect.poll(async () => (await d.snapshot()).profiles[0].sites[origin]?.handlers).toBeUndefined()
  await answerMail(d, 1)
  await expect(d.page.getByText('Your email settings changed. Open the link again.')).toBeVisible()
  expect(await applications(d)).toEqual([])
  expect(await windows()).toEqual(original)
})

test('incoming email with no website asks before offering a compose action and avoids the default-app loop', async ({
  desktop: d,
}) => {
  await d.skip()
  await installMail(d)
  await fromAnotherApp(d)
  await expect.poll(() => questions(d)).toHaveLength(1)
  expect((await questions(d))[0].detail).toContain('Protocol handlers')
  await answerMail(d, 0)
  await fromAnotherApp(d)
  await expect.poll(() => questions(d)).toHaveLength(2)
  expect(await applications(d)).toEqual([])
  if (process.platform === 'darwin') {
    expect((await questions(d))[1].buttons).toEqual(['Cancel', 'Open in Mail'])
    await answerMail(d, 1)
    await expect.poll(() => applications(d)).toEqual([message])
  } else await answerMail(d, 0)
  expect(JSON.stringify(await d.snapshot())).not.toContain('hello@example.test')
})

test('A typed web protocol uses the current Profile handler and keeps the address out of search', async ({
  desktop: d,
}) => {
  await d.skip()
  const card = await site(d)
  await enroll(d, 'web+maps')
  await card.getByRole('button', { name: 'Allow' }).click()
  await expect(card).toHaveCount(0)
  const address = 'web+maps:Rome%20Italy?mode=walk&units=metric'
  const field = d.page.locator('.command input')
  const count = await d.page.locator('.today .tab').count()
  await d.page.locator('.side-row.new-tab').click()
  await field.fill(address)
  const rows = d.page.locator('.command').getByRole('option')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(new URL(d.url).host)
  await field.press('Enter')
  await expect
    .poll(() => d.guest('location.href').catch(() => undefined))
    .toBe(d.url + 'next?open=' + encodeURIComponent(address))
  await expect(d.page.locator('.today .tab')).toHaveCount(count + 1)
})

for (const mode of ['incognito', 'little'] as const) {
  test(
    mode + ' keeps typed mail out of the regular Profile when this browser is the default',
    async ({ desktop: d }) => {
      await d.skip()
      const card = await site(d)
      await enroll(d)
      await card.getByRole('button', { name: 'Allow' }).click()
      await installMail(d)
      await d.app.evaluate(({ app }) => {
        app.isDefaultProtocolClient = (scheme) => scheme === 'mailto'
        app.getApplicationNameForProtocol = () => 'Arc Rebuilt'
      })
      const main = d.page
      const next = d.app.waitForEvent('window')
      await main.evaluate(({ mode, url }) => window.arc.request('openWindow', { mode, url }), {
        mode,
        url: d.url,
      })
      d.page = await next
      await d.ready('Hotel de Russie')
      const field = d.page.locator('.command input')
      await d.guestKey('L', [primary])
      await field.fill(message)
      await expect(d.page.locator('.command').getByRole('option')).toContainText('Open App')
      await field.press('Enter')
      if (process.platform === 'darwin') {
        await expect.poll(() => questions(d)).toMatchObject([{ message: 'Open Mail?', defaultId: 0 }])
        await answerMail(d, 0)
        await expect(field).toHaveValue(message)
        await field.press('Enter')
        await expect.poll(() => questions(d)).toHaveLength(2)
        await answerMail(d, 1)
        await expect.poll(() => applications(d)).toEqual([message])
        await expect(field).toHaveCount(0)
      } else {
        await expect(d.page.locator('.toast')).toContainText('No app is set')
        await expect(field).toHaveValue(message)
        expect(await applications(d)).toEqual([])
        expect(await questions(d)).toEqual([])
        await field.press('Escape')
      }
      await d.ready('Hotel de Russie')
      expect(await d.guest('location.href')).toBe(d.url)
      expect(JSON.stringify(await d.snapshot())).not.toContain('hello@example.test')
    },
  )
}
