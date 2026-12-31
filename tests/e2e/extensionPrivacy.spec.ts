import type { Page } from 'playwright'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPairSync } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { publisherID } from '../../src/main/verifyExtension'
import { expect, test, mod } from './browser'
import { notebook, installNotebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'

const worker = `
const audit = chrome.privacy.websites.hyperlinkAuditingEnabled
const network = chrome.privacy.network.networkPredictionEnabled
const seen = []
audit.onChange.addListener(value=>seen.push(value))
chrome.runtime.onMessage.addListener((message,sender,send)=>{
  if(message==='events'){ send(seen);return }
  if(message==='stop'){
    audit.set({value:false},function(){
      send({args:arguments.length,error:chrome.runtime.lastError?.message})
    })
    return true
  }
  const setting=message==='audit'?audit:network
  setting.get({},result=>send(chrome.runtime.lastError?.message||result))
  return true
})`
const ask = (page: Page, what: string) => page.evaluate((what) => chrome.runtime.sendMessage(what), what)
const free = 'controllable_by_this_extension'
const owned = 'controlled_by_this_extension'

test('approved privacy controls stop link auditing, report changes to the worker and release the Profile on revoke', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const panel = await notebook(d, true, worker, ['privacy'])
  const id = await panel.evaluate(() => chrome.runtime.id)
  const audit = () => panel.evaluate(() => chrome.privacy.websites.hyperlinkAuditingEnabled.get({}))
  await expect(audit()).rejects.toThrow(/Allow privacy settings/)
  expect(await ask(panel, 'audit')).toContain('Allow privacy settings')
  expect(await ask(panel, 'stop')).toMatchObject({
    args: 0,
    error: expect.stringMatching(/Allow privacy settings/),
  })
  const panelWindow = await d.app.browserWindow(panel)
  await panelWindow.evaluate((w) => w.hide())
  await panelWindow.dispose()
  await focusNativeWindow(d, d.page)
  const details = 'arc://extensions/?id=' + id
  await d.open(details)
  const grant = d.page.getByRole('switch', { name: 'Allow privacy settings' })
  await expect(grant).not.toBeChecked()
  await grant.click()
  await expect(grant).toBeChecked()
  const enabled = { value: true, levelOfControl: free }
  const blocked = { value: false, levelOfControl: owned }
  expect(await audit()).toEqual(enabled)
  expect(await ask(panel, 'audit')).toEqual(enabled)
  expect(await ask(panel, 'network')).toEqual({ value: false, levelOfControl: free })
  await expect(
    panel.evaluate(() => chrome.privacy.network.networkPredictionEnabled.set({ value: true })),
  ).rejects.toThrow(/cannot turn it on/)
  await expect(
    panel.evaluate(() => chrome.privacy.websites.hyperlinkAuditingEnabled.get({ incognito: true })),
  ).rejects.toThrow(/Incognito/)
  await panel.evaluate(() => {
    const changes: unknown[] = []
    Object.assign(window, { changes })
    chrome.privacy.websites.hyperlinkAuditingEnabled.onChange.addListener((item) => changes.push(item))
  })
  const changes = () => panel.evaluate(() => Reflect.get(window, 'changes'))
  expect(await ask(panel, 'stop')).toEqual({ args: 0 })
  expect(await audit()).toEqual(blocked)
  await expect.poll(changes).toEqual([blocked])
  await expect.poll(() => ask(panel, 'events')).toEqual([blocked])
  const pings: string[] = []
  const server = createServer((req, res) => {
    if (req.headers['ping-to']) pings.push(req.url ?? '')
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
    if (req.url?.startsWith('/from/'))
      res.end('<title>Postcard</title><a href="/landing" ping="/count/' + req.url.slice(6) + '">Go</a>')
    else res.end('<title>Letterbox</title>')
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const follow = async (id: string) => {
      await d.open(origin + '/from/' + id)
      await d.ready('Postcard')
      await d.guestClick('a')
      await d.ready('Letterbox')
    }
    await d.open('arc://settings/cookies')
    const web = d.page.locator('.web-settings:visible')
    const auditing = web.getByRole('switch', { name: 'Allow hyperlink auditing' })
    await expect(auditing).toBeDisabled()
    await auditing.scrollIntoViewIfNeeded()
    await expect(auditing).toBeInViewport({ ratio: 1 })
    const icon = web.getByRole('img', { name: 'Allow hyperlink auditing' })
    const tip = web.getByRole('tooltip')
    await expect(icon).toHaveAccessibleDescription(
      'This setting is enforced by the "Notebook" extension.',
    )
    await icon.hover()
    await expect(tip).toHaveCSS('opacity', '0.9')
    await expect(tip).toHaveCSS('width', '216px')
    const bounds = (await icon.boundingBox())!
    const bubble = (await tip.boundingBox())!
    const track = (await auditing.locator('.ws-switch').boundingBox())!
    expect(track.x - bounds.x - bounds.width).toBeCloseTo(24, 0)
    await expect(auditing).toHaveCSS('opacity', '1')
    expect(bounds.width).toBe(20)
    expect(bounds.y - bubble.height - bubble.y).toBeCloseTo(14, 0)
    await d.snap(info.outputPath('extension-privacy.png'))
    await icon.click()
    await expect(tip).toBeHidden()
    await follow('first')
    await d.page.getByLabel('Switch to Work', { exact: true }).click()
    await follow('other-profile')
    await expect.poll(() => pings).toEqual(['/count/other-profile'])
    await d.page.getByLabel('Switch to Personal', { exact: true }).click()
    await panel.evaluate(() => chrome.privacy.websites.hyperlinkAuditingEnabled.clear({}))
    await expect.poll(changes).toEqual([blocked, enabled])
    await expect.poll(() => ask(panel, 'events')).toEqual([blocked, enabled])
    expect(await ask(panel, 'audit')).toEqual(enabled)
    await follow('cleared')
    await panel.evaluate(() =>
      chrome.privacy.websites.hyperlinkAuditingEnabled.set({ value: false, scope: 'regular' }),
    )
    await expect.poll(changes).toEqual([blocked, enabled, blocked])
    await d.open(details)
    await expect(grant).toBeChecked()
    await grant.click()
    await expect(grant).not.toBeChecked()
    await expect(audit()).rejects.toThrow(/Allow privacy settings/)
    expect(await ask(panel, 'audit')).toContain('Allow privacy settings')
    await follow('revoked')
    await expect.poll(() => pings).toEqual(['/count/other-profile', '/count/cleared', '/count/revoked'])
    expect((await d.snapshot()).profiles[0].hyperlinkAuditing).toBeUndefined()
    expect(await changes()).toEqual([blocked, enabled, blocked])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('optional privacy control prevents DNS lookups, cancels pending preloads and keeps the selected level', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const panel = await installNotebook(d, { optional: ['privacy'], worker, openPage: true })
  const profile = (await d.snapshot()).profiles[0].id
  const p = d.page
  const network = () => panel.evaluate(() => chrome.privacy.network.networkPredictionEnabled.get({}))
  const stop = () =>
    panel.evaluate(() =>
      chrome.privacy.network.networkPredictionEnabled.set({ value: false, scope: 'regular_only' }),
    )
  expect(await ask(panel, 'network')).toContain('Allow privacy settings')
  await expect(stop()).rejects.toThrow(/Allow privacy settings/)
  await focusNativeWindow(d, p)
  const grant = { permissions: ['privacy'] }
  const decision = panel.evaluate((grant) => chrome.permissions.request(grant), grant)
  const prompt = p.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
  await expect(prompt).toContainText(
    'See and restrict link auditing, page preloading and online search suggestions',
  )
  await prompt.getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await decision).toBe(true)
  expect(await network()).toEqual({ value: false, levelOfControl: free })
  await panel.evaluate(() => {
    const changes: unknown[] = []
    Object.assign(window, { changes })
    chrome.privacy.network.networkPredictionEnabled.onChange.addListener((value) => changes.push(value))
  })
  const changes = () => panel.evaluate(() => Reflect.get(window, 'changes'))
  const enabled = { value: true, levelOfControl: free }
  const blocked = { value: false, levelOfControl: owned }
  const fixture = await d.app.evaluateHandle(({ session }, profile) => {
    const ses = session.fromPartition('persist:arc-' + profile)
    const lookups: string[] = []
    const hints: string[] = []
    let resume: (() => void) | undefined
    ses.protocol.handle('https', (req) => {
      const id = new URL(req.url).pathname.slice(1)
      return new Response(
        '<title>Desk ' +
          id +
          '</title><style>a{display:block;width:360px;height:240px}</style><a href="https://' +
          id +
          '.example.com/letter">News</a>',
        { headers: { 'content-type': 'text/html' } },
      )
    })
    ses.resolveProxy = async () => 'DIRECT'
    ses.resolveHost = async (host) => {
      lookups.push(host)
      if (host === 'pending.example.com')
        await new Promise<void>((ready) => {
          resume = ready
        })
      return { endpoints: [{ family: 'ipv4', address: '93.184.216.34' }] }
    }
    ses.preconnect = (hint) => {
      hints.push(hint.url)
    }
    return { read: () => ({ lookups, hints }), resume: () => resume?.() }
  }, profile)
  const read = () => fixture.evaluate((f) => f.read())
  const hover = async (id: string) => {
    await p.mouse.move(50, 70)
    await d.open('https://news.example.org/' + id)
    await d.ready('Desk ' + id)
    const box = (await p.locator('.page-frame.active webview').boundingBox())!
    await p.mouse.move(box.x + 90, box.y + 70)
    await expect(p.locator('.status-pill')).toContainText(id + '.example.com')
  }
  const web = p.locator('.web-settings:visible')
  const preloading = web.getByRole('switch', { name: 'Preload pages' })
  const extended = web.getByRole('radio', { name: 'Extended preloading' })
  await d.open('arc://settings/performance')
  await preloading.click()
  await extended.check()
  await expect.poll(changes).toEqual([enabled])
  expect(await ask(panel, 'network')).toEqual(enabled)
  await hover('pending')
  await expect.poll(async () => (await read()).lookups).toEqual(['pending.example.com'])
  await stop()
  await fixture.evaluate((f) => f.resume())
  await expect.poll(changes).toEqual([enabled, blocked])
  expect(await ask(panel, 'network')).toEqual(blocked)
  await d.open('arc://settings/performance')
  await expect(preloading).toBeDisabled()
  await expect(preloading).not.toBeChecked()
  const icon = web.getByRole('img', { name: 'Preload pages' })
  // Focusing the control can scroll the page after the focus handler
  // has shown its tooltip. Keep that tooltip attached to the indicator.
  await web.locator('main').evaluate((el) => {
    el.scrollTop = 0
  })
  await icon.focus()
  await expect(icon).toBeFocused()
  await expect(web.getByRole('tooltip')).toHaveCSS('opacity', '0.9')
  await expect(web.getByRole('tooltip')).toHaveText(
    'This setting is enforced by the "Notebook" extension.',
  )
  await icon.press('Escape')
  await expect(web.getByRole('tooltip')).toBeHidden()
  expect((await d.snapshot()).profiles[0].preloadPages).toBe('extended')
  await hover('blocked')
  await p.waitForTimeout(475)
  expect(await read()).toEqual({ lookups: ['pending.example.com'], hints: [] })
  await d.open('arc://settings/performance')
  expect(await panel.evaluate((grant) => chrome.permissions.remove(grant), grant)).toBe(true)
  await expect(preloading).toBeEnabled()
  await expect(extended).toBeChecked()
  await expect(network()).rejects.toThrow(/Allow privacy settings/)
  expect(await ask(panel, 'network')).toContain('Allow privacy settings')
  await hover('resumed')
  await expect.poll(read).toEqual({
    lookups: ['pending.example.com', 'resumed.example.com'],
    hints: ['https://resumed.example.com'],
  })
  expect(await changes()).toEqual([enabled, blocked])
  await fixture.dispose()
})

const searchWorker = `
const setting = chrome.privacy.services.searchSuggestEnabled
const events = []
setting.onChange.addListener(value => events.push(value))
chrome.runtime.onMessage.addListener((message, sender, send) => {
  if(message === 'events') { send(events); return }
  if(message === 'view') setting.get({},data => send(chrome.runtime.lastError?.message || data))
  if(message === 'stop') setting.set({ value: false },function(){ send({ count:arguments.length, error:chrome.runtime.lastError?.message }) })
  return true
})`
test('an approved privacy extension can stop suggestions mid-flight without seeing queries or changing user consent', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, true, searchWorker, ['privacy'])
  const id = await panel.evaluate(() => chrome.runtime.id)
  const read = () => panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.get({}))
  const initial = await panel.evaluate(() =>
    Promise.race([
      Promise.resolve(chrome.privacy.services.searchSuggestEnabled.get({})).catch((e) => String(e)),
      new Promise((resolve) => setTimeout(() => resolve('Request did not return'), 2400)),
    ]),
  )
  expect(initial).toMatch(/Allow privacy settings/)
  expect(await ask(panel, 'view')).toContain('Allow privacy settings')
  const panelWindow = await d.app.browserWindow(panel)
  await panelWindow.evaluate((w) => w.hide())
  await panelWindow.dispose()
  const p = d.page
  await focusNativeWindow(d, p)
  const detail = 'arc://extensions/?id=' + id
  await d.open(detail)
  const grant = p.getByRole('switch', { name: 'Allow privacy settings' })
  await expect(grant).not.toBeChecked()
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await read()).toEqual({ value: false, levelOfControl: free })
  const setting = p.getByRole('switch', { name: 'Include search engine suggestions' })
  await expect(
    panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.set({ value: true })),
  ).rejects.toThrow(/cannot turn it on/)
  await d.open('arc://settings/search')
  await setting.click()
  await expect(setting).toBeChecked()
  const profile = (await d.snapshot()).profiles[0]
  const on = { value: true, levelOfControl: free }
  const off = { value: false, levelOfControl: owned }
  await expect.poll(read).toEqual(on)
  expect(await ask(panel, 'view')).toEqual(on)
  const network = await d.app.evaluateHandle(({ session }, profileId) => {
    const ses = session.fromPartition('persist:arc-' + profileId)
    const original = ses.fetch
    const requests: string[] = []
    let cancelled = false
    let finish: (() => void) | undefined
    ses.fetch = async (input, options) => {
      if (!String(input).includes('suggestqueries.google.com')) return original.call(ses, input, options)
      const text = new URL(String(input)).searchParams.get('q')!
      requests.push(text)
      if (text === 'orchard plans')
        await new Promise<void>((resolve) => {
          finish = resolve
          options?.signal?.addEventListener('abort', () => {
            cancelled = true
          })
        })
      return Response.json([text, [text + ' in spring']])
    }
    return {
      read: () => ({ requests, cancelled }),
      finish: () => finish?.(),
      restore: () => {
        ses.fetch = original
      },
    }
  }, profile.id)
  const probe = (query: string) =>
    p.evaluate(
      ({ profileId, query, engine }) => window.arc.request('suggestion', { profileId, query, engine }),
      { profileId: profile.id, query, engine: profile.engine },
    )
  const count = () => network.evaluate((n) => n.read())
  const pending = probe('orchard plans')
  await expect.poll(count).toEqual({ requests: ['orchard plans'], cancelled: false })
  expect(await ask(panel, 'stop')).toMatchObject({ count: 0 })
  expect(await read()).toEqual(off)
  await expect.poll(count).toEqual({ requests: ['orchard plans'], cancelled: true })
  await network.evaluate((n) => n.finish())
  expect(await pending).toEqual([])
  await expect(setting).toBeDisabled()
  await expect(setting).not.toBeChecked()
  expect((await d.snapshot()).profiles[0].suggest).toBe(true)
  expect(await probe('orchard blossom')).toEqual([])
  expect(await count()).toEqual({ requests: ['orchard plans'], cancelled: true })
  await expect.poll(() => ask(panel, 'events')).toEqual([on, off])
  await panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.clear({}))
  await expect(setting).toBeEnabled()
  await expect(setting).toBeChecked()
  expect(await probe('orchard garden')).toEqual(['orchard garden in spring'])
  expect(await count()).toEqual({ requests: ['orchard plans', 'orchard garden'], cancelled: true })
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('orchard seeds')
  const choice = p.getByRole('option').filter({ hasText: 'orchard seeds in spring' })
  await expect(choice).toHaveCount(1)
  await panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.set({ value: false }))
  await expect(choice).toHaveCount(0)
  await expect(field).toHaveValue('orchard seeds')
  await field.press('Escape')
  await expect(setting).toBeDisabled()
  await expect(
    p.getByRole('img', { name: 'Include search engine suggestions' }),
  ).toHaveAccessibleDescription('This setting is enforced by the "Notebook" extension.')
  await d.open('arc://settings/googleServices')
  await expect(p.getByRole('switch', { name: 'Improve search suggestions' })).toBeDisabled()
  await d.open(detail)
  await grant.click()
  await expect(grant).not.toBeChecked()
  await d.open('arc://settings/search')
  await expect(setting).toBeEnabled()
  await expect(setting).toBeChecked()
  await network.evaluate((n) => n.restore())
  await network.dispose()
})

test('earlier privacy approvals keep their limits until search controls are approved separately', async ({
  desktop: d,
}) => {
  test.slow()
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = await d.app.evaluate(
    ({ session }, id) => session.fromPartition('persist:arc-' + id).getStoragePath()!,
    profileId,
  )
  const version = '1.0.0'
  async function install(optional: boolean) {
    const pub = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
      type: 'spki',
      format: 'der',
    })
    const id = publisherID(pub)
    const path = join(base, 'Web Store Extensions', id, version + '_0')
    await mkdir(path, { recursive: true })
    await writeFile(
      join(path, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        key: pub.toString('base64'),
        name: optional ? 'Optional' : 'Required',
        version,
        permissions: optional ? [] : ['privacy'],
        optional_permissions: optional ? ['privacy'] : [],
        options_ui: { page: 'options.html', open_in_tab: false },
      }),
    )
    await writeFile(join(path, 'options.html'), '<!doctype html><p>Privacy options ready</p>')
    return { id, path, version }
  }
  const required = await install(false)
  const { id: optional, path } = await install(true)
  await d.shutdown()
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  try {
    const save = db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)')
    const privacy = { grantedAt: Date.now(), values: { hyperlinkAuditingEnabled: false } }
    save.run('extension-privacy-' + profileId, JSON.stringify([{ ...required, ...privacy }]))
    save.run(
      'extension-optional-' + profileId,
      JSON.stringify({
        [optional]: { path, version, permissions: ['privacy'], privacy },
      }),
    )
  } finally {
    db.close()
  }
  await d.launch('.')
  await d.open()
  await d.ready('Hotel de Russie')
  const ids = [required.id, optional]
  for (const id of ids) {
    const opened = d.app.waitForEvent('window')
    await d.page.evaluate((args) => window.arc.request('extensions', { ...args, op: 'options' }), {
      id,
      profileId,
    })
    const panel = await opened
    await expect(panel.getByText('Privacy options ready')).toBeVisible()
    const audit = () => panel.evaluate(() => chrome.privacy.websites.hyperlinkAuditingEnabled.get({}))
    const search = () => panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.get({}))
    const original = await audit()
    expect(original).toMatchObject({ value: false })
    await expect(search()).rejects.toThrow(/Allow search suggestion controls/)
    await expect(
      panel.evaluate(() => chrome.privacy.services.searchSuggestEnabled.set({ value: false })),
    ).rejects.toThrow(/Allow search suggestion controls/)
    const panelWindow = await d.app.browserWindow(panel)
    await panelWindow.evaluate((w) => w.hide())
    await panelWindow.dispose()
    await focusNativeWindow(d, d.page)
    await d.open('arc://extensions/?id=' + id)
    const upgrade = d.page.getByRole('button', { name: 'Allow search suggestion controls' })
    await expect(upgrade).toBeVisible()
    await upgrade.click()
    await expect(upgrade).toHaveCount(0)
    expect(await search()).toEqual({ value: false, levelOfControl: free })
    expect(await audit()).toEqual(original)
  }
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  const list = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { op: 'list', profileId, manager: true }),
    profileId,
  )
  for (const id of ids) {
    const item = list.find((e) => e.id === id)
    expect(item?.privacyAccess).toBe(true)
    expect(item?.privacySettings).toEqual({ hyperlinkAuditingEnabled: false })
    expect(item?.privacyReview).toBeUndefined()
  }
})
