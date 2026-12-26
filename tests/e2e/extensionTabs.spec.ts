import { addStudioProfile } from './studio'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'

async function notebook(d: Desktop, secondProfile = false, worker?: string, search = false) {
  await d.skip()
  if (secondProfile) await addStudioProfile(d)
  const directory = join(d.profile, 'Notebook')
  await mkdir(directory)
  if (worker) await writeFile(join(directory, 'worker.js'), worker)
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Notebook',
      version: '1.0',
      permissions: search ? ['tabs', 'search'] : ['tabs'],
      options_page: 'options.html',
      background: worker ? { service_worker: 'worker.js' } : undefined,
    }),
  )
  await writeFile(
    join(directory, 'options.html'),
    '<!doctype html><title>Notebook</title><p>Notebook settings</p>',
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, directory)
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await d.page.evaluate(async (profileId) => {
    const list = await window.arc.request('extensions', { op: 'add', profileId })
    return list.find((item) => item.name === 'Notebook')!.id
  }, profileId)
  await d.open()
  await d.ready('Hotel de Russie')
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
    { profileId, id },
  )
  const options = await opening
  await expect(options.getByText('Notebook settings')).toBeVisible()
  return options
}

test('a background extension tab keeps its opener active and reports the real selection and sidebar positions', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  expect(await options.evaluate(() => typeof chrome.search)).toBe('undefined')
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(first).toMatchObject({ url: d.url, active: true })
  const second = await options.evaluate(
    async (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'content-sample',
  )
  expect(second.active).toBe(false)
  const focused = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(focused).toMatchObject({ id: first.id, index: 1 })
  const tabs = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map(({ id, active, highlighted, index, pinned }) => ({
        id,
        active,
        highlighted,
        index,
        pinned,
      })),
    )
  await expect.poll(tabs).toEqual([
    { id: second.id, active: false, highlighted: false, index: 0, pinned: false },
    { id: first.id, active: true, highlighted: true, index: 1, pinned: false },
  ])
  await options.evaluate(async (id) => chrome.tabs.update(id!, { active: true }), second.id)
  await d.ready('Document rules')
  await expect.poll(tabs).toEqual([
    { id: second.id, active: true, highlighted: true, index: 0, pinned: false },
    { id: first.id, active: false, highlighted: false, index: 1, pinned: false },
  ])
  await options.evaluate(async (id) => chrome.tabs.remove(id!), second.id)
  await d.ready('Hotel de Russie')
  await expect
    .poll(tabs)
    .toEqual([{ id: first.id, active: true, highlighted: true, index: 0, pinned: false }])
})

test('extension pinning, explicit positions and an initially blank tab share the browser sidebar order', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const before = await d.snapshot()
  const pin = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false, pinned: true }),
    d.url + 'content-sample',
  )
  expect(pin).toMatchObject({ index: 0, pinned: true, active: false })
  const last = await options.evaluate(() => chrome.tabs.create({ active: false, index: 50 }))
  expect(last).toMatchObject({ index: 2, pinned: false, active: false })
  const middle = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false, index: 2 }),
    d.url + 'notebook',
  )
  expect(middle.index).toBe(2)
  const order = () =>
    options.evaluate(async () => (await chrome.tabs.query({})).map(({ id, index }) => [id, index]))
  await expect.poll(order).toEqual([
    [pin.id, 0],
    [first.id, 1],
    [middle.id, 2],
    [last.id, 3],
  ])
  expect(
    await options.evaluate(async () => (await chrome.tabs.query({ pinned: true })).map((tab) => tab.id)),
  ).toEqual([pin.id])
  const after = await d.snapshot()
  expect(after.spaces[0].pinned).toHaveLength(before.spaces[0].pinned.length + 1)
  expect(after.items[after.spaces[0].pinned.at(-1)!]).toMatchObject({
    kind: 'tab',
    pages: [{ url: d.url + 'content-sample' }],
  })
  await options.evaluate(({ id, url }) => chrome.tabs.update(id!, { url, active: true }), {
    id: last.id,
    url: d.url + 'content-sample',
  })
  await d.ready('Document rules')
  await expect
    .poll(() =>
      options.evaluate(async () => (await chrome.tabs.query({ active: true })).map((tab) => tab.id)),
    )
    .toEqual([last.id])
  await options.evaluate(() => {
    document.title = 'Watching'
    chrome.tabs.onUpdated.addListener((id, changes) => {
      if (changes.pinned !== undefined) document.title = 'Pin ' + id + ' ' + changes.pinned
    })
  })
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'pin')
  await expect(options).toHaveTitle('Pin ' + last.id + ' true')
  await expect
    .poll(() =>
      options.evaluate(async () => (await chrome.tabs.query({ pinned: true })).map((tab) => tab.id)),
    )
    .toEqual([pin.id, last.id])
})

test('an extension opens a separate window with its own selection and closes only that Profile window', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const opening = d.app.waitForEvent('window')
  const browser = await options.evaluate(
    (url) =>
      chrome.windows.create({
        url: [url + 'next?item=one', url + 'content-sample'],
        width: 830,
        height: 530,
      }),
    d.url,
  )
  expect(browser.id).toBeGreaterThan(0)
  expect(browser.id).not.toBe(first.windowId)
  const main = d.page
  d.page = await opening
  await d.ready('A postcard from Rome')
  await focusNativeWindow(d, d.page)
  const here = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({ currentWindow: true })).map((tab) => tab.windowId),
    )
  await expect.poll(here).toEqual([browser.id, browser.id])
  expect(
    await options.evaluate(async () =>
      (await chrome.tabs.query({ lastFocusedWindow: false })).map((tab) => tab.id),
    ),
  ).toEqual([first.id])
  const active = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({ active: true }))
        .map(({ windowId, index }) => [windowId, index])
        .sort((a, b) => a[0] - b[0]),
    )
  await expect.poll(active).toEqual([
    [first.windowId, 0],
    [browser.id, 0],
  ])
  const tabs = await options.evaluate(async (windowId) => chrome.tabs.query({ windowId }), browser.id)
  expect(tabs.map((tab) => [tab.url, tab.active])).toEqual([
    [d.url + 'next?item=one', true],
    [d.url + 'content-sample', false],
  ])
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), tabs[1].id)
  await d.ready('Document rules')
  await expect.poll(active).toEqual([
    [first.windowId, 0],
    [browser.id, 1],
  ])
  expect(
    await options.evaluate(async () => (await chrome.tabs.query({ index: 1 })).map((tab) => tab.id)),
  ).toEqual([tabs[1].id])
  const populated = await options.evaluate(
    async (id) =>
      (await chrome.windows.get(id!, { populate: true })).tabs?.map(({ active, url }) => [active, url]),
    browser.id,
  )
  expect(populated).toEqual([
    [false, d.url + 'next?item=one'],
    [true, d.url + 'content-sample'],
  ])
  await options.evaluate((id) => chrome.windows.remove(id), first.windowId)
  expect(main.isClosed()).toBe(false)
  expect(await active()).toEqual([
    [first.windowId, 0],
    [browser.id, 1],
  ])
  const closed = d.page.waitForEvent('close')
  await options.evaluate((id) => chrome.windows.remove(id!), browser.id)
  await closed
  d.page = main
  await d.ready('Hotel de Russie')
  await expect.poll(active).toEqual([[first.windowId, 0]])
  await expect.poll(here).toEqual([first.windowId])
})

test('tabs.update writes through to pins and sound without losing a concurrent request', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const before = await d.snapshot()
  const changed = await options.evaluate(async (id) => {
    await Promise.all([
      chrome.tabs.update(id!, { pinned: true }),
      chrome.tabs.update(id!, { muted: true }),
    ])
    return chrome.tabs.get(id!)
  }, first.id)
  expect(changed).toMatchObject({ pinned: true, mutedInfo: { muted: true } })
  const after = await d.snapshot()
  expect(after.spaces[0].pinned.length).toBe(before.spaces[0].pinned.length + 1)
  expect(after.items[after.spaces[0].pinned.at(-1)!]).toMatchObject({
    kind: 'tab',
    pages: [{ url: d.url, muted: true }],
  })
  const restored = await options.evaluate(
    (id) => chrome.tabs.update(id!, { pinned: false, muted: false }),
    first.id,
  )
  expect(restored).toMatchObject({ pinned: false, mutedInfo: { muted: false } })
  expect((await d.snapshot()).spaces[0].pinned).toEqual(before.spaces[0].pinned)
})

test('removing one extension tab preserves a draft in its sibling split pane', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  await focusNativeWindow(d, d.page)
  await d.guest('document.querySelector("input").value="keep this draft"')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const active = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(active.url).toBe(d.url + 'next')
  await options.evaluate((id) => chrome.tabs.remove(id!), active.id)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('keep this draft')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(1)
})

test('cancelling an extension close preserves the document, its ID and future removal notification', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => {
    document.title = 'Still open'
    chrome.tabs.onRemoved.addListener((id) => (document.title += ' ' + id))
    return (await chrome.tabs.query({ active: true }))[0]
  })
  await focusNativeWindow(d, d.page)
  await d.app.evaluate(({ dialog }) => {
    let keep = true
    dialog.showMessageBoxSync = () => {
      if (!keep) return 1
      keep = false
      return 0
    }
  })
  await d.guestClick('input')
  await d.guest(`document.querySelector("input").value="unsent"
    window.reviews=0
    window.onbeforeunload=()=>{window.reviews++;return "draft"}
    true`)
  const close = () => options.evaluate((id) => chrome.tabs.remove(id!), first.id)
  await close()
  await expect.poll(() => d.guest('window.reviews')).toBe(1)
  expect(await d.guest('document.querySelector("input").value')).toBe('unsent')
  expect(await options.evaluate((id) => chrome.tabs.get(id!), first.id)).toMatchObject({
    id: first.id,
    active: true,
    url: d.url,
  })
  await expect(options).toHaveTitle('Still open')
  await close()
  await expect(options).toHaveTitle('Still open ' + first.id)
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  await expect(options).toHaveTitle('Still open ' + first.id)
  expect(
    await options.evaluate(async () =>
      (await chrome.tabs.query({ active: true, currentWindow: true })).map((t) => t.url),
    ),
  ).toEqual([d.url + 'content-sample'])
})

test('while another Profile is selected, a background extension tab stays in its own Space', async ({
  desktop: d,
}) => {
  const options = await notebook(d, true)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const ids = () => options.evaluate(async () => (await chrome.tabs.query({})).map((tab) => tab.id))
  await expect.poll(ids).toEqual([first.id])
  expect(await options.evaluate(() => chrome.tabs.query({ active: true }))).toEqual([])
  const added = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'content-sample',
  )
  expect(added).toMatchObject({ active: false, windowId: first.windowId, index: 0 })
  expect(await ids()).toEqual([added.id, first.id])
  const data = await d.snapshot()
  expect(data.spaces[0].today).toHaveLength(2)
  expect(data.spaces[1].today).toHaveLength(1)
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.ready('Italian Gardens')
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), added.id)
  await d.ready('Document rules')
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  expect(await ids()).toEqual([added.id, first.id])
})

test('tabs.duplicate creates an independent document next to the original and keeps its pin', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(await d.guest('typeof globalThis.chrome?.tabs?.duplicate')).toBe('undefined')
  await d.guest('document.querySelector("input").value="keep this draft"')
  await options.evaluate((id) => chrome.tabs.update(id!, { pinned: true }), first.id)
  const copy = await options.evaluate((id) => chrome.tabs.duplicate(id!), first.id)
  expect(copy?.id).toBeGreaterThan(0)
  expect(copy?.id).not.toBe(first.id)
  expect(copy).toMatchObject({ windowId: first.windowId, index: 1, pinned: true, active: true })
  await d.ready('Hotel de Russie')
  await expect
    .poll(() =>
      options.evaluate(async () =>
        (await chrome.tabs.query({})).map(({ id, active, index, pinned }) => ({
          id,
          active,
          index,
          pinned,
        })),
      ),
    )
    .toEqual([
      { id: first.id, active: false, index: 0, pinned: true },
      { id: copy!.id, active: true, index: 1, pinned: true },
    ])
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  await options.evaluate((id) => chrome.tabs.remove(id!), copy?.id)
  await expect.poll(() => d.guest('document.querySelector("input").value')).toBe('keep this draft')
})

test('Manifest V3 workers can duplicate a tab through the callback API', async ({ desktop: d }) => {
  const options = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((id, _, reply) => {
    if(typeof chrome.tabs.duplicate !== 'function'){reply('unavailable');return}
    chrome.tabs.duplicate(id, copy => reply(copy?.id || 'missing'))
    return true
  })`,
  )
  const result = await options.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true })
    return { original: tab.id, copy: await chrome.runtime.sendMessage(tab.id) }
  })
  expect(result.copy).toBeGreaterThan(0)
  expect(result.copy).not.toBe(result.original)
})

test('tabs.duplicate keeps separate Back lists and does not change the source page on Back', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  await d.guest('document.getElementById("link").click()')
  await d.ready('Italian Gardens')
  const copy = await options.evaluate((id) => chrome.tabs.duplicate(id!), first.id)
  expect(copy?.id).toBeGreaterThan(0)
  await d.ready('Italian Gardens')
  await options.evaluate((id) => chrome.tabs.goBack(id!), copy?.id)
  await d.ready('Hotel de Russie')
  const original = await options.evaluate((id) => chrome.tabs.get(id!), first.id)
  expect(original.url).toBe(d.url + 'next')
})

test('tabs.move keeps a form alive, returns final positions and sends one onMoved per moved document', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const [a, b, c] = await options.evaluate(async (url) => {
    const [first] = await chrome.tabs.query({ active: true })
    const second = await chrome.tabs.create({ url: url + 'next', active: false, index: 1 })
    const third = await chrome.tabs.create({ url: url + 'content-sample', active: false, index: 2 })
    return [first.id!, second.id!, third.id!]
  }, d.url)
  await d.guest('document.querySelector("input").value="still editing"')
  const result = await options.evaluate(async (a) => {
    const moves: unknown[] = []
    const report = (id: number, info: chrome.tabs.TabMoveInfo) =>
      moves.push([id, info.fromIndex, info.toIndex])
    chrome.tabs.onMoved.addListener(report)
    chrome.tabs.onMoved.addListener(report)
    const changed = await chrome.tabs.move(a, { index: -1 })
    Object.assign(globalThis, { moves, report })
    return { id: changed.id, index: changed.index, active: changed.active }
  }, a)
  expect(result).toEqual({ id: a, index: 2, active: true })
  const reports = () => options.evaluate(() => Reflect.get(globalThis, 'moves'))
  await expect.poll(reports).toEqual([[a, 0, 2]])
  const order = () => options.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id))
  expect(await order()).toEqual([b, c, a])
  const group = await options.evaluate(
    async (ids) => (await chrome.tabs.move(ids, { index: 0 })).map(({ id, index }) => [id, index]),
    [a, c],
  )
  expect(group).toEqual([
    [a, 0],
    [c, 1],
  ])
  await expect.poll(reports).toEqual([
    [a, 0, 2],
    [a, 2, 0],
  ])
  expect(await order()).toEqual([a, c, b])
  const off = await options.evaluate(async (b) => {
    chrome.tabs.onMoved.removeListener(Reflect.get(globalThis, 'report'))
    const last = await new Promise<chrome.tabs.Tab>((resolve) =>
      chrome.tabs.move(b, { index: 0 }, resolve),
    )
    return { enabled: chrome.tabs.onMoved.hasListeners(), id: last.id, index: last.index }
  }, b)
  expect(off).toEqual({ enabled: false, id: b, index: 0 })
  expect(await order()).toEqual([b, a, c])
  expect(await reports()).toEqual([
    [a, 0, 2],
    [a, 2, 0],
  ])
  expect(await d.guest('document.querySelector("input").value')).toBe('still editing')
  await options.evaluate(() => chrome.tabs.onMoved.addListener(Reflect.get(globalThis, 'report')))
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'pin')
  await expect.poll(reports).toEqual([
    [a, 0, 2],
    [a, 2, 0],
    [a, 1, 0],
  ])
  expect(await order()).toEqual([a, b, c])
})

test('an extension moves a live Today tab into a new window and back with its document and tab ID', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moves require a native page view')
  const options = await notebook(d)
  const main = d.page
  const first = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    const reports: unknown[] = []
    chrome.tabs.onDetached.addListener((id, info) =>
      reports.push(['from', id, info.oldWindowId, info.oldPosition]),
    )
    chrome.tabs.onAttached.addListener((id, info) =>
      reports.push(['to', id, info.newWindowId, info.newPosition]),
    )
    Object.assign(globalThis, { reports })
    return active
  })
  const reports = () => options.evaluate(() => Reflect.get(globalThis, 'reports'))
  await d.guest('document.getElementById("link").click()')
  await d.ready('Italian Gardens')
  await d.guest('document.querySelector("input").value="same draft"')
  const opening = d.app.waitForEvent('window')
  const other = await options.evaluate((tabId) => chrome.windows.create({ tabId }), first.id)
  expect(other?.id).toBeGreaterThan(0)
  expect(other.id).not.toBe(first.windowId)
  d.page = await opening
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('same draft')
  await expect.poll(reports).toEqual([
    ['from', first.id, first.windowId, 0],
    ['to', first.id, other.id, 0],
  ])
  const live = await options.evaluate((id) => chrome.tabs.get(id!), first.id)
  expect(live).toMatchObject({ id: first.id, windowId: other.id, index: 0 })
  const moved = await options.evaluate(
    ({ id, windowId }) => chrome.tabs.move(id!, { windowId, index: 0 }),
    first,
  )
  expect(moved).toMatchObject({ id: first.id, windowId: first.windowId, index: 0 })
  d.page = main
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('same draft')
  await expect.poll(reports).toEqual([
    ['from', first.id, first.windowId, 0],
    ['to', first.id, other.id, 0],
    ['from', first.id, other.id, 0],
    ['to', first.id, first.windowId, 0],
  ])
  await options.evaluate((id) => chrome.tabs.goBack(id!), first.id)
  await d.ready('Hotel de Russie')
})

test('tabs.move can hand a live document to a regular window sharing the same workspace', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moves require a native page view')
  const options = await notebook(d)
  const main = d.page
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  await d.guest('document.querySelector("input").value="move to second"')
  const opening = d.app.waitForEvent('window')
  await main.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'browser', url }),
    d.url + 'content-sample',
  )
  d.page = await opening
  await d.ready('Document rules')
  const before = await options.evaluate(async () =>
    (await chrome.tabs.query({})).map(({ id, windowId }) => ({ id, windowId })),
  )
  const second = before.find((t) => t.windowId !== first.windowId)!
  expect(second.windowId).toBeGreaterThan(0)
  const result = await options.evaluate(
    ({ id, windowId }) => chrome.tabs.move(id!, { windowId, index: 0 }),
    { id: first.id, windowId: second.windowId },
  )
  expect(result).toMatchObject({ id: first.id, windowId: second.windowId, index: 0 })
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('move to second')
  await expect
    .poll(() =>
      options.evaluate(async () =>
        (await chrome.tabs.query({})).map(({ id, index, windowId }) => ({ id, index, windowId })),
      ),
    )
    .toEqual([
      { id: first.id, index: 0, windowId: second.windowId },
      { id: second.id, index: 1, windowId: second.windowId },
    ])
  d.page = main
})

test('extension zoom follows Profile site zoom, callbacks, keyboard changes and reset', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const ratio = () => d.guest<number>('devicePixelRatio')
  const baseline = await ratio()
  const origin = new URL(d.url).origin
  const recorded = async () => (await d.snapshot()).profiles[0].sites[origin]?.zoom
  const id = await options.evaluate(async () => {
    const id = (await chrome.tabs.query({ active: true }))[0].id!
    const changes: unknown[] = []
    chrome.tabs.onZoomChange.addListener((event) => changes.push(event))
    Object.assign(globalThis, { changes })
    await chrome.tabs.setZoom(1.25)
    return id
  })
  const changes = () => options.evaluate(() => Reflect.get(globalThis, 'changes'))
  const zoomSettings = { mode: 'automatic', scope: 'per-origin', defaultZoomFactor: 1 }
  await expect.poll(ratio).toBeCloseTo(baseline * 1.25, 3)
  await expect.poll(recorded).toBe(1.25)
  await expect
    .poll(changes)
    .toEqual([{ tabId: id, oldZoomFactor: 1, newZoomFactor: 1.25, zoomSettings }])
  expect(
    await options.evaluate(
      async (id) => [
        await chrome.tabs.getZoom(id),
        await new Promise<number>((resolve) => chrome.tabs.getZoom(resolve)),
        await chrome.tabs.getZoomSettings(),
        await new Promise<chrome.tabs.ZoomSettings>((resolve) =>
          chrome.tabs.getZoomSettings(id, resolve),
        ),
      ],
      id,
    ),
  ).toEqual([1.25, 1.25, zoomSettings, zoomSettings])
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'zoomOut')
  await expect.poll(() => options.evaluate(() => chrome.tabs.getZoom(-1))).toBe(1.1)
  await options.evaluate((id) => new Promise<void>((resolve) => chrome.tabs.setZoom(id, 0, resolve)), id)
  await expect.poll(ratio).toBeCloseTo(baseline, 3)
  await expect.poll(recorded).toBeUndefined()
  await expect.poll(changes).toEqual([
    { tabId: id, oldZoomFactor: 1, newZoomFactor: 1.25, zoomSettings },
    { tabId: id, oldZoomFactor: 1.25, newZoomFactor: 1.1, zoomSettings },
    { tabId: id, oldZoomFactor: 1.1, newZoomFactor: 1, zoomSettings },
  ])
  expect(
    await options.evaluate(
      async (id) =>
        Promise.all(
          [chrome.tabs.setZoom(id, 6), chrome.tabs.setZoom(-9, 1.2), chrome.tabs.setZoom(0.1)].map((p) =>
            p.then(
              () => false,
              () => true,
            ),
          ),
        ),
      id,
    ),
  ).toEqual([true, true, true])
  expect(await recorded()).toBeUndefined()
})

test('tabs.detectLanguage returns the original language and forgets it on a new document', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const id = await options.evaluate(async (url) => {
    const [active] = await chrome.tabs.query({ active: true })
    await chrome.tabs.update(active.id!, { url })
    return active.id!
  }, d.url + 'fr')
  await d.ready('Jardin de Paris')
  expect(
    await options.evaluate(
      async (id) =>
        Promise.all([
          chrome.tabs.detectLanguage(),
          chrome.tabs.detectLanguage(id),
          new Promise<string>((resolve) => chrome.tabs.detectLanguage(resolve)),
          new Promise<string>((resolve) => chrome.tabs.detectLanguage(id, resolve)),
        ]),
      id,
    ),
  ).toEqual(['fr', 'fr', 'fr', 'fr'])
  await d.guest("document.documentElement.lang='de'")
  expect(await options.evaluate(() => chrome.tabs.detectLanguage())).toBe('fr')
  await options.evaluate(({ id, url }) => chrome.tabs.update(id, { url }), { id, url: d.url + 'feed' })
  await d.ready('Reading list')
  expect(await options.evaluate((id) => chrome.tabs.detectLanguage(id), id)).toBe('und')
  await d.guest('history.back()')
  await d.ready('Jardin de Paris')
  await expect.poll(() => options.evaluate(() => chrome.tabs.detectLanguage())).toBe('fr')
})

test('a worker sees the Profile default and can reset a background tab without selecting it', async ({
  desktop: d,
}) => {
  const options = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((id, _, reply) => {
    chrome.tabs.getZoomSettings(id, async settings => {
      await chrome.tabs.setZoom(id, 0)
      reply([settings.defaultZoomFactor, await chrome.tabs.getZoom(id), await chrome.tabs.detectLanguage(id)])
    })
    return true
  })`,
  )
  const id = await options.evaluate(async (url) => {
    const [active] = await chrome.tabs.query({ active: true })
    await chrome.tabs.update(active.id!, { url })
    return active.id!
  }, d.url + 'fr')
  await d.ready('Jardin de Paris')
  await options.evaluate((id) => chrome.tabs.setZoom(id, 1.5), id)
  await focusNativeWindow(d, d.page)
  await d.open('arc://settings/appearance')
  const zoom = d.page.getByRole('combobox', { name: 'Page zoom' })
  await zoom.selectOption({ label: '90%' })
  await expect
    .poll(() =>
      options.evaluate(async (id) => (await chrome.tabs.getZoomSettings(id)).defaultZoomFactor, id),
    )
    .toBe(0.9)
  expect(await options.evaluate((id) => chrome.tabs.getZoom(id), id)).toBe(1.5)
  expect(await options.evaluate((id) => chrome.runtime.sendMessage(id), id)).toEqual([0.9, 0.9, 'fr'])
  await expect(zoom).toBeVisible()
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.zoom).toBeUndefined()
})

test('tabs.highlight selects in sidebar order, changes the live active tab and reports each selection once', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  await d.guest("document.querySelector('input').value='an unsent note'")
  const hotel = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const gardens = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'next',
  )
  const letter = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'postcard',
  )
  const { windowId } = hotel
  const get = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({ highlighted: true })).map(({ id, active }) => [id, active]),
    )
  await expect.poll(get).toEqual([[hotel.id, true]])
  await options.evaluate(() => {
    const events: chrome.tabs.TabHighlightInfo[] = []
    Reflect.set(window, 'selections', events)
    chrome.tabs.onHighlighted.addListener((info) => events.push(info))
  })
  const events = () => options.evaluate(() => Reflect.get(window, 'selections'))
  const selected = await options.evaluate(async (windowId) => {
    return chrome.tabs.highlight({ windowId, tabs: [1, 0, 1] })
  }, windowId)
  expect(selected.id).toBe(windowId)
  expect(selected.tabs?.map((t) => [t.id, t.active, t.highlighted])).toEqual([
    [letter.id, false, true],
    [gardens.id, true, true],
    [hotel.id, false, false],
  ])
  await d.ready('Italian Gardens')
  const rows = d.page.locator('.today .side-row.tab.multi')
  await expect(rows).toHaveCount(2)
  await expect.poll(get).toEqual([
    [letter.id, false],
    [gardens.id, true],
  ])
  await expect.poll(events).toEqual([{ windowId, tabIds: [letter.id, gardens.id] }])
  await options.evaluate(() => chrome.tabs.highlight({ tabs: [0, 1] }))
  await d.ready('A postcard from Rome')
  await expect.poll(get).toEqual([
    [letter.id, true],
    [gardens.id, false],
  ])
  await options.evaluate(async (id) => chrome.tabs.update(id!, { highlighted: false }), letter.id)
  await d.ready('Italian Gardens')
  await expect(rows).toHaveCount(0)
  await expect.poll(get).toEqual([[gardens.id, true]])
  await options.evaluate(async (id) => chrome.tabs.update(id!, { highlighted: true }), hotel.id)
  await d.ready('Hotel de Russie')
  await expect(rows).toHaveCount(2)
  expect(await d.guest("document.querySelector('input').value")).toBe('an unsent note')
  await expect.poll(events).toEqual([
    { windowId, tabIds: [letter.id, gardens.id] },
    { windowId, tabIds: [gardens.id] },
    { windowId, tabIds: [gardens.id, hotel.id] },
  ])
  await focusNativeWindow(d, d.page)
  await d.page.locator('.today .side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await d.ready('A postcard from Rome')
  await expect.poll(get).toEqual([[letter.id, true]])
  expect((await events()).at(-1)).toEqual({ windowId, tabIds: [letter.id] })
})

test('a worker highlights a split through one pane without replacing either live page', async ({
  desktop: d,
}) => {
  const options = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((index,_,reply)=>{
    chrome.tabs.highlight({tabs:index},win=>reply(win?.tabs?.map(t=>[t.id,t.active,t.highlighted])))
    return true
  })`,
  )
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value='First pane'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = await options.evaluate(() => chrome.tabs.query({}))
  expect(split).toHaveLength(2)
  expect(split.every((t) => t.highlighted)).toBe(true)
  const hot = split.find((t) => t.url === d.url)!
  const tabs = await options.evaluate((index) => chrome.runtime.sendMessage(index), hot.index)
  expect(tabs).toEqual(split.map((t) => [t.id, t.id === hot.id, true]))
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('First pane')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
})

test('a bad highlight index leaves the current selection intact and later requests still work', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const hotel = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const gardens = await options.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'next',
  )
  const ids = () =>
    options.evaluate(async () => (await chrome.tabs.query({ highlighted: true })).map(({ id }) => id))
  const results = await options.evaluate(async () => {
    const attempts = await Promise.allSettled([
      chrome.tabs.highlight({ tabs: [] }),
      chrome.tabs.highlight({ tabs: [0, 12] }),
      chrome.tabs.highlight({ tabs: 0, windowId: -1 }),
    ])
    return attempts.map((r) => r.status)
  })
  expect(results).toEqual(['rejected', 'rejected', 'rejected'])
  expect(await ids()).toEqual([hotel.id])
  await options.evaluate(() => chrome.tabs.highlight({ tabs: [0] }))
  await d.ready('Italian Gardens')
  expect(await ids()).toEqual([gardens.id])
  await focusNativeWindow(d, d.page)
  await d.page
    .locator('.today .side-row.tab')
    .filter({ hasText: 'Hotel de Russie' })
    .click({ modifiers: ['Shift'] })
  await expect.poll(ids).toEqual([gardens.id, hotel.id])
  // Arc keeps a multi-selection through Escape. A plain click releases it.
  await d.page.keyboard.press('Escape')
  await expect.poll(ids).toEqual([gardens.id, hotel.id])
  await d.page.locator('.today .side-row.tab.current').click()
  await expect.poll(ids).toEqual([gardens.id])
})

async function gardenSearch(d: Desktop) {
  const options = await notebook(
    d,
    true,
    [
      'chrome.runtime.onMessage.addListener((query,_,respond)=>{',
      '  chrome.search.query(query,()=>respond(chrome.runtime.lastError?.message??"done"))',
      '  return true',
      '})',
    ].join('\n'),
    true,
  )
  await focusNativeWindow(d, d.page)
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await web.getByRole('button', { name: 'Add', exact: true }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel('Name', { exact: true }).fill('Gardens')
  await form.getByLabel('Shortcut', { exact: true }).fill('garden')
  await form.getByLabel(/URL with/).fill(d.url + '?plants=%s')
  await form.getByRole('button', { name: 'Add' }).click()
  await pick(
    d,
    web.getByRole('button', { name: 'More actions for Gardens (garden)' }),
    ['Make default'],
    false,
    'left',
  )
  await expect(web.getByText('Gardens (Default)')).toBeVisible()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const active = () => options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const search = (args: chrome.search.QueryInfo) =>
    options.evaluate((args) => chrome.search.query(args), args)
  const worker = (args: chrome.search.QueryInfo) =>
    options.evaluate((args) => chrome.runtime.sendMessage(args), args)
  return { options, active, search, worker }
}

test('extension searches use the selected provider for address-like text, a background tab and a new window', async ({
  desktop: d,
}) => {
  const { active, search, worker, options } = await gardenSearch(d)
  const first = await active()
  expect(first.url).toBe(d.url + 'next')
  const text = 'https://local.test/?x=1 & Café'
  expect(await worker({ text })).toBe('done')
  await d.ready('A postcard from Rome')
  await expect
    .poll(active)
    .toMatchObject({ id: first.id, url: d.url + '?plants=' + encodeURIComponent(text) })
  await search({ text: 'peonies', disposition: 'NEW_TAB' })
  await expect.poll(active).toMatchObject({ url: d.url + '?plants=peonies' })
  const second = await active()
  expect(second.id).not.toBe(first.id)
  await search({ text: 'Red & Green', tabId: first.id })
  await expect
    .poll(() => options.evaluate((id) => chrome.tabs.get(id!), first.id))
    .toMatchObject({
      active: false,
      url: d.url + '?plants=Red%20%26%20Green',
    })
  expect((await active()).id).toBe(second.id)
  const main = d.page
  const opened = d.app.waitForEvent('window')
  expect(await worker({ text: 'roses', disposition: 'NEW_WINDOW' })).toBe('done')
  d.page = await opened
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe(d.url + '?plants=roses')
  await d.page.close()
  d.page = main
  await focusNativeWindow(d, main)
  await expect.poll(active).toMatchObject({ id: second.id })
})

test('an extension cannot redirect a search into another Profile and worker callbacks report invalid targets', async ({
  desktop: d,
}) => {
  const { worker, search, active } = await gardenSearch(d)
  const first = await active()
  await expect(search({ text: '' })).rejects.toThrow(/Empty text/)
  expect(await worker({ text: 'literal', disposition: 'CURRENT_TAB', tabId: first.id })).toMatch(
    /Cannot set both/,
  )
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  const other = await d.app.evaluate(
    ({ webContents }) =>
      webContents.getAllWebContents().find((c) => c.getURL().endsWith('/content-sample'))!.id,
  )
  await expect(search({ tabId: other, text: 'query' })).rejects.toThrow(/No such tab/)
  expect(await worker({ text: 'query' })).toMatch(/No active browser/)
  expect(await d.guest('location.href')).toBe(d.url + 'content-sample')
})
