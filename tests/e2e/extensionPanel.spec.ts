import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { addStudioProfile } from './studio'
import { captureNative, windowPixel } from './windowCapture'

async function panelFixture(
  d: Desktop,
  {
    worker = false,
    profiles = false,
    optional = false,
    standalone = false,
    shortcut = false,
  }: {
    worker?: boolean
    profiles?: boolean
    optional?: boolean
    standalone?: boolean
    shortcut?: boolean
  } = {},
) {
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
      commands: shortcut
        ? {
            mark: { description: 'Mark current place', suggested_key: { default: 'Ctrl+Shift+9' } },
            _execute_action: { suggested_key: { default: 'Ctrl+Shift+8' } },
          }
        : undefined,
      permissions: optional ? ['tabs'] : ['tabs', 'sidePanel'],
      optional_permissions: optional ? ['sidePanel'] : undefined,
      options_ui: { page: 'options.html', open_in_tab: false },
      action: standalone ? undefined : { default_title: 'Side notes' },
      side_panel: optional && !standalone ? undefined : { default_path: 'panel.html' },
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
        '  chrome.sidePanel.getOptions({},options=>reply({seen,options,error,denied:!!chrome.runtime.lastError}))',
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
  const initial = await options.evaluate(async (optional) => {
    const seen: unknown[] = []
    Reflect.set(window, 'seen', seen)
    for (const action of ['onOpened', 'onClosed'])
      Reflect.get(chrome.sidePanel, action).addListener((event: unknown) => seen.push([action, event]))
    if (optional) return
    return {
      options: await chrome.sidePanel.getOptions({}),
      behavior: await chrome.sidePanel.getPanelBehavior(),
      layout: await Reflect.get(chrome.sidePanel, 'getLayout')(),
    }
  }, optional)
  if (!optional)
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
  const { options, first, run, read, type, panel, profileId, id } = await panelFixture(d, {
    profiles: true,
  })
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
  const { options, first, read, panel, run } = await panelFixture(d, { worker: true })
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
  // A native edit menu belongs to the window that now owns the panel.
  await focusNativeWindow(d, d.page)
  await pick(d, async () => {
    await d.app.evaluate(({ webContents, Menu }, viewId) => {
      const old = Menu.prototype.popup
      Menu.prototype.popup = function (args) {
        Menu.prototype.popup = old
        Reflect.set(Menu, 'panelEditOwner', args?.window?.id)
        old.call(this, args)
      }
      const page = webContents.fromId(viewId)!
      page.focus()
      for (const type of ['mouseDown', 'mouseUp'] as const) {
        page.sendInputEvent({ type, button: 'right', clickCount: 1, x: 24, y: 16 })
      }
    }, before!.id)
  }, ['Select All'])
  expect(await d.app.evaluate(({ Menu }) => Reflect.get(Menu, 'panelEditOwner'))).toBe(away.id)
  await expect
    .poll(() =>
      d.app.evaluate(
        ({ webContents }, viewId) =>
          webContents
            .fromId(viewId)!
            .executeJavaScript(
              'document.querySelector("textarea").selectionEnd - document.querySelector("textarea").selectionStart',
            ),
        before!.id,
      ),
    )
    .toBe('Going with the tab'.length)
  // Collapse the selection we just made before appending to the draft.
  await d.app.evaluate(({ webContents }, id) => {
    const view = webContents.fromId(id)!
    view.sendInputEvent({ type: 'keyDown', keyCode: 'Right' })
    view.sendInputEvent({ type: 'keyUp', keyCode: 'Right' })
  }, before!.id)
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

test('optional side panels require review and close both visible and hidden pages when access ends', async ({
  desktop: d,
}, info) => {
  const { options, first, run, read, panel, profileId, id } = await panelFixture(d, {
    optional: true,
    worker: true,
  })
  const access = { permissions: ['sidePanel'] }
  const state = () => options.evaluate(() => chrome.runtime.sendMessage('report'))
  const events = () => options.evaluate(() => Reflect.get(window, 'seen'))
  const denied = async () => {
    expect(
      await options.evaluate(
        async ({ grant, tabId }) => {
          const api = chrome.sidePanel
          const rejected = await Promise.all(
            [
              api.getPanelBehavior(),
              api.getOptions({}),
              api.setPanelBehavior({ openPanelOnActionClick: true }),
              api.setOptions({ path: 'local.html' }),
              api.open({ tabId }),
              Reflect.get(api, 'getLayout')(),
              Reflect.get(api, 'close')({ tabId }),
            ].map((p) =>
              p.then(
                () => false,
                () => true,
              ),
            ),
          )
          return [await chrome.permissions.contains(grant), ...rejected]
        },
        { grant: access, tabId: first.id! },
      ),
    ).toEqual([false, ...Array(7).fill(true)])
    expect(await state()).toMatchObject({ denied: true })
    expect(
      await d.page.evaluate((input) => window.arc.request('extensionPanel', { op: 'open', ...input }), {
        id,
        profileId,
        tabId: first.id!,
      }),
    ).toBe(false)
    await expect(panel).toHaveCount(0)
  }
  const approve = async (choice: 'Cancel' | 'Allow') => {
    await focusNativeWindow(d, d.page)
    const result = options.evaluate((grant) => chrome.permissions.request(grant), access)
    const dialog = d.page.getByRole('dialog', { name: 'Allow additional access for “Side notes”?' })
    await expect(dialog).toContainText('Show an extension page beside your tabs')
    if (choice === 'Cancel') await d.snap(info.outputPath('optional-panel.png'))
    await dialog.getByRole('button', { name: choice, exact: true }).click()
    expect(await result).toBe(choice === 'Allow')
  }
  await denied()
  await approve('Cancel')
  await denied()
  await approve('Allow')
  expect(await state()).toMatchObject({ denied: false, seen: [], options: {} })
  await options.evaluate(async () => {
    await chrome.sidePanel.setOptions({ path: 'panel.html' })
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
  })
  await run()
  await expect(panel).toContainText('Shared journal')
  await options.evaluate(
    (tabId) => chrome.sidePanel.setOptions({ tabId, path: 'local.html' }),
    first.id!,
  )
  await expect(panel).toHaveCount(0)
  await run()
  await expect(panel).toContainText('Page notes')
  await expect.poll(events).toHaveLength(2)
  await expect.poll(state).toMatchObject({ seen: [{ path: 'panel.html' }, { path: 'local.html' }] })
  expect(await read()).not.toBeNull()
  expect(await read('local.html')).not.toBeNull()
  await focusNativeWindow(d, options)
  await options.getByText('Notes settings').click()
  expect(await options.evaluate((grant) => chrome.permissions.remove(grant), access)).toBe(true)
  await expect.poll(() => read()).toBeNull()
  await expect.poll(() => read('local.html')).toBeNull()
  await denied()
  await approve('Allow')
  // Revocation cannot send a last event, restore drafts, reuse the previous
  // toolbar preference or leave a pending options-window click available.
  expect(await events()).toHaveLength(2)
  expect(
    await options.evaluate(async (tabId) => {
      const api = chrome.sidePanel
      const values = [
        await api.getPanelBehavior(),
        await api.getOptions({}),
        await api.getOptions({ tabId }),
      ]
      await api.setOptions({ path: 'panel.html' })
      return [
        ...values,
        await api.open({ tabId }).then(
          () => true,
          () => false,
        ),
      ]
    }, first.id!),
  ).toEqual([{ openPanelOnActionClick: false }, {}, {}, false])
  await focusNativeWindow(d, d.page)
  await run()
  await expect(panel).toContainText('Shared journal')
  await d.page.evaluate(
    (input) =>
      window.arc.request('extensions', { op: 'revokeOptional', permission: 'sidePanel', ...input }),
    { profileId, id },
  )
  await expect.poll(() => read()).toBeNull()
  await denied()
  expect(await events()).toHaveLength(3)
})

test('Site Control only opens a standalone panel while the extension has access', async ({
  desktop: d,
}) => {
  const { options, first, read, panel, id, profileId } = await panelFixture(d, {
    optional: true,
    standalone: true,
  })
  const request = options.evaluate(() => chrome.permissions.request({ permissions: ['sidePanel'] }))
  await d.page
    .getByRole('dialog', { name: 'Allow additional access for “Side notes”?' })
    .getByRole('button', { name: 'Allow', exact: true })
    .click()
  expect(await request).toBe(true)
  expect(await options.evaluate(() => chrome.sidePanel.getOptions({}))).toEqual({
    path: 'panel.html',
    enabled: true,
  })
  const entry = async () => {
    await focusNativeWindow(d, d.page)
    await d.page.locator('.sidebar .address').hover()
    await d.page.locator('.sidebar .address .site-trigger').click()
    return d.page.locator('.site-card').getByRole('button', { name: 'Side notes', exact: true })
  }
  await (await entry()).click()
  await expect(panel).toContainText('Shared journal')
  await expect.poll(() => read()).not.toBeNull()
  await options.evaluate(() => chrome.permissions.remove({ permissions: ['sidePanel'] }))
  await expect(panel).toHaveCount(0)
  await expect.poll(() => read()).toBeNull()
  expect(
    await d.page.evaluate((input) => window.arc.request('extensionPanel', { op: 'open', ...input }), {
      id,
      profileId,
      tabId: first.id!,
    }),
  ).toBe(false)
  await (await entry()).click()
  await expect.poll(() => options.evaluate(() => document.hasFocus())).toBe(true)
  await expect(panel).toHaveCount(0)
})

test('Inspect views attaches to the side panel and retires its target on close', async ({
  desktop: d,
}) => {
  const { options, profileId, id, panel, run, read } = await panelFixture(d)
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  const settings = await d.app.browserWindow(options)
  try {
    await settings.evaluate((w) => w.hide())
  } finally {
    await settings.dispose()
  }
  const page = d.page
  await d.open('arc://extensions')
  const web = page.locator('.web-extensions:visible')
  await web.getByRole('switch', { name: 'Developer mode' }).click()
  await expect(web.getByRole('button', { name: /Inspect options.html/ })).toBeVisible()
  await page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await run()
  await expect(panel).toBeVisible()
  await expect.poll(() => read()).toMatchObject({ origin: 'chrome-extension:' })
  const live = (await read())!
  const list = () =>
    page.evaluate((profileId) => window.arc.request('extensionViews', { profileId }), profileId)
  const view = (await list()).find((v) => v.kind === 'panel')!
  expect(view).toMatchObject({ id, kind: 'panel', path: 'panel.html' })
  const state = () =>
    d.app.evaluate(({ webContents }, id) => {
      const view = webContents.fromId(id)
      return !view || view.isDestroyed() ? 'closed' : view.isDevToolsOpened() ? 'attached' : 'ready'
    }, live.id)
  expect(await state()).toBe('ready')
  await page.evaluate(
    ({ profileId, view }) => window.arc.request('extensionViews', { profileId, inspect: view }),
    { profileId, view },
  )
  await expect.poll(state).toBe('attached')
  await focusNativeWindow(d, page)
  await panel.getByRole('button', { name: 'Close side panel' }).click()
  await expect.poll(state).toBe('closed')
  expect((await list()).map((v) => v.kind)).toEqual(['options'])
  await expect(
    page.evaluate(
      ({ profileId, view }) => window.arc.request('extensionViews', { profileId, inspect: view }),
      { profileId, view },
    ),
  ).rejects.toThrow(/no longer available/)
  await d.ready('Hotel de Russie')
})

test('the first shortcut in a focused extension side panel reaches its command once', async ({
  desktop: d,
}) => {
  const { options, panel, read, first } = await panelFixture(d, { shortcut: true })
  await options.evaluate(async () => {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    const seen: unknown[] = []
    Reflect.set(window, 'commandsSeen', seen)
    chrome.commands.onCommand.addListener((name, tab) => seen.push([name, tab?.id]))
  })
  await d.guest('document.querySelector("input").focus()')
  await d.guestKey('8', [process.platform === 'darwin' ? 'meta' : 'control', 'shift'])
  await expect(panel).toBeVisible()
  await expect.poll(() => read()).toMatchObject({ focus: true, text: '' })
  const panelId = (await read())!.id
  // The actual key window must focus the panel, including its autofocus
  // control. No Playwright click, .focus() or webview key redirect here.
  const ready = await d.app.evaluate(async ({ webContents }, id) => {
    const view = webContents.fromId(id)!
    await new Promise<void>((done) => setImmediate(done))
    const editing = await view.executeJavaScript(`(() => {
      window.strokes = []
      document.addEventListener('keydown', e => {
        if (e.metaKey || e.ctrlKey) {
          window.strokes.push(e.code)
          e.preventDefault()
        }
      })
      return document.hasFocus() && document.activeElement?.tagName === 'TEXTAREA'
    })()`)
    if (!editing) return false
    await view.insertText('An unfinished entry')
    return true
  }, panelId)
  expect(ready).toBe(true)
  const press = (keyCode: string) =>
    d.app.evaluate(
      async ({ webContents }, { panelId, keyCode }) => {
        await new Promise<void>((done) => setImmediate(done))
        const view = webContents.fromId(panelId)!
        const modifiers: Electron.KeyboardInputEvent['modifiers'] = [
          process.platform === 'darwin' ? 'meta' : 'control',
          'shift',
        ]
        view.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        view.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
      },
      { panelId, keyCode },
    )
  await press('9')
  const commands = () => options.evaluate(() => Reflect.get(window, 'commandsSeen'))
  await expect.poll(commands).toEqual([['mark', first.id]])
  await expect.poll(() => read()).toMatchObject({ focus: true, text: 'An unfinished entry' })
  const strokes = await d.app.evaluate(
    ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript('window.strokes'),
    panelId,
  )
  expect(strokes).toEqual([])
  await press('8')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => read()).toBe(null)
  expect(await commands()).toEqual([['mark', first.id]])
  await expect
    .poll(() => d.guest('document.hasFocus() && document.activeElement?.tagName === "INPUT"'))
    .toBe(true)
})

test('side panel position follows its Profile, keeps the live panel and tracks the sidebar and divider', async ({
  desktop: d,
}, info) => {
  test.slow()
  const { options, read, type, panel, run } = await panelFixture(d, { profiles: true })
  const p = d.page
  const side = () =>
    options.evaluate(async () => (await Reflect.get(chrome.sidePanel, 'getLayout')()).side)
  await options.evaluate(() => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }))
  const popup = await d.app.browserWindow(options)
  await popup.evaluate((win) => win.hide())
  await popup.dispose()
  await focusNativeWindow(d, p)
  await run()
  await expect(panel).toBeVisible()
  await expect.poll(() => read()).toMatchObject({ width: 360 })
  const initial = await read()
  await type('A panel draft')
  await d.open('arc://settings/appearance')
  await p.getByRole('button', { name: 'More Appearance settings' }).click()
  const position = p.getByRole('combobox', { name: 'Side panel position', exact: true })
  await expect(position).toHaveValue('right')
  await position.selectOption('left')
  await expect.poll(side).toBe('left')
  await expect.poll(() => read()).toMatchObject({ id: initial!.id, text: 'A panel draft' })
  const win = await d.app.browserWindow(p)
  try {
    const native = () =>
      win.evaluate((w: Electron.BrowserWindow) => {
        const views = w.contentView.children
        const slot = views.find(
          (v) =>
            v.getVisible() &&
            v.children.some(
              (child) =>
                'webContents' in child &&
                (child as Electron.WebContentsView).webContents.getURL().endsWith('/panel.html'),
            ),
        )
        return slot?.getBounds()
      })
    async function checkLeft() {
      const rail = p.locator('.sidebar')
      const start = (await p.locator('.app').evaluate((app) => app.classList.contains('sidebar-hidden')))
        ? 10
        : await rail.evaluate((node) => (node as HTMLElement).offsetWidth)
      await expect.poll(async () => (await panel.boundingBox())?.x).toBe(start)
      const width = (await panel.boundingBox())!.width
      await expect.poll(native).toMatchObject({ x: start, width })
      await expect
        .poll(async () => (await p.locator('.panes').boundingBox())?.x)
        .toBe(start + width + 10)
      await expect.poll(() => read()).toMatchObject({ width, text: 'A panel draft', id: initial!.id })
    }
    await checkLeft()
    await captureNative(win, info.outputPath('extension-left.png'), true)
    const railGrip = p.getByRole('separator', { name: 'Resize Sidebar' })
    await railGrip.press('Shift+ArrowRight')
    await checkLeft()
    await railGrip.press('Shift+ArrowLeft')
    await checkLeft()
    const grip = panel.getByRole('separator')
    await grip.press('ArrowRight')
    await expect.poll(() => read()).toMatchObject({ width: 370 })
    const rect = (await grip.boundingBox())!
    await p.mouse.move(rect.x + 5, rect.y + 80)
    await p.mouse.down()
    await p.mouse.move(rect.x - 25, rect.y + 80, { steps: 5 })
    await p.mouse.up()
    await expect.poll(() => read()).toMatchObject({ width: 340 })
    await checkLeft()
    await p.keyboard.press(mod + '+s')
    await expect(p.locator('.app.sidebar-hidden')).toHaveCount(1)
    await checkLeft()
    await p.evaluate(() => window.arc.request('command', { id: 'reveal' }))
    await expect(p.locator('.app.edge')).toHaveCount(1)
    await p.locator('.sidebar').hover({ position: { x: 90, y: 24 } })
    // The part outside the floating sidebar must still show the white
    // extension document, not the underlying purple Space background.
    if (process.env.ARC_NATIVE_PAGES !== '0') {
      await expect(panel).toHaveAttribute('data-surface', '')
      await expect.poll(async () => Math.min(...(await windowPixel(d, 312, 320)))).toBeGreaterThan(245)
    }
    await captureNative(win, info.outputPath('extension-floating.png'), true)
    await p.mouse.move(735, 160)
    await expect(p.locator('.app.edge')).toHaveCount(0)
    await checkLeft()
    await p.keyboard.press(mod + '+s')
    await expect(p.locator('.app.sidebar-hidden')).toHaveCount(0)
    await checkLeft()
    const [personal, studio] = (await d.snapshot()).profiles
    expect(personal.sidePanelRight).toBe(false)
    expect(studio.sidePanelRight).toBeUndefined()
    await position.selectOption('right')
    await expect.poll(side).toBe('right')
    const right = await p.evaluate(() => innerWidth - 340 - 10)
    await expect.poll(native).toMatchObject({ x: right, width: 340 })
    await expect.poll(() => read()).toMatchObject({ id: initial!.id, text: 'A panel draft' })
  } finally {
    await win.dispose()
  }
})
