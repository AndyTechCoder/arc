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
import { focusNativeWindow, pick } from './nativeMenu'
import { addStudioProfile } from './studio'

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
  await expect(prompt).toContainText('See and restrict WebRTC network routes for calls.')
  await expect(prompt).toContainText('See and turn on Do Not Track for this Profile.')
  await expect(prompt).toContainText(
    'See and restrict the referrer setting without receiving addresses.',
  )
  await expect(prompt).toContainText(
    'restrict address and payment autofill settings without access to saved entries',
  )
  await prompt.getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await decision).toBe(true)
  expect(await network()).toEqual({ value: false, levelOfControl: free })
  expect(await panel.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({}))).toEqual({
    value: 'default',
    levelOfControl: free,
  })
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

test('earlier privacy approvals keep their limits until search controls are approved separately from WebRTC', async ({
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
  const panels: Page[] = []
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
    panels.push(panel)
    const routing = () => panel.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({}))
    const original = await audit()
    expect(original).toMatchObject({ value: false })
    await expect(routing()).rejects.toThrow(/Allow WebRTC controls/)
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
    const allowRtc = d.page.getByRole('button', { name: 'Allow WebRTC controls' })
    const allowFill = d.page.getByRole('button', { name: 'Allow autofill controls' })
    const fill = () => panel.evaluate(() => chrome.privacy.services.autofillAddressEnabled.get({}))
    const exclusions = () =>
      panel.evaluate(() => {
        const services = chrome.privacy.services as typeof chrome.privacy.services & {
          autofillSettings: chrome.types.ChromeSetting
        }
        return services.autofillSettings.get({})
      })
    await expect(exclusions()).rejects.toThrow(/Allow autofill controls/)
    await expect(allowFill).toBeVisible()
    await expect(
      panel.evaluate(() => chrome.privacy.services.autofillEnabled.set({ value: false })),
    ).rejects.toThrow(/Allow autofill controls/)
    await expect(fill()).rejects.toThrow(/Allow autofill controls/)
    await expect(upgrade).toBeVisible()
    await expect(allowRtc).toBeVisible()
    if (id === optional) {
      // The old permission cannot observe a routing change through
      // onChange while still waiting for its own approval.
      await panel.evaluate(() => {
        const events: unknown[] = []
        Object.assign(window, { routeEvents: events })
        chrome.privacy.network.webRTCIPHandlingPolicy.onChange.addListener((event) => events.push(event))
      })
      await panels[0].evaluate(() =>
        chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'default_public_interface_only' }),
      )
      await panels[0].evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.clear({}))
      await expect(routing()).rejects.toThrow(/Allow WebRTC controls/)
      await allowRtc.click()
      await expect(allowRtc).toHaveCount(0)
      await expect(search()).rejects.toThrow(/Allow search suggestion controls/)
      expect(await panel.evaluate(() => Reflect.get(window, 'routeEvents'))).toEqual([])
    }
    await upgrade.click()
    await expect(upgrade).toHaveCount(0)
    if (id === required.id) {
      await expect(routing()).rejects.toThrow(/Allow WebRTC controls/)
      await allowRtc.click()
      await expect(allowRtc).toHaveCount(0)
    }
    await expect(fill()).rejects.toThrow(/Allow autofill controls/)
    if (id === optional) {
      // Changing a setting from a different extension must not send
      // any details to one that has not opted into the new controls.
      await panel.evaluate(() => {
        const events: unknown[] = []
        const offers: unknown[] = []
        const referrers: unknown[] = []
        const dnt: unknown[] = []
        Object.assign(window, {
          fillEvents: events,
          offerEvents: offers,
          referrerEvents: referrers,
          dntEvents: dnt,
        })
        chrome.privacy.websites.doNotTrackEnabled.onChange.addListener((value) => dnt.push(value))
        chrome.privacy.websites.referrersEnabled.onChange.addListener((value) => referrers.push(value))
        chrome.privacy.services.translationServiceEnabled.onChange.addListener((value) =>
          offers.push(value),
        )
        chrome.privacy.services.autofillAddressEnabled.onChange.addListener((value) =>
          events.push(value),
        )
      })
      await panels[0].evaluate(async () => {
        await chrome.privacy.services.autofillAddressEnabled.set({ value: false })
        await chrome.privacy.services.autofillAddressEnabled.clear({})
        await chrome.privacy.services.translationServiceEnabled.set({ value: false })
        await chrome.privacy.services.translationServiceEnabled.clear({})
        await chrome.privacy.websites.referrersEnabled.set({ value: false })
        await chrome.privacy.websites.referrersEnabled.clear({})
        await chrome.privacy.websites.doNotTrackEnabled.set({ value: true })
        await chrome.privacy.websites.doNotTrackEnabled.clear({})
      })
      await expect(
        panel.evaluate(() => chrome.privacy.services.autofillCreditCardEnabled.set({ value: false })),
      ).rejects.toThrow(/Allow autofill controls/)
    }
    const allowTranslation = d.page.getByRole('button', { name: 'Allow translation controls' })
    const offers = () => panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.get({}))
    await expect(allowTranslation).toBeVisible()
    await expect(offers()).rejects.toThrow(/Allow translation controls/)
    await allowFill.click()
    await expect(allowFill).toHaveCount(0)
    // An optional permission cannot observe a required extension's site
    // list, including while both are approved in the same Profile.
    expect(await exclusions()).toEqual({ value: [], levelOfControl: free })
    const rules = [{ urlPattern: id + '.example', blockedTypes: ['payments'] }]
    await panel.evaluate((value) => {
      const services = chrome.privacy.services as typeof chrome.privacy.services & {
        autofillSettings: chrome.types.ChromeSetting
      }
      return services.autofillSettings.set({ value })
    }, rules)
    expect(await exclusions()).toEqual({ value: rules, levelOfControl: owned })
    expect(await fill()).toEqual({ value: true, levelOfControl: free })
    await expect(offers()).rejects.toThrow(/Allow translation controls/)
    const allowReferrer = d.page.getByRole('button', { name: 'Allow referrer controls' })
    const referrers = () => panel.evaluate(() => chrome.privacy.websites.referrersEnabled.get({}))
    await expect(allowReferrer).toBeVisible()
    await expect(referrers()).rejects.toThrow(/Allow referrer controls/)
    await allowTranslation.click()
    await expect(allowTranslation).toHaveCount(0)
    expect(await offers()).toEqual({ value: true, levelOfControl: free })
    await expect(referrers()).rejects.toThrow(/Allow referrer controls/)
    const allowDnt = d.page.getByRole('button', { name: 'Allow Do Not Track controls' })
    const dnt = () => panel.evaluate(() => chrome.privacy.websites.doNotTrackEnabled.get({}))
    await expect(allowDnt).toBeVisible()
    await expect(dnt()).rejects.toThrow(/Allow Do Not Track controls/)
    await allowReferrer.click()
    await expect(allowReferrer).toHaveCount(0)
    expect(await referrers()).toEqual({ value: true, levelOfControl: free })
    await expect(dnt()).rejects.toThrow(/Allow Do Not Track controls/)
    await allowDnt.click()
    await expect(allowDnt).toHaveCount(0)
    expect(await dnt()).toEqual({ value: false, levelOfControl: free })
    if (id === optional) {
      expect(await panel.evaluate(() => Reflect.get(window, 'fillEvents'))).toEqual([])
      expect(await panel.evaluate(() => Reflect.get(window, 'offerEvents'))).toEqual([])
      expect(await panel.evaluate(() => Reflect.get(window, 'referrerEvents'))).toEqual([])
      expect(await panel.evaluate(() => Reflect.get(window, 'dntEvents'))).toEqual([])
    }
    expect(await routing()).toEqual({ value: 'default', levelOfControl: free })
    expect(await search()).toEqual({ value: false, levelOfControl: free })
    expect(await audit()).toEqual(original)
  }

  const [first, second] = panels
  const route = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((wc) => wc.getURL() === url)
          ?.getWebRTCIPHandlingPolicy(),
      d.url,
    )
  const read = () => first.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({}))
  await first.evaluate(() =>
    chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'default_public_interface_only' }),
  )
  await expect.poll(route).toBe('default_public_interface_only')
  await expect
    .poll(() => second.evaluate(() => Reflect.get(window, 'routeEvents')))
    .toEqual([
      { value: 'default_public_interface_only', levelOfControl: 'controlled_by_other_extensions' },
    ])
  await second.evaluate(() =>
    chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'disable_non_proxied_udp' }),
  )
  await expect.poll(route).toBe('disable_non_proxied_udp')
  expect(await read()).toEqual({
    value: 'disable_non_proxied_udp',
    levelOfControl: 'controlled_by_other_extensions',
  })
  await expect(
    first.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'default' })),
  ).rejects.toThrow(/cannot weaken/)
  await second.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.clear({}))
  await expect.poll(route).toBe('default_public_interface_only')
  expect(await read()).toEqual({ value: 'default_public_interface_only', levelOfControl: owned })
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
    expect(item?.privacySettings).toEqual({
      hyperlinkAuditingEnabled: false,
      ...(id === required.id && { webRTCIPHandlingPolicy: 'default_public_interface_only' }),
      autofillSettings: [{ urlPattern: id + '.example', blockedTypes: ['payments'] }],
    })
    expect(item?.privacyReview).toBeUndefined()
    expect(item?.rtcReview).toBeUndefined()
    expect(item?.fillReview).toBeUndefined()
    expect(item?.translationReview).toBeUndefined()
    expect(item?.referrerReview).toBeUndefined()
    expect(item?.doNotTrackReview).toBeUndefined()
    expect(item?.rtcController).toBe(id === required.id ? true : undefined)
  }
  await expect.poll(route).toBe('default_public_interface_only')
})

test('WebRTC controls in an extension worker restrict calls, respect the Profile and release on revoke', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const panel = await notebook(
    d,
    true,
    `
    const route = chrome.privacy.network.webRTCIPHandlingPolicy
    const changes = []
    route.onChange.addListener(value => changes.push(value))
    chrome.runtime.onMessage.addListener((message, sender, send) => {
      if (message === 'events') { send(changes); return }
      if (message === 'read') {
        route.get({}, result => send(chrome.runtime.lastError?.message || result))
      } else {
        route.set({value: message}, function() {
          send(chrome.runtime.lastError?.message || {args: arguments.length})
        })
      }
      return true
    })
  `,
    ['privacy'],
  )
  const id = await panel.evaluate(() => chrome.runtime.id)
  const read = () => panel.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({}))
  const applied = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find((wc) => wc.getURL() === url)
          ?.getWebRTCIPHandlingPolicy(),
      d.url,
    )
  const panelWindow = await d.app.browserWindow(panel)
  await panelWindow.evaluate((w) => w.hide())
  await panelWindow.dispose()
  await focusNativeWindow(d, d.page)
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  expect(await ask(panel, 'read')).toContain('Allow privacy settings')
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'add', path: ['profiles', 0, 'rtcPolicy'], value: 'default_public_interface_only' },
    ])
  })
  const baseline = { value: 'default_public_interface_only', levelOfControl: free }
  await expect.poll(applied).toBe(baseline.value)
  const details = 'arc://extensions/?id=' + id
  await d.open(details)
  const grant = d.page.getByRole('switch', { name: 'Allow privacy settings' })
  await expect(grant).not.toBeChecked()
  await expect(d.page.getByText(/See and restrict WebRTC network routes/)).toBeVisible()
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await read()).toEqual(baseline)
  expect(await ask(panel, 'read')).toEqual(baseline)
  expect(await ask(panel, 'default')).toContain('cannot weaken')
  expect(await ask(panel, 'unsupported')).toContain('Expected a WebRTC')
  await expect(
    panel.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.get({ incognito: true })),
  ).rejects.toThrow(/Incognito/)
  const strict = { value: 'disable_non_proxied_udp', levelOfControl: owned }
  expect(await ask(panel, strict.value)).toEqual({ args: 0 })
  expect(await read()).toEqual(strict)
  await expect.poll(applied).toBe(strict.value)
  await expect.poll(() => ask(panel, 'events')).toEqual([strict])
  await d.open('arc://settings/cookies')
  const web = d.page.locator('.web-settings:visible')
  const setting = web.getByRole('combobox', { name: 'WebRTC IP handling' })
  await expect(setting).toBeDisabled()
  await expect(setting).toHaveValue(strict.value)
  await setting.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const icon = web.getByRole('img', { name: 'WebRTC IP handling' })
  await expect(icon).toHaveAccessibleDescription('This setting is enforced by the "Notebook" extension.')
  await d.snap(info.outputPath('extension-webrtc.png'))
  // Refresh a different site request setting without losing the override.
  await web.getByRole('switch', { name: /opt-out request/ }).click()
  expect(await applied()).toBe(strict.value)
  await panel.evaluate(() => chrome.privacy.network.webRTCIPHandlingPolicy.clear({}))
  await expect(setting).toBeEnabled()
  await expect(setting).toHaveValue(baseline.value)
  await expect.poll(applied).toBe(baseline.value)
  await expect.poll(() => ask(panel, 'events')).toEqual([strict, baseline])
  await panel.evaluate(() =>
    chrome.privacy.network.webRTCIPHandlingPolicy.set({
      value: 'disable_non_proxied_udp',
      scope: 'regular_only',
    }),
  )
  await expect.poll(applied).toBe(strict.value)
  await d.page.keyboard.press(mod + '+w')
  await grant.click()
  await expect(grant).not.toBeChecked()
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  await expect.poll(applied).toBe(baseline.value)
  expect((await d.snapshot()).profiles[0].rtcPolicy).toBe(baseline.value)
})

test('an extension can pause translation offers and automatic packs in only its approved Profile', async ({
  desktop: d,
}, info) => {
  test.slow()
  const panel = await notebook(
    d,
    true,
    `
    const setting = chrome.privacy.services.translationServiceEnabled
    chrome.runtime.onMessage.addListener((message, sender, done) => {
      const job = message === 'read' ? setting.get({}) : setting.set({ value: false })
      Promise.resolve(job).then(value => done(value ?? 'changed'), e => done(e.message))
      return true
    })`,
    ['privacy'],
  )
  const id = await panel.evaluate(() => chrome.runtime.id)
  const read = () => panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.get({}))
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  const hidden = await d.app.browserWindow(panel)
  await hidden.evaluate((win) => win.hide())
  await hidden.dispose()
  const p = d.page
  await focusNativeWindow(d, p)
  const detail = 'arc://extensions/?id=' + id
  await d.open(detail)
  const grant = p.getByRole('switch', { name: 'Allow privacy settings' })
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await ask(panel, 'read')).toEqual({ value: true, levelOfControl: free })
  await panel.evaluate(() => {
    const events: unknown[] = []
    Object.assign(window, { changedOffers: events })
    chrome.privacy.services.translationServiceEnabled.onChange.addListener((value) => events.push(value))
  })
  const languages = 'arc://settings/languages'
  await d.open(languages)
  const offer = p.getByRole('switch', { name: 'Offer to translate pages' })
  await expect(offer).toBeChecked()
  await offer.click()
  await expect.poll(read).toEqual({ value: false, levelOfControl: free })
  await expect(
    panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.set({ value: true })),
  ).rejects.toThrow(/cannot turn it on/)
  await offer.click()
  await expect.poll(read).toEqual({ value: true, levelOfControl: free })

  const prompt = 'Add languages to automatically translate'
  await p.getByRole('button', { name: prompt }).click()
  const dialog = p.getByRole('dialog', { name: prompt })
  await dialog.getByLabel('Add French', { exact: true }).check()
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  const before = (await d.snapshot()).profiles[0].translation
  expect(before).toMatchObject({ automatic: { fr: '' } })
  expect(await ask(panel, 'pause')).toBe('changed')
  const off = { value: false, levelOfControl: owned }
  await expect.poll(read).toEqual(off)
  await expect(offer).toBeDisabled()
  await expect(offer).not.toBeChecked()
  await expect(p.locator('.web-settings')).toContainText('Notebook')
  await d.snap(info.outputPath('translation-paused.png'))
  await expect
    .poll(() => panel.evaluate(() => Reflect.get(window, 'changedOffers')))
    .toEqual([{ value: false, levelOfControl: free }, { value: true, levelOfControl: free }, off])
  const traffic = await d.app.evaluateHandle(({ net }) => {
    const log: string[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    net.fetch = globalThis.fetch = async (resource) => {
      log.push(String(resource))
      if (String(resource).includes('translations-data')) await gate
      throw Error('Offline translation test')
    }
    return { log, release }
  })
  const packs = () =>
    traffic.evaluate(({ log }) => log.filter((url) => url.includes('translations-data')).length)
  const notice = p.locator('.translation-available')
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await expect(notice).toBeVisible()
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await d.ready('Jardin de Paris')
  await expect(notice).toHaveCount(0)
  expect(await packs()).toBe(0)
  await panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.clear({}))
  await expect(notice).toBeVisible()
  await panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.set({ value: false }))
  await expect(notice).toHaveCount(0)
  expect(await packs()).toBe(0)

  // Stall the first automatic download. The extension may stop the job,
  // but must not prevent a manual translation on this same document.
  await panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.clear({}))
  await d.open(d.url + 'fr#hold')
  await d.ready('Jardin de Paris')
  await expect.poll(packs).toBeGreaterThan(0)
  await expect(notice).toHaveText('Translating…')
  await panel.evaluate(() => chrome.privacy.services.translationServiceEnabled.set({ value: false }))
  await expect(notice).toHaveCount(0)
  // Use the page menu without selecting the word under a secondary click.
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend', '<div id="blank" style="height:40px"></div>')`,
  )
  await pick(d, () => d.guestClick('#blank', [], undefined, 'right'), ['Translate to English'])
  await expect(notice).toHaveText('Translating…')
  await traffic.evaluate(({ release }) => release())
  await expect(p.getByText('Translation error (language pack unavailable)')).toBeVisible()
  await expect(notice).toHaveCount(0)
  expect(await d.guest('document.querySelector("h1").textContent')).toBe('La vie est belle.')
  const requests = await packs()

  await d.open(detail)
  await grant.click()
  await expect(grant).not.toBeChecked()
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  expect((await d.snapshot()).profiles[0].translation).toEqual(before)
  await d.open(d.url + 'fr#restored')
  await d.ready('Jardin de Paris')
  await expect.poll(packs).toBeGreaterThan(requests)
  await traffic.dispose()
})

test('an extension can stop referrers in its own Profile without learning the URLs or undoing an opt-out', async ({
  desktop: d,
}, info) => {
  test.slow()
  await d.skip()
  await addStudioProfile(d)
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'referrers'], value: false }])
  })
  await d.restart()
  const panel = await installNotebook(d, {
    worker: `
    const setting = chrome.privacy.websites.referrersEnabled
    chrome.runtime.onMessage.addListener((message,sender,done)=>{
      const job = message === 'read' ? setting.get({}) : setting.set({ value: message === 'on' })
      Promise.resolve(job).then(value=>done(value ?? 'changed'), e=>done(e.message))
      return true
    })`,
    search: ['privacy'],
    openPage: true,
  })
  const id = await panel.evaluate(() => chrome.runtime.id)
  const read = () => panel.evaluate(() => chrome.privacy.websites.referrersEnabled.get({}))
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  const hidden = await d.app.browserWindow(panel)
  await hidden.evaluate((win) => win.hide())
  await hidden.dispose()
  const p = d.page
  await focusNativeWindow(d, p)
  const detail = 'arc://extensions/?id=' + id
  await d.open(detail)
  const grant = p.getByRole('switch', { name: 'Allow privacy settings' })
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await ask(panel, 'read')).toEqual({ value: false, levelOfControl: free })
  expect(await ask(panel, 'on')).toContain('cannot turn it on')
  await d.open('arc://settings/privacy')
  const toggle = p.locator('.web-settings:visible').getByRole('switch', { name: /Send referrers/ })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect.poll(read).toEqual({ value: true, levelOfControl: free })

  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/probe') {
      res.end(req.headers.referer ?? '')
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<title>Postcard</title>')
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/private-path'
    const probe = () => d.guest("fetch('/probe',{referrerPolicy:'unsafe-url'}).then(r=>r.text())")
    await d.open(url)
    await d.ready('Postcard')
    expect(await probe()).toBe(url)
    await panel.evaluate(() => {
      const changes: unknown[] = []
      Object.assign(window, { changes })
      chrome.privacy.websites.referrersEnabled.onChange.addListener((value) => changes.push(value))
    })
    expect(await ask(panel, 'off')).toBe('changed')
    await expect.poll(probe).toBe('')
    const clear = () => panel.evaluate(() => chrome.privacy.websites.referrersEnabled.clear({}))
    await clear()
    expect(await probe()).toBe(url)
    expect(await ask(panel, 'off')).toBe('changed')
    await expect.poll(probe).toBe('')
    await d.open('arc://settings/privacy')
    await expect(toggle).toBeDisabled()
    await expect(toggle).not.toBeChecked()
    await expect(p.locator('.web-settings:visible')).toContainText('Notebook')
    await toggle.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await d.snap(info.outputPath('extension-referrers.png'))
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await d.open(url)
    await d.ready('Postcard')
    expect(await probe()).toBe(url)
    const off = { value: false, levelOfControl: owned }
    await expect
      .poll(() => panel.evaluate(() => Reflect.get(window, 'changes')))
      .toEqual([off, { value: true, levelOfControl: free }, off])
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await d.open(detail)
    await grant.click()
    await expect(grant).not.toBeChecked()
    await expect(read()).rejects.toThrow(/Allow privacy settings/)
    await d.open(url)
    await d.ready('Postcard')
    expect(await probe()).toBe(url)
    expect((await d.snapshot()).profiles[0].referrers).toBe(true)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('an approved extension can request Do Not Track only for its Profile and cannot cancel the user’s request', async ({
  desktop: d,
}, info) => {
  test.slow()
  await d.skip()
  await addStudioProfile(d)
  const panel = await installNotebook(d, {
    worker: `
    const setting = chrome.privacy.websites.doNotTrackEnabled
    chrome.runtime.onMessage.addListener((message,sender,done)=>{
      const job = message === 'read' ? setting.get({}) : setting.set({ value: message === 'on' })
      Promise.resolve(job).then(value=>done(value ?? 'changed'), e=>done(e.message))
      return true
    })`,
    search: ['privacy'],
    openPage: true,
  })
  const id = await panel.evaluate(() => chrome.runtime.id)
  const read = () => panel.evaluate(() => chrome.privacy.websites.doNotTrackEnabled.get({}))
  await expect(read()).rejects.toThrow(/Allow privacy settings/)
  const hidden = await d.app.browserWindow(panel)
  await hidden.evaluate((win) => win.hide())
  await hidden.dispose()
  const p = d.page
  await focusNativeWindow(d, p)
  const detail = 'arc://extensions/?id=' + id
  await d.open(detail)
  const grant = p.getByRole('switch', { name: 'Allow privacy settings' })
  await expect(p.getByText(/See and turn on Do Not Track/)).toBeVisible()
  await grant.click()
  await expect(grant).toBeChecked()
  const normal = { value: false, levelOfControl: free }
  const enabled = { value: true, levelOfControl: owned }
  expect(await ask(panel, 'read')).toEqual(normal)
  await panel.evaluate(() => {
    const changes: unknown[] = []
    Object.assign(window, { changes })
    chrome.privacy.websites.doNotTrackEnabled.onChange.addListener((value) => changes.push(value))
  })
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/probe') {
      res.end(JSON.stringify([req.headers.dnt, req.headers['sec-gpc']]))
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<script>window.entered = navigator.doNotTrack</script><title>Seabird</title>')
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const probe = () => d.guest("fetch('/probe').then(r=>r.json())")
    const visit = async (path: string, value: string | null) => {
      await d.open(url + path)
      await d.ready('Seabird')
      expect(await d.guest('window.entered')).toBe(value)
      expect(await probe()).toEqual([value, null])
    }
    await visit('/before', null)
    expect(await ask(panel, 'on')).toBe('changed')
    await expect.poll(probe).toEqual(['1', null])
    expect(await read()).toEqual(enabled)
    await panel.evaluate(() => chrome.privacy.websites.doNotTrackEnabled.clear({}))
    expect(await probe()).toEqual([null, null])
    expect(await read()).toEqual(normal)
    expect(await ask(panel, 'on')).toBe('changed')
    await visit('/enabled', '1')
    expect((await d.snapshot()).profiles[0].doNotTrack).toBeUndefined()
    const toggle = p.locator('.web-settings:visible').getByRole('switch', { name: /Do Not Track/ })
    await d.open('arc://settings/cookies')
    await expect(toggle).toBeDisabled()
    await expect(toggle).toBeChecked()
    await expect(p.locator('.web-settings:visible')).toContainText('Notebook')
    await toggle.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const settings = p.locator('.web-settings:visible')
    const track = toggle.locator('.ws-switch')
    const measure = () =>
      track.evaluate((el) => {
        const bar = getComputedStyle(el)
        const knob = getComputedStyle(el, '::after')
        const matrix = new DOMMatrix(knob.transform)
        return [
          bar.backgroundColor,
          bar.borderLeftWidth,
          knob.backgroundColor,
          knob.width,
          parseFloat(knob.left) + matrix.e,
        ]
      })
    for (const mode of ['light', 'dark'] as const) {
      await p.evaluate(async (value) => {
        const { revision } = await window.arc.request('bootstrap', undefined)
        window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'appearance'], value }])
      }, mode)
      const dark = mode === 'dark'
      await expect(settings).toHaveAttribute('data-dark', String(dark))
      await expect
        .poll(measure)
        .toEqual([
          dark ? 'rgba(227, 227, 227, 0.12)' : 'rgba(31, 31, 31, 0.12)',
          '0px',
          dark ? 'rgb(31, 31, 31)' : 'rgb(255, 255, 255)',
          '12px',
          12,
        ])
      await d.snap(info.outputPath(dark ? 'extension-dnt-dark.png' : 'extension-dnt.png'))
    }
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await visit('/unrelated', null)
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await expect
      .poll(() => panel.evaluate(() => Reflect.get(window, 'changes')))
      .toEqual([enabled, normal, enabled])
    await panel.evaluate(() => chrome.privacy.websites.doNotTrackEnabled.clear({}))
    await expect(toggle).toBeEnabled()
    await toggle.click()
    const confirming = p.getByRole('dialog', { name: 'Do Not Track' })
    await expect(confirming).toBeVisible()
    expect(await ask(panel, 'on')).toBe('changed')
    await expect(confirming).toHaveCount(0)
    await panel.evaluate(() => chrome.privacy.websites.doNotTrackEnabled.clear({}))
    await expect(toggle).toBeEnabled()
    await expect(confirming).toHaveCount(0)
    expect(await ask(panel, 'on')).toBe('changed')
    await d.open(detail)
    await grant.click()
    await expect(grant).not.toBeChecked()
    await expect(read()).rejects.toThrow(/Allow privacy settings/)
    await visit('/revoked', null)
    await d.open('arc://settings/cookies')
    await expect(toggle).toBeEnabled()
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await p
      .getByRole('dialog', { name: 'Do Not Track' })
      .getByRole('button', { name: 'Confirm' })
      .click()
    await expect(toggle).toBeChecked()
    await d.open(detail)
    await grant.click()
    await expect(grant).toBeChecked()
    expect(await ask(panel, 'read')).toEqual({ value: true, levelOfControl: free })
    expect(await ask(panel, 'off')).toContain('cannot turn off Do Not Track')
    await visit('/confirmed', '1')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
