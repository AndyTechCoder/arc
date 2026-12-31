import type { Page } from 'playwright'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from './browser'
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
  await expect(prompt).toContainText('See and restrict link auditing and page preloading')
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
