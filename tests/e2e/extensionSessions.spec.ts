import { test, expect, primary } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

const worker = `
let changed = 0
chrome.sessions.onChanged.addListener(() => changed++)
chrome.runtime.onMessage.addListener((message, _sender, send) => {
  if (message === 'last') chrome.sessions.restore(session => send({session, error:chrome.runtime.lastError?.message}))
  else chrome.sessions.getRecentlyClosed(sessions => send({changed, sessions, error:chrome.runtime.lastError?.message}))
  return true
})`

test('a session manager lists and reopens real tabs only with its own Profile grant', async ({
  desktop: d,
}, info) => {
  const options = await notebook(d, true, worker, ['tabs', 'sessions'])
  const id = new URL(options.url()).hostname
  const p = d.page
  const state = () => options.evaluate(() => chrome.runtime.sendMessage('list'))
  await focusNativeWindow(d, p)
  expect(await options.evaluate(() => chrome.sessions.MAX_SESSION_RESULTS)).toBe(25)
  await expect
    .poll(state)
    .toMatchObject({ changed: 0, error: expect.stringMatching(/recently closed tabs/) })
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  const rows = () => options.evaluate(() => chrome.sessions.getRecentlyClosed())
  await expect(rows()).rejects.toThrow(/recently closed tabs/)
  await d.open('arc://extensions/?id=' + id)
  const control = p.getByRole('switch', { name: 'Allow access to recently closed tabs' })
  await expect(control).toHaveAttribute('aria-checked', 'false')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await d.snap(info.outputPath('extension-sessions.png'))
  const archive = (await d.snapshot()).archive
  const [first] = await rows()
  expect(first).toMatchObject({
    lastModified: Math.trunc(archive[0].when / 1000),
    tab: { active: false, pinned: false, url: d.url + 'content-sample', title: 'Document rules' },
  })
  const token = first.tab!.sessionId!
  expect(token).toBeTruthy()
  expect(token).not.toBe(archive[0].id)
  expect(first.tab?.id).toBeUndefined()
  expect((await rows())[0].tab?.sessionId).toBe(token)
  expect(await options.evaluate(() => chrome.sessions.getDevices())).toEqual([])
  expect(await options.evaluate(() => chrome.sessions.getRecentlyClosed({ maxResults: 0 }))).toEqual([])
  await expect(
    options.evaluate(() => chrome.sessions.getRecentlyClosed({ maxResults: 26 })),
  ).rejects.toThrow(/maxResults/)
  await expect.poll(state).toMatchObject({ changed: 0, sessions: [first] })
  await expect(options.evaluate(() => chrome.sessions.restore('absent'))).rejects.toThrow(
    /matching recently closed/,
  )
  const restored = await options.evaluate((token) => chrome.sessions.restore(token), token)
  await d.ready('Document rules')
  const active = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(restored.tab?.id).toBe(active.id)
  expect(restored.tab?.id).toBeGreaterThan(0)
  expect((await d.snapshot()).archive.some((row) => row.id === archive[0].id)).toBe(false)
  await expect.poll(state).toMatchObject({ changed: 1, sessions: [] })
  await expect(options.evaluate((token) => chrome.sessions.restore(token), token)).rejects.toThrow(
    /matching recently closed/,
  )
  await d.guestKey('W', [primary])
  await expect
    .poll(state)
    .toMatchObject({ changed: 2, sessions: [{ tab: { title: 'Document rules' } }] })
  const again = await options.evaluate(() => chrome.runtime.sendMessage('last'))
  expect(again.error).toBeUndefined()
  expect(again.session.tab.id).toBeGreaterThan(0)
  await d.ready('Document rules')
  await expect.poll(state).toMatchObject({ changed: 3, sessions: [] })
  const profileId = (await d.snapshot()).profiles[0].id
  await p.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'revokeSessions', profileId, id }),
    { profileId, id },
  )
  await d.guestKey('W', [primary])
  await expect
    .poll(async () => (await d.snapshot()).archive[0]?.tab.pages[0].url)
    .toBe(d.url + 'content-sample')
  expect(await state()).toMatchObject({
    changed: 3,
    error: expect.stringMatching(/recently closed tabs/),
  })
})

test('without tab or site access an extension only receives opaque closed tab handles', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, ['sessions'])
  const id = new URL(options.url()).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  await focusNativeWindow(d, d.page)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantSessions', profileId, id }),
    { profileId, id },
  )
  await d.guestKey('W', [primary])
  const latest = () =>
    options.evaluate(
      () =>
        new Promise<chrome.sessions.Session[]>((resolve) =>
          chrome.sessions.getRecentlyClosed({ maxResults: 1 }, resolve),
        ),
    )
  await expect.poll(latest).toHaveLength(1)
  const first = (await latest())[0]
  expect(first.tab).toEqual({ active: false, index: 0, pinned: false, sessionId: expect.any(String) })
  const result = await options.evaluate(() => chrome.sessions.restore())
  expect(result.tab?.id).toBeGreaterThan(0)
  expect(result.tab?.url).toBeUndefined()
  expect(result.tab?.title).toBeUndefined()
  await d.ready('Hotel de Russie')
})

test('a package without sessions permission cannot see closed tabs or grant itself access', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const id = new URL(options.url()).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  expect(await options.evaluate(() => typeof chrome.sessions)).toBe('undefined')
  await expect(
    d.page.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { op: 'grantSessions', profileId, id }),
      { profileId, id },
    ),
  ).rejects.toThrow(/sessions permission/)
})

test('a session handle follows one complete split, survives another Profile closing a tab and restores once', async ({
  desktop: d,
}) => {
  const options = await notebook(d, true, worker, ['tabs', 'sessions'])
  const id = new URL(options.url()).hostname
  const p = d.page
  const [first, other] = (await d.snapshot()).profiles
  await focusNativeWindow(d, p)
  const permission = { id, profileId: first.id }
  await p.evaluate(
    (access) => window.arc.request('extensions', { op: 'grantSessions', ...access }),
    permission,
  )
  const state = () => options.evaluate(() => chrome.runtime.sendMessage('list'))
  expect(await state()).toMatchObject({ changed: 0, sessions: [] })
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await p.evaluate(() => window.arc.request('command', { id: 'clearToday' }))
  await expect.poll(state).toMatchObject({ changed: 1, sessions: [{ tab: { url: d.url + 'next' } }] })
  const handle = (await state()).sessions[0].tab.sessionId
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.space-sliding')).toHaveCount(0)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await d.snapshot()).archive[0]?.profileId).toBe(other.id)
  expect(await state()).toMatchObject({ changed: 1, sessions: [{ tab: { sessionId: handle } }] })
  await expect(options.evaluate((handle) => chrome.sessions.restore(handle), handle)).rejects.toThrow(
    /Profile selected/,
  )
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(p.locator('.space-sliding')).toHaveCount(0)
  const outcomes = await options.evaluate(
    async (handle) =>
      (await Promise.allSettled([chrome.sessions.restore(handle), chrome.sessions.restore(handle)])).map(
        (t) => t.status,
      ),
    handle,
  )
  expect(outcomes.sort()).toEqual(['fulfilled', 'rejected'])
  await d.ready('Italian Gardens')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await expect.poll(state).toMatchObject({ changed: 2, sessions: [] })
  expect((await d.snapshot()).archive).toMatchObject([{ profileId: other.id }])
})

test('closed tab grants survive a restart and stop on removal, old handles cannot be replayed', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, worker, ['tabs', 'sessions'])
  const address = options.url()
  const id = new URL(address).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  const change = (op: 'options' | 'grantSessions' | 'remove' | 'add') =>
    d.page.evaluate(
      ({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId, manager: true }),
      { op, id, profileId },
    )
  const settings = async () => {
    await change('options')
    const current = () => d.app.windows().find((w) => w.url() === address)
    await expect.poll(() => !!current()).toBe(true)
    const page = current()!
    await expect(page.getByText('Notebook settings')).toBeVisible()
    await focusNativeWindow(d, d.page)
    return page
  }
  await focusNativeWindow(d, d.page)
  await change('grantSessions')
  await d.guestKey('W', [primary])
  await expect.poll(() => options.evaluate(() => chrome.sessions.getRecentlyClosed())).toHaveLength(1)
  const [closed] = await options.evaluate(() => chrome.sessions.getRecentlyClosed())
  await d.restart()
  const page = await settings()
  const [after] = await page.evaluate(() => chrome.sessions.getRecentlyClosed())
  expect(after.tab?.url).toBe(d.url)
  expect(after.tab?.sessionId).not.toBe(closed.tab?.sessionId)
  await expect(
    page.evaluate((handle) => chrome.sessions.restore(handle), closed.tab!.sessionId!),
  ).rejects.toThrow(/matching recently closed/)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const observed = () => page.evaluate(() => chrome.runtime.sendMessage('list'))
  expect(await observed()).toMatchObject({ changed: 0 })
  await d.guestKey('W', [primary])
  await expect
    .poll(observed)
    .toMatchObject({ changed: 1, sessions: [{ tab: { url: d.url + 'next' } }, { tab: { url: d.url } }] })
  await page.close()
  const installed = (
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { op: 'list', profileId, manager: true }),
      profileId,
    )
  ).find((item) => item.id === id)!
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, installed.path)
  await change('remove')
  expect((await change('add')).find((item) => item.id === id)?.sessionsAccess).toBe(false)
  const fresh = await settings()
  await expect(fresh.evaluate(() => chrome.sessions.getRecentlyClosed())).rejects.toThrow(
    /recently closed tabs/,
  )
})
