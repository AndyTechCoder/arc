import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { addStudioProfile } from './studio'

const worker = [
  'const pins=[],clicks=[]',
  'const a=chrome.action',
  'a.onUserSettingsChanged.addListener(value=>pins.push(value.isOnToolbar))',
  'let page',
  'a.onClicked.addListener(tab=>{clicks.push(tab.id);page={id:tab.id,url:tab.url,title:tab.title}})',
  'async function run(msg){',
  "if(msg==='events')return {pins,clicks}",
  "if(msg==='page')return {page,active:(await chrome.tabs.query({active:true}))[0]}",
  "if(msg?.op==='open'){",
  '  await a.openPopup({windowId:msg.windowId})',
  "  return 'shown'",
  '}',
  "if(msg==='enable'){",
  '  const [{id:tabId}]=await chrome.tabs.query({active:true})',
  "  const canvas=new OffscreenCanvas(32,32),g=canvas.getContext('2d')",
  "  g.fillStyle='#ab1125';g.fillRect(0,0,32,32)",
  '  await a.setIcon({tabId,imageData:{32:g.getImageData(0,0,32,32)}})',
  "  await a.setBadgeBackgroundColor({tabId,color:'#123456'})",
  '  await a.setBadgeTextColor({tabId,color:[88,221,238,255]})',
  "  await a.setBadgeText({tabId,text:'7'})",
  "  await a.setTitle({tabId,title:'Save this map'})",
  '  await a.enable(tabId)',
  '  return {tabId,active:await a.isEnabled(tabId),global:await a.isEnabled()}',
  '}',
  '}',
  'chrome.runtime.onMessage.addListener((msg,_,respond)=>{run(msg).then(respond,error=>respond({error:String(error)}));return true})',
].join('\n')

async function compass(d: Desktop, second = false, permissions = ['tabs']) {
  await d.skip()
  if (second) await addStudioProfile(d)
  const dir = join(d.profile, 'Compass')
  await mkdir(dir)
  await Promise.all([
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        name: 'Compass',
        version: '1.0',
        manifest_version: 3,
        permissions,
        action: { default_state: 'disabled' },
        options_ui: { page: 'settings.html', open_in_tab: false },
        background: { service_worker: 'worker.js' },
      }),
    ),
    writeFile(join(dir, 'worker.js'), worker),
    writeFile(join(dir, 'route.html'), '<title>Timetable</title><p>Peek route</p>'),
    writeFile(join(dir, 'settings.html'), '<title>Compass</title><p>Compass controls</p>'),
  ])
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await d.page.evaluate(async (profileId) => {
    const rows = await window.arc.request('extensions', { profileId, op: 'add' })
    const id = rows.find((item) => item.name === 'Compass')!.id
    await window.arc.request('extensions', { profileId, id, op: 'options' })
    return id
  }, profileId)
  const doc = () =>
    d.app.windows().find((p) => p.url() === 'chrome-extension://' + id + '/settings.html')
  await expect.poll(() => !!doc()).toBe(true)
  const options = doc()!
  await expect(options.getByText('Compass controls')).toBeVisible()
  await focusNativeWindow(d, d.page)
  const events = () => options.evaluate(() => chrome.runtime.sendMessage('events')).catch(() => null)
  await expect.poll(events).toEqual({ pins: [], clicks: [] })
  await d.open()
  await d.ready('Hotel de Russie')
  return { options, events, id }
}

test('disabled worker actions keep a context menu, report pin changes and accept a canvas icon for the active tab', async ({
  desktop: d,
}, info) => {
  const { options, events, id } = await compass(d)
  const user = () => options.evaluate(() => chrome.action.getUserSettings())
  expect(await user()).toEqual({ isOnToolbar: false })
  const p = d.page
  const field = p.locator('.sidebar .address')
  await field.hover()
  await field.locator('.site-trigger').click()
  const tile = p.locator('.site-ext .icon-btn')
  await expect(tile).toHaveAttribute('aria-disabled', 'true')
  await tile.hover()
  await p.getByRole('button', { name: 'Pin Compass' }).click()
  await expect.poll(events).toMatchObject({ pins: [true] })
  await p.keyboard.press('Escape')
  expect(await user()).toEqual({ isOnToolbar: true })
  const pin = field.locator('.extension-pin')
  await field.hover()
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await expect(pin.locator('.action-icon')).toHaveCSS('filter', 'grayscale(1)')
  // Observe the point the native menu hands off to the renderer. The
  // worker can finish enabling the tab before an old IPC reply arrives.
  await p.evaluate(() => {
    window.arc.on('extensionAction', ({ id, guestId }) => {
      document.body.dataset.activation = id + ':' + guestId
    })
  })
  await pin.click({ force: true })
  await applicationAction(d, 'extension:' + id)
  const changed = await options.evaluate(() => chrome.runtime.sendMessage('enable'))
  expect(changed).toEqual({ active: true, global: false, tabId: expect.any(Number) })
  expect(await events()).toMatchObject({ clicks: [] })
  await field.hover()
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await expect(pin).toHaveAttribute('data-tip', 'Save this map')
  const badge = pin.locator('.action-badge')
  await expect(badge).toHaveText('7')
  await expect(badge).toHaveCSS('color', 'rgb(88, 221, 238)')
  await expect(badge).toHaveCSS('background-color', 'rgb(18, 52, 86)')
  await expect
    .poll(() => pin.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(32)
  await d.snap(info.outputPath('extension-worker-badge.png'))
  expect(await p.locator('body').getAttribute('data-activation')).toBeNull()
  await pin.click()
  await expect.poll(events).toMatchObject({ clicks: [changed.tabId] })
  await applicationAction(d, 'extension:' + id)
  await expect(p.locator('body')).toHaveAttribute('data-activation', id + ':' + changed.tabId)
  await expect.poll(events).toMatchObject({ clicks: [changed.tabId, changed.tabId] })
  await d.guest("history.pushState(null,'','#section')")
  await expect(badge).toHaveText('7')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await field.hover()
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await expect(badge).toHaveCount(0)
  await pick(d, () => pin.click({ button: 'right', force: true }), ['Unpin'])
  await expect(pin).toHaveCount(0)
  await expect.poll(events).toEqual({ clicks: [changed.tabId, changed.tabId], pins: [true, false] })
  expect(await user()).toEqual({ isOnToolbar: false })
})

test('global actions, explicit overrides and cleared badges follow the owning Profile only', async ({
  desktop: d,
}) => {
  const { options, id } = await compass(d, true)
  const state = await options.evaluate(async () => {
    const a = chrome.action
    const [{ id: tabId }] = await chrome.tabs.query({ active: true })
    await new Promise<void>((resolve) => a.enable(resolve))
    await a.setBadgeText({ text: '99' })
    await a.setPopup({ popup: 'settings.html' })
    await a.disable(tabId)
    await a.setTitle({ tabId, title: 'Here' })
    await a.setBadgeText({ tabId, text: '' })
    const empty = await a.getBadgeText({ tabId })
    await a.setBadgeText({ tabId, text: null as unknown as string })
    return {
      enabled: await a.isEnabled(),
      local: await a.isEnabled(tabId),
      text: await a.getBadgeText({ tabId }),
      empty,
      title: await a.getTitle({ tabId }),
      popup: await a.getPopup({ tabId }),
      callback: await new Promise<boolean>((resolve) => a.isEnabled(tabId, resolve)),
    }
  })
  expect(state).toEqual({
    enabled: true,
    local: false,
    empty: '',
    text: '99',
    title: 'Here',
    popup: 'chrome-extension://' + id + '/settings.html',
    callback: false,
  })
  await expect(
    options.evaluate(() => chrome.action.setBadgeTextColor({ color: [0, 0, 0, 0] })),
  ).rejects.toThrow(/Invalid color/)
  await expect(
    options.evaluate(() => chrome.action.setPopup({ popup: 'https://example.test/' })),
  ).rejects.toThrow(/Invalid extension popup/)
  await expect(options.evaluate(() => chrome.action.openPopup())).rejects.toThrow(/disabled/)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const other = await d.app.evaluate(
    ({ webContents }) => webContents.getAllWebContents().find((c) => c.getURL().endsWith('/next'))!.id,
  )
  await expect(options.evaluate((id) => chrome.action.disable(id), other)).rejects.toThrow(/No such tab/)
  await expect(
    options.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), other),
  ).rejects.toThrow(/No such tab/)
  expect(await options.evaluate(() => chrome.action.isEnabled())).toBe(true)
})

test('a worker opens the current Peek action only in its active window and Profile', async ({
  desktop: d,
}) => {
  const { options, events, id } = await compass(d, true)
  const p = d.page
  const win = await d.app.browserWindow(p)
  const windowId = await win.evaluate((w) => w.id)
  await win.dispose()
  const call = (windowId: number) =>
    options.evaluate((windowId) => chrome.runtime.sendMessage({ op: 'open', windowId }), windowId)
  await options.evaluate(async () => {
    await chrome.action.enable()
    await chrome.action.setPopup({ popup: 'settings.html' })
  })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const field = p.locator('.page-frame.visible.peek webview')
  const tabId = await field.evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await options.evaluate((tabId) => chrome.action.setPopup({ tabId, popup: 'route.html' }), tabId)
  await d.guestClick('input')
  expect(await call(windowId + 500)).toMatchObject({ error: expect.stringMatching(/active window/) })
  expect(await call(windowId + 0.5)).toMatchObject({ error: expect.stringMatching(/Invalid window/) })
  for (const target of [-2, windowId]) {
    const pending = d.app.waitForEvent('window', { timeout: 7000 })
    expect(await call(target)).toBe('shown')
    const popup = await pending
    await expect(popup.getByText('Peek route')).toBeVisible()
    expect(popup.url()).toBe('chrome-extension://' + id + '/route.html')
    const holder = await d.app.browserWindow(popup)
    expect(await holder.evaluate((w) => [w.getParentWindow()?.id, w.isVisible()])).toEqual([
      windowId,
      true,
    ])
    await holder.dispose()
    await popup.close()
    await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  }
  expect(await events()).toEqual({ pins: [], clicks: [] })
  await p.keyboard.press('Escape')
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await call(windowId)).toMatchObject({ error: expect.stringMatching(/active window/) })
})

for (const permitted of [true, false]) {
  test(`an action worker ${permitted ? 'with' : 'without'} activeTab requests page details from a real click`, async ({
    desktop: d,
  }) => {
    const { options, events, id } = await compass(d, false, permitted ? ['activeTab'] : [])
    const read = () => options.evaluate(() => chrome.runtime.sendMessage('page'))
    const { active } = await read()
    expect(active.id).toBeGreaterThan(0)
    expect(active).not.toHaveProperty('url')
    await options.evaluate(() => chrome.runtime.sendMessage('enable'))
    expect((await read()).active).not.toHaveProperty('url')
    await applicationAction(d, 'extension:' + id)
    await expect.poll(events).toMatchObject({ clicks: [active.id] })
    const after = await read()
    for (const tab of [after.active, after.page]) {
      expect(tab.id).toBe(active.id)
      if (permitted) expect(tab).toMatchObject({ url: d.url, title: 'Hotel de Russie' })
      else {
        expect(tab).not.toHaveProperty('url')
        expect(tab).not.toHaveProperty('title')
      }
    }
  })
}
