import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

test('a background extension page addresses its own window independently of the last focused one', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const tab = await options.evaluate(() => chrome.tabs.create({ url: 'start.html', active: true }))
  await d.ready('Notebook welcome')
  expect(await options.evaluate(async () => !!(await chrome.tabs.getCurrent()))).toBe(false)
  const opening = d.app.waitForEvent('window')
  const other = await options.evaluate((url) => chrome.windows.create({ url }), d.url + 'next')
  const page = await opening
  await focusNativeWindow(d, page)
  await expect.poll(() => d.guest('chrome.windows.getLastFocused().then(w=>w.id)')).toBe(other.id)
  expect(
    await d.guest(`(async () => {
    const current = chrome.windows.WINDOW_ID_CURRENT
    const one = await chrome.windows.getCurrent()
    const own = await chrome.windows.get(current, {populate:true})
    const all = await chrome.windows.getAll()
    const list = async query => (await chrome.tabs.query(query)).map(t=>t.id)
    return {
      self: (await chrome.tabs.getCurrent()).id,
      current: one.id,
      owner: own.id,
      populated: own.tabs.map(t=>t.id),
      unpopulated: !('tabs' in one) && all.every(w=>!('tabs' in w)),
      excluded: await chrome.windows.getAll({windowTypes:['devtools']}),
      active: await list({active:true,currentWindow:true}),
      byId: await list({windowId:current,active:true}),
      last: await list({active:true,lastFocusedWindow:true}),
      mixed: await list({active:true,currentWindow:true,lastFocusedWindow:true}),
    }
  })()`),
  ).toEqual({
    self: tab.id,
    current: tab.windowId,
    owner: tab.windowId,
    populated: [tab.id, expect.any(Number)],
    unpopulated: true,
    excluded: [],
    active: [tab.id],
    byId: [tab.id],
    last: [other.tabs![0].id],
    mixed: [],
  })
  const created = await d.guest<chrome.tabs.Tab>(
    'chrome.tabs.create({url:"start.html#other",active:false})',
  )
  expect(created.windowId).toBe(tab.windowId)
  const own = await d.guest<chrome.tabs.Tab[]>('chrome.tabs.getAllInWindow()')
  expect(own.map((t) => t.id)).toContain(created.id)
  expect(own.every((t) => t.windowId === tab.windowId)).toBe(true)
  await d.guest('chrome.tabs.update({muted:true})')
  await expect
    .poll(() =>
      options.evaluate(async () => (await chrome.tabs.query({ muted: true })).map((t) => t.id)),
    )
    .toEqual([tab.id])
  await options.evaluate((id) => chrome.windows.remove(id!), other.id)
  await expect.poll(() => page.isClosed()).toBe(true)
  await d.ready('Notebook welcome')
})

async function backgroundController(d: Desktop) {
  const options = await notebook(d, false, undefined, 'groups')
  const [tab] = await options.evaluate(() => chrome.tabs.query({ active: true }))
  await options.evaluate(({ id, url }) => chrome.tabs.update(id, { url }), {
    id: tab.id!,
    url: d.url + 'fr',
  })
  await d.ready('Jardin de Paris')
  const controller = await options.evaluate(() =>
    chrome.tabs.create({ url: 'start.html', active: false }),
  )
  await expect
    .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).title, controller.id!))
    .toBe('Notebook welcome')
  const opening = d.app.waitForEvent('window')
  const other = await options.evaluate((url) => chrome.windows.create({ url }), d.url + 'next')
  const front = await opening
  const execute = (id: number, code: string) =>
    d.app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code), {
      id,
      code,
    })
  const run = (code: string) => execute(controller.id!, code)
  const otherTab = other.tabs![0].id!
  await expect.poll(() => execute(otherTab, 'document.title')).toBe('Italian Gardens')
  // Finish presenting the new document before establishing window focus.
  await focusNativeWindow(d, front)
  await expect.poll(() => run('chrome.windows.getLastFocused().then(w=>w.id)')).toBe(other.id)
  const close = async () => {
    await options.evaluate((id) => chrome.windows.remove(id), other.id!)
    await expect.poll(() => front.isClosed()).toBe(true)
  }
  return { tab, controller, other, options, execute, otherTab, run, close }
}

test('a background controller reads the language and adjusts zoom in its own window', async ({
  desktop: d,
}) => {
  const { tab, otherTab, run, options, close } = await backgroundController(d)
  const pair = { back: tab.id!, front: otherTab }
  await options.evaluate(async ({ back, front }) => {
    await chrome.tabs.setZoomSettings(back, { scope: 'per-tab' })
    await chrome.tabs.setZoom(back, 1.25)
    await chrome.tabs.setZoom(front, 1.5)
  }, pair)
  expect(
    await run(`Promise.all([
    chrome.tabs.getZoom(),
    chrome.tabs.getZoomSettings().then(s=>s.scope),
    new Promise(resolve=>chrome.tabs.detectLanguage(resolve)),
    chrome.tabs.getZoom(${otherTab})
  ])`),
  ).toEqual([1.25, 'per-tab', 'fr', 1.5])
  await run('chrome.tabs.setZoom(1.75)')
  expect(
    await options.evaluate(
      async ({ back, front }) => [await chrome.tabs.getZoom(back), await chrome.tabs.getZoom(front)],
      pair,
    ),
  ).toEqual([1.75, 1.5])
  await run('new Promise(resolve=>chrome.tabs.setZoomSettings({scope:"per-origin"},resolve))')
  expect(
    await options.evaluate(
      async ({ back, front }) => [
        (await chrome.tabs.getZoomSettings(back)).scope,
        (await chrome.tabs.getZoomSettings(front)).scope,
      ],
      pair,
    ),
  ).toEqual(['per-origin', 'per-origin'])
  await close()
})

test('a background controller goes back, forward and reloads without touching the front window', async ({
  desktop: d,
}) => {
  const { tab, otherTab, run, execute, close } = await backgroundController(d)
  // Chromium skips same-document entries created without a user gesture.
  for (const id of [tab.id!, otherTab])
    await d.app.evaluate(
      ({ webContents }, id) =>
        webContents
          .fromId(id)!
          .executeJavaScript('window.edited=true;history.pushState({}, "", "#draft")', true),
      id,
    )
  const pages = () =>
    Promise.all([tab.id!, otherTab].map((id) => execute(id, '[location.hash, !!window.edited]')))
  await run('chrome.tabs.goBack()')
  await expect.poll(pages).toEqual([
    ['', true],
    ['#draft', true],
  ])
  await run('new Promise(resolve=>chrome.tabs.goForward(resolve))')
  await expect.poll(pages).toEqual([
    ['#draft', true],
    ['#draft', true],
  ])
  await run('chrome.tabs.reload({bypassCache:true})')
  await expect.poll(pages).toEqual([
    ['#draft', false],
    ['#draft', true],
  ])
  await run('chrome.tabs.goBack(' + otherTab + ')')
  await expect.poll(pages).toEqual([
    ['#draft', false],
    ['', true],
  ])
  await close()
})

test('a background controller highlights and moves tabs in its own current window', async ({
  desktop: d,
}) => {
  const { tab, controller, run, otherTab, close } = await backgroundController(d)
  const selection = await run(`chrome.tabs.highlight({tabs:[0,1]}).then(w=>w.id)`)
  expect(selection).toEqual(tab.windowId)
  const moved = await run(
    `chrome.tabs.move(${controller.id},{index:1,windowId:chrome.windows.WINDOW_ID_CURRENT})`,
  )
  expect(moved).toMatchObject({ id: controller.id, windowId: tab.windowId, index: 1 })
  expect(await run('chrome.tabs.query({lastFocusedWindow:true}).then(tabs=>tabs.map(t=>t.id))')).toEqual(
    [otherTab],
  )
  await close()
})

test('a background controller uses its own window when grouping and querying Today tabs', async ({
  desktop: d,
}) => {
  const { tab, controller, run, close } = await backgroundController(d)
  const group = await run(
    `chrome.tabs.group({tabIds:[${controller.id},${tab.id}],createProperties:{windowId:chrome.windows.WINDOW_ID_CURRENT}})`,
  )
  expect(
    await run(
      'chrome.tabGroups.query({windowId:chrome.windows.WINDOW_ID_CURRENT}).then(r=>r.map(g=>g.id))',
    ),
  ).toEqual([group])
  expect(
    await run(`chrome.tabGroups.move(${group},{windowId:chrome.windows.WINDOW_ID_CURRENT,index:0})`),
  ).toMatchObject({ id: group, windowId: tab.windowId })
  await close()
})

test('an extension moves and resizes its popup and sees committed bounds without changing tabs', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const owner = await options.evaluate(async () => (await chrome.windows.getCurrent()).id)
  await options.evaluate(() => {
    document.title = 'Window events'
    chrome.windows.onCreated.addListener((win) => (document.title += ' ' + win.type + '-' + win.id))
    chrome.windows.onBoundsChanged.addListener((win) => {
      const log = document.createElement('p')
      log.className = 'position'
      log.textContent = JSON.stringify(win)
      document.body.append(log)
    })
  })
  const opening = d.app.waitForEvent('window')
  const browser = await options.evaluate(
    (url) =>
      chrome.windows.create({
        type: 'popup',
        url,
        width: 781,
        height: 498,
        left: 65,
        top: 61,
      }),
    d.url + 'next',
  )
  const page = await opening
  const id = browser.id!
  expect(browser.type).toBe('popup')
  expect(browser.tabs).toHaveLength(1)
  await expect(options).toHaveTitle('Window events popup-' + id)
  await focusNativeWindow(d, page)
  const native = await d.app.browserWindow(page)
  const bounds = () => native.evaluate((w) => w.getBounds())
  await expect.poll(bounds).toEqual({ x: 65, y: 61, width: 781, height: 498 })
  const active = await options.evaluate(async () =>
    (await chrome.tabs.query({ windowType: 'popup' })).map((t) => t.id),
  )
  expect(active).toEqual([browser.tabs![0].id])
  const windows = () =>
    options.evaluate(async () => ({
      popups: (await chrome.windows.getAll({ windowTypes: ['popup'] })).map((w) => w.id),
      regular: (await chrome.windows.getLastFocused({ windowTypes: ['normal'] })).id,
      popup: (await chrome.windows.getLastFocused({ windowTypes: ['popup'] })).id,
      tabs: (await chrome.tabs.query({ windowType: 'normal' })).map((t) => t.windowId),
    }))
  const expected = { popups: [id], regular: owner, popup: id, tabs: [owner] }
  expect(await windows()).toEqual(expected)
  const update = await options.evaluate(
    (id) => chrome.windows.update(id, { width: 811, height: 556, top: 102, left: 112 }),
    id,
  )
  expect(update).toMatchObject({ id, type: 'popup', width: 811, height: 556, top: 102, left: 112 })
  expect(update).not.toHaveProperty('tabs')
  await expect.poll(bounds).toEqual({ x: 112, y: 102, width: 811, height: 556 })
  const latest = () =>
    options
      .locator('p.position')
      .evaluateAll((nodes) => nodes.map((node) => JSON.parse(node.textContent!)).at(-1))
  await expect
    .poll(latest)
    .toMatchObject({ id, type: 'popup', width: 811, height: 556, top: 102, left: 112 })
  expect(await latest()).not.toHaveProperty('tabs')
  // User moves are part of the same event stream. No resize accompanies
  // this move and no windows.get request primes the cache.
  await native.evaluate((w) => w.setPosition(154, 125, false))
  await expect.poll(latest).toMatchObject({ id, width: 811, height: 556, top: 125, left: 154 })
  await focusNativeWindow(d, d.page)
  expect(await windows()).toEqual(expected)
  await options.evaluate((id) => chrome.windows.update(id, { drawAttention: true }), id)
  await expect.poll(() => native.evaluate((w) => w.isFocused())).toBe(false)
  await options.evaluate((id) => chrome.windows.update(id, { drawAttention: false }), id)
  await options.evaluate((id) => chrome.windows.update(id, { focused: true, top: 69 }), id)
  await expect.poll(() => native.evaluate((w) => w.isFocused())).toBe(true)
  await expect.poll(bounds).toEqual({ x: 154, y: 69, width: 811, height: 556 })
  expect(
    await options.evaluate(
      async (id) => (await chrome.windows.get(id, { populate: true })).tabs?.map((t) => t.id),
      id,
    ),
  ).toEqual(active)
  await native.dispose()
  await options.evaluate((id) => chrome.windows.remove(id), id)
  await expect.poll(() => page.isClosed()).toBe(true)
  await expect
    .poll(() => options.evaluate(() => chrome.windows.getAll({ windowTypes: ['popup'] })))
    .toEqual([])
})

test('extension focus events distinguish a blurred browser from the last focused one', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  await focusNativeWindow(d, d.page)
  const id = await options.evaluate(async () => {
    document.title = 'Focus'
    chrome.windows.onFocusChanged.addListener((id) => (document.title += ' ' + id))
    return (await chrome.windows.getCurrent()).id!
  })
  await focusNativeWindow(d, options)
  await expect(options).toHaveTitle('Focus -1')
  expect(await options.evaluate(() => chrome.windows.getLastFocused())).toMatchObject({
    id,
    focused: false,
  })
  await options.evaluate(() =>
    chrome.windows.update(chrome.windows.WINDOW_ID_CURRENT, { focused: true }),
  )
  await expect(options).toHaveTitle('Focus -1 ' + id)
  expect(await options.evaluate(() => chrome.windows.getLastFocused())).toMatchObject({
    id,
    focused: true,
  })
  const main = await d.app.browserWindow(d.page)
  const before = await main.evaluate((w) => w.getBounds())
  await expect(
    options.evaluate((id) => chrome.windows.update(id, { left: 67, state: 'maximized' }), id),
  ).rejects.toThrow()
  await expect(
    options.evaluate(() => chrome.windows.update(987654321, { width: 830 })),
  ).rejects.toThrow()
  expect(
    await options.evaluate(async (id) => {
      const callback = await new Promise((resolve) => chrome.windows.get(id, (w) => resolve(w.id)))
      const missing = await new Promise((resolve) =>
        chrome.windows.get(987654321, (w) => resolve([!!w, !!chrome.runtime.lastError])),
      )
      return [callback, missing, !!chrome.runtime.lastError]
    }, id),
  ).toEqual([id, [false, true], false])
  expect(await main.evaluate((w) => w.getBounds())).toEqual(before)
  await main.dispose()
})

test('extension window controls stay with the selected Profile', async ({ desktop: d }) => {
  const options = await notebook(d, true)
  const id = await options.evaluate(async () => (await chrome.windows.getCurrent()).id!)
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const main = await d.app.browserWindow(d.page)
  const before = await main.evaluate((w) => w.getBounds())
  await expect(
    options.evaluate(
      (id) => chrome.windows.update(id, { left: 109, top: 78, width: 837, height: 579 }),
      id,
    ),
  ).rejects.toThrow(/Profile/)
  expect(await main.evaluate((w) => w.getBounds())).toEqual(before)
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  await d.ready('Hotel de Russie')
  await options.evaluate(
    (id) => chrome.windows.update(id, { left: 109, top: 78, width: 837, height: 579 }),
    id,
  )
  await expect
    .poll(() => main.evaluate((w) => w.getBounds()))
    .toEqual({ x: 109, y: 78, width: 837, height: 579 })
  await main.dispose()
})
