import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { addStudioProfile } from './studio'
import { captureNative } from './windowCapture'

async function panelFixture(d: Desktop, worker = false, profiles = false) {
  await d.skip()
  if (profiles) await addStudioProfile(d)
  const directory = join(d.profile, 'Side notes')
  await mkdir(directory)
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Side notes',
      version: '1.0',
      permissions: ['tabs', 'sidePanel'],
      options_ui: { page: 'options.html', open_in_tab: false },
      action: { default_title: 'Side notes' },
      side_panel: { default_path: 'panel.html' },
      background: worker ? { service_worker: 'worker.js' } : undefined,
    }),
  )
  await writeFile(
    join(directory, 'options.html'),
    '<!doctype html><title>Notes</title><p>Notes settings</p>',
  )
  await writeFile(
    join(directory, 'panel.html'),
    '<!doctype html><title>Shared journal</title><h2>Today</h2><textarea autofocus></textarea><a href="' +
      d.url +
      'next">Go to gardens</a>',
  )
  await writeFile(
    join(directory, 'local.html'),
    '<!doctype html><title>Page notes</title><textarea autofocus></textarea>',
  )
  if (worker)
    await writeFile(
      join(directory, 'worker.js'),
      [
        'const seen=[]; let error',
        'chrome.sidePanel.onOpened.addListener(event=>seen.push(event))',
        'chrome.action.onClicked.addListener(tab=>chrome.sidePanel.open({tabId:tab.id}).catch(e=>{error=e.message}))',
        'chrome.runtime.onMessage.addListener((op,_,reply)=>{',
        '  chrome.sidePanel.getOptions({},options=>reply({seen,options,error}))',
        '  return true',
        '})',
      ].join('\n'),
    )
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, directory)
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await d.page.evaluate(async (profileId) => {
    const installed = await window.arc.request('extensions', { op: 'add', profileId })
    return installed.find((item) => item.name === 'Side notes')!.id
  }, profileId)
  await d.open()
  await d.ready('Hotel de Russie')
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
    { profileId, id },
  )
  const options = await opening
  await expect(options.getByText('Notes settings')).toBeVisible()
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const initial = await options.evaluate(async () => {
    const seen: unknown[] = []
    Reflect.set(window, 'seen', seen)
    for (const action of ['onOpened', 'onClosed'])
      Reflect.get(chrome.sidePanel, action).addListener((event: unknown) => seen.push([action, event]))
    return {
      options: await chrome.sidePanel.getOptions({}),
      behavior: await chrome.sidePanel.getPanelBehavior(),
      layout: await Reflect.get(chrome.sidePanel, 'getLayout')(),
    }
  })
  expect(initial).toEqual({
    options: { enabled: true, path: 'panel.html' },
    behavior: { openPanelOnActionClick: false },
    layout: { side: 'right' },
  })
  await focusNativeWindow(d, d.page)
  const panel = d.page.getByRole('complementary', { name: 'Side notes side panel' })
  const read = (path = 'panel.html') =>
    d.app.evaluate(
      async ({ webContents }, url) => {
        const view = webContents.getAllWebContents().find((w) => w.getURL() === url)
        if (!view) return null
        return {
          id: view.id,
          focus: view.isFocused(),
          ...(await view.executeJavaScript(
            `({text:document.querySelector('textarea')?.value,width:innerWidth,height:innerHeight,origin:location.protocol,bridge:typeof window.arc,api:typeof chrome.sidePanel?.open})`,
          )),
        }
      },
      'chrome-extension://' + id + '/' + path,
    )
  const run = (tabId = first.id!) =>
    d.page.evaluate(({ profileId, id, tabId }) => window.arc.runExtension(profileId, id, tabId), {
      profileId,
      id,
      tabId,
    })
  const type = (text: string, path = 'panel.html') =>
    d.app.evaluate(
      async ({ webContents }, { url, text }) => {
        const view = webContents.getAllWebContents().find((w) => w.getURL() === url)!
        await view.executeJavaScript("document.querySelector('textarea').focus()")
        await view.insertText(text)
      },
      { url: 'chrome-extension://' + id + '/' + path, text },
    )
  return { options, panel, first, run, read, type, id, profileId }
}

test('the extension action opens a real panel, preserves the page, resizes and dismisses without a divider left behind', async ({
  desktop: d,
}, info) => {
  const { options, first, read, type, panel, run } = await panelFixture(d)
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  const p = d.page
  // macOS includes the child options window when capturing its parent.
  // Leave the options page running for event observations, out of the way.
  const settings = await d.app.browserWindow(options)
  try {
    await settings.evaluate((win) => win.hide())
  } finally {
    await settings.dispose()
  }
  const original = (await d.guest('window.article=23; innerWidth')) as number
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .address .site-trigger').click()
  await p.locator('.site-card').getByRole('button', { name: 'Side notes', exact: true }).click()
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Shared journal')
  await expect
    .poll(() => read())
    .toMatchObject({
      width: 360,
      focus: true,
      bridge: 'undefined',
      api: 'function',
      origin: 'chrome-extension:',
    })
  await expect.poll(() => d.guest('innerWidth')).toBe(original - 370)
  await type('A live draft')
  await expect.poll(() => read()).toMatchObject({ text: 'A live draft' })
  const handle = await d.app.browserWindow(p)
  try {
    await captureNative(handle, info.outputPath('extension-panel.png'), true)
    // Moving the right edge need not change the panel's width. Both
    // Chromium views still have to follow the resized native window.
    const size = await handle.evaluate((win) => win.getSize())
    const rightMargin = () =>
      handle.evaluate((win: Electron.BrowserWindow) => {
        const slot = win.contentView.children.find(
          (v) =>
            v.getVisible() &&
            v.children.some(
              (child) =>
                'webContents' in child &&
                (child as Electron.WebContentsView).webContents.getURL().endsWith('/panel.html'),
            ),
        )
        const bounds = slot?.getBounds()
        return bounds && win.getContentBounds().width - bounds.x - bounds.width
      })
    await handle.evaluate((win, [w, h]) => win.setSize(w - 56, h), size)
    await expect.poll(rightMargin).toBe(10)
    await handle.evaluate((win, [w, h]) => win.setSize(w, h), size)
    await expect.poll(rightMargin).toBe(10)
  } finally {
    await handle.dispose()
  }
  const grip = panel.getByRole('separator')
  const rect = (await grip.boundingBox())!
  await p.mouse.move(rect.x + 5, rect.y + 88)
  await p.mouse.down()
  await p.mouse.move(rect.x + 45, rect.y + 88, { steps: 8 })
  await p.mouse.up()
  await expect.poll(() => read()).toMatchObject({ width: 320, text: 'A live draft' })
  expect((await d.snapshot()).settings.extensionPanelWidth).toBe(320)
  await grip.press('ArrowLeft')
  await expect.poll(() => read()).toMatchObject({ width: 330 })
  await grip.dblclick()
  await expect.poll(() => read()).toMatchObject({ width: 360 })
  await p.keyboard.press(mod + '+t')
  await expect(p.locator('.command input')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect.poll(() => read()).toMatchObject({ text: 'A live draft' })
  expect(await d.guest('window.article')).toBe(23)
  await run()
  await expect(panel).toHaveCount(0)
  await expect(grip).toHaveCount(0)
  await expect.poll(() => read()).toBe(null)
  await expect.poll(() => d.guest('innerWidth')).toBe(original)
  await expect
    .poll(() => options.evaluate(() => Reflect.get(window, 'seen')))
    .toEqual([
      ['onOpened', { windowId: first.windowId, path: 'panel.html' }],
      ['onClosed', { windowId: first.windowId, path: 'panel.html' }],
    ])
})

test('global and tab-local panels remember different drafts, follow Profile selection and disappear on disable', async ({
  desktop: d,
}) => {
  const { options, first, run, read, type, panel, profileId, id } = await panelFixture(d, false, true)
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  await run()
  await expect(panel).toContainText('Shared journal')
  await type('Global')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const second = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(first.id).not.toBe(second.id)
  await expect(panel).toContainText('Shared journal')
  await options.evaluate(
    (tabId) => chrome.sidePanel.setOptions({ tabId, path: 'local.html' }),
    second.id!,
  )
  await expect(panel).toHaveCount(0)
  await run(second.id!)
  await expect(panel).toContainText('Page notes')
  await type('Local', 'local.html')
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
  await d.ready('Hotel de Russie')
  await expect(panel).toContainText('Shared journal')
  await expect.poll(() => read()).toMatchObject({ text: 'Global' })
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), second.id!)
  await d.ready('Italian Gardens')
  await expect(panel).toContainText('Page notes')
  await expect.poll(() => read('local.html')).toMatchObject({ text: 'Local' })
  await options.evaluate((tabId) => Reflect.get(chrome.sidePanel, 'close')({ tabId }), second.id!)
  await expect(panel).toHaveCount(0)
  await expect.poll(() => read('local.html')).toBeNull()
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
  await d.ready('Hotel de Russie')
  await expect(panel).toContainText('Shared journal')
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await expect(panel).toHaveCount(0)
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:1' }))
  await expect(panel).toContainText('Shared journal')
  await expect.poll(() => read()).toMatchObject({ text: 'Global' })
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'disable', profileId, id }),
    { profileId, id },
  )
  await expect(panel).toHaveCount(0)
  await expect.poll(() => read()).toBeNull()
})

test('worker clicks can open a side panel once, but background open, escaping paths and a tab-only close of a global panel fail', async ({
  desktop: d,
}) => {
  const { options, first, read, panel, run } = await panelFixture(d, true)
  const state = () => options.evaluate(() => chrome.runtime.sendMessage('report'))
  expect(await state()).toMatchObject({ seen: [], options: { path: 'panel.html', enabled: true } })
  const denials = await options.evaluate(async (tabId) => {
    return Promise.all(
      [
        chrome.sidePanel.open({ tabId }),
        chrome.sidePanel.setOptions({ path: 'https://example.test/other' }),
        chrome.sidePanel.setOptions({ path: '../other.html' }),
        chrome.sidePanel.setOptions({ tabId: 999999, path: 'local.html' }),
      ].map((p) =>
        p.then(
          () => false,
          () => true,
        ),
      ),
    )
  }, first.id!)
  expect(denials).toEqual([true, true, true, true])
  await expect(panel).toHaveCount(0)
  await run()
  await expect(panel).toContainText('Shared journal')
  await expect.poll(state).toMatchObject({ seen: [{ windowId: first.windowId, path: 'panel.html' }] })
  expect(
    await options.evaluate(
      async (tabId) =>
        Promise.all([
          chrome.sidePanel.open({ tabId }).then(
            () => false,
            () => true,
          ),
          Reflect.get(
            chrome.sidePanel,
            'close',
          )({ tabId }).then(
            () => false,
            () => true,
          ),
        ]),
      first.id!,
    ),
  ).toEqual([true, true])
  await expect(panel).toContainText('Shared journal')
  await options.evaluate(
    (windowId) => Reflect.get(chrome.sidePanel, 'close')({ windowId }),
    first.windowId,
  )
  await expect(panel).toHaveCount(0)
  await expect.poll(() => read()).toBeNull()
})

test('Open side panel dismisses Site Control, sends web links to a tab and restores width and action preference after restart', async ({
  desktop: d,
}) => {
  const { panel, options, id } = await panelFixture(d)
  async function action() {
    await d.page.locator('.sidebar .address').hover()
    await d.page.locator('.sidebar .address .site-trigger').click()
    return d.page.locator('.site-card').getByRole('button', { name: 'Side notes', exact: true })
  }
  await pick(d, await action(), ['Open side panel'])
  await expect(d.page.locator('.site-card')).toHaveCount(0)
  await expect(panel).toContainText('Shared journal')
  await panel.getByRole('separator').press('Shift+ArrowLeft')
  await expect(panel).toHaveCSS('width', '400px')
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  await d.app.evaluate(({ webContents }, id) => {
    const view = webContents
      .getAllWebContents()
      .find((w) => w.getURL() === 'chrome-extension://' + id + '/panel.html')!
    return view.executeJavaScript('document.querySelector("a").click()')
  }, id)
  await d.ready('Italian Gardens')
  await expect(panel).toContainText('Shared journal')
  await panel.getByRole('button', { name: 'Close side panel' }).click()
  await expect(panel).toHaveCount(0)
  await d.restart()
  await d.ready('Italian Gardens')
  const restored = d.page.locator('.extension-panel')
  await expect(restored).toHaveCount(0)
  await (await action()).click()
  await expect(restored).toContainText('Shared journal')
  await expect(restored).toHaveCSS('width', '400px')
})

test('a tab-local panel and its unfinished draft travel with a live tab while the shared panel stays in its window', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Reparenting requires a native page view')
  const { options, first, run, read, type, panel } = await panelFixture(d)
  const main = d.page
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  await run()
  await expect(panel).toContainText('Shared journal')
  await type('Remains here')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const second = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  await options.evaluate(
    (tabId) => chrome.sidePanel.setOptions({ tabId, path: 'local.html' }),
    second.id!,
  )
  await expect(panel).toHaveCount(0)
  await run(second.id!)
  await expect(panel).toContainText('Page notes')
  await type('Going with the tab', 'local.html')
  const before = await read('local.html')
  const opening = d.app.waitForEvent('window')
  const away = await options.evaluate((tabId) => chrome.windows.create({ tabId }), second.id!)
  d.page = await opening
  await d.ready('Italian Gardens')
  const moved = d.page.getByRole('complementary', { name: 'Side notes side panel' })
  await expect(moved).toContainText('Page notes')
  await expect
    .poll(() => read('local.html'))
    .toMatchObject({ id: before!.id, text: 'Going with the tab' })
  await expect(panel).toContainText('Shared journal')
  await expect.poll(() => read()).toMatchObject({ text: 'Remains here' })
  await type(' and back', 'local.html')
  await options.evaluate(({ id, windowId }) => chrome.tabs.move(id!, { windowId, index: 0 }), {
    id: second.id,
    windowId: first.windowId,
  })
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), second.id!)
  d.page = main
  await d.ready('Italian Gardens')
  await expect(panel).toContainText('Page notes')
  await expect
    .poll(() => read('local.html'))
    .toMatchObject({ id: before!.id, text: 'Going with the tab and back' })
  const event = (windowId: number) => ({ windowId, tabId: second.id, path: 'local.html' })
  await expect
    .poll(() => options.evaluate(() => Reflect.get(window, 'seen')))
    .toEqual([
      ['onOpened', { windowId: first.windowId, path: 'panel.html' }],
      ['onOpened', event(first.windowId)],
      ['onClosed', event(first.windowId)],
      ['onOpened', event(away.id!)],
      ['onClosed', event(away.id!)],
      ['onOpened', event(first.windowId)],
    ])
  await options.evaluate((tabId) => Reflect.get(chrome.sidePanel, 'close')({ tabId }), second.id!)
  await expect.poll(() => read('local.html')).toBeNull()
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
  await expect(panel).toContainText('Shared journal')
  await expect.poll(() => read()).toMatchObject({ text: 'Remains here' })
})
