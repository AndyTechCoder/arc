import { addStudioProfile } from './studio'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { searchAction } from './searchActions'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { installNotebook, notebook } from './notebook'
import { test, expect, type Desktop } from './browser'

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

test('tabs.move keeps a form alive and sends one onMoved per step that changes an index', async ({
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
    [c, 2, 1],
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
    [c, 2, 1],
  ])
  expect(await d.guest('document.querySelector("input").value')).toBe('still editing')
  await options.evaluate(() => chrome.tabs.onMoved.addListener(Reflect.get(globalThis, 'report')))
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'pin')
  await expect.poll(reports).toEqual([
    [a, 0, 2],
    [a, 2, 0],
    [c, 2, 1],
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
  expect(result).toMatchObject({ id: first.id, windowId: second.windowId, index: 0, active: false })
  await d.ready('Document rules')
  await expect
    .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).active, second.id!))
    .toBe(true)
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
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
  await expect.poll(() => options.evaluate(() => chrome.tabs.getZoom())).toBe(1.1)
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
          [
            chrome.tabs.setZoom(id, 6),
            chrome.tabs.setZoom(-9, 1.2),
            chrome.tabs.setZoom(0.1),
            chrome.tabs.getZoom(-1),
          ].map((p) =>
            p.then(
              () => false,
              () => true,
            ),
          ),
        ),
      id,
    ),
  ).toEqual([true, true, true, true])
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

async function gardenSearch(d: Desktop, optional = false) {
  await d.skip()
  await addStudioProfile(d)
  const options = await installNotebook(d, {
    worker: `
    let saved
    chrome.runtime.onMessage.addListener((query,_,respond)=>{
      if(query==='available') { respond(typeof chrome.search); return }
      saved ??= chrome.search.query
      saved(query,()=>respond(chrome.runtime.lastError?.message??"done"))
      return true
    })`,
    search: !optional,
    optional: optional ? ['search'] : undefined,
    openPage: true,
  })
  await focusNativeWindow(d, d.page)
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await web.getByRole('button', { name: 'Add', exact: true }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel('Name', { exact: true }).fill('Gardens')
  await form.getByLabel('Shortcut', { exact: true }).fill('garden')
  await form.getByLabel(/URL with/).fill(d.url + '?plants=%s')
  await form.getByRole('button', { name: 'Add' }).click()
  await searchAction(
    web.getByRole('button', { name: 'More actions for Gardens (garden)' }),
    'Make default',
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
test('per-tab zoom keeps a live sibling at the site setting and returns to it on a new document', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const ratio = () => d.guest<number>('devicePixelRatio')
  const baseline = await ratio()
  const origin = new URL(d.url).origin
  const recorded = async () => (await d.snapshot()).profiles[0].sites[origin]?.zoom
  const { first, other } = await options.evaluate(async (url) => {
    const first = (await chrome.tabs.query({ active: true }))[0].id!
    await chrome.tabs.setZoom(first, 1.25)
    const other = (await chrome.tabs.create({ active: false, url })).id!
    return { first, other }
  }, d.url + 'next')
  const applied = (id: number) =>
    d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.getZoomFactor(), id)
  const read = (id = first) =>
    options.evaluate(
      async (id) => [await chrome.tabs.getZoom(id), await chrome.tabs.getZoomSettings(id)],
      id,
    )
  const site = { mode: 'automatic', scope: 'per-origin', defaultZoomFactor: 1 }
  const scoped = { ...site, scope: 'per-tab' }
  await expect.poll(() => applied(other)).toBeCloseTo(1.25, 4)
  await options.evaluate(async (id) => {
    await chrome.tabs.setZoomSettings(id, { scope: 'per-tab' })
    await chrome.tabs.setZoom(id, 1.5)
  }, first)
  expect(await read()).toEqual([1.5, scoped])
  await expect.poll(ratio).toBeCloseTo(baseline * 1.5, 3)
  expect(await read(other)).toEqual([1.25, site])
  expect(await applied(other)).toBeCloseTo(1.25, 4)
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'zoomIn')
  await expect.poll(ratio).toBeCloseTo(baseline * 1.75, 3)
  expect(await recorded()).toBe(1.25)
  await options.evaluate((id) => chrome.tabs.setZoom(id, 0.9), other)
  await expect.poll(() => applied(other)).toBeCloseTo(0.9, 4)
  expect(await ratio()).toBeCloseTo(baseline * 1.75, 3)
  await d.guest("history.pushState(null,'','#section')")
  expect(await read()).toEqual([1.75, scoped])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect.poll(() => read()).toEqual([0.9, site])
  await expect.poll(ratio).toBeCloseTo(baseline * 0.9, 3)
  expect(await recorded()).toBe(0.9)
  await options.evaluate(async (id) => {
    await chrome.tabs.setZoomSettings(id, { scope: 'per-tab' })
    await chrome.tabs.setZoom(id, 2)
    await new Promise<void>((resolve) => chrome.tabs.setZoomSettings(id, {}, resolve))
  }, first)
  expect(await read()).toEqual([0.9, site])
  expect(await applied(other)).toBeCloseTo(0.9, 4)
  expect(await recorded()).toBe(0.9)
})

test('manual zoom reports requests once without magnifying and disabled zoom blocks further changes', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const ratio = () => d.guest<number>('devicePixelRatio')
  const baseline = await ratio()
  const origin = new URL(d.url).origin
  const id = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    const changes: unknown[] = []
    chrome.tabs.onZoomChange.addListener((event) => changes.push(event))
    Object.assign(globalThis, { changes })
    await new Promise<void>((resolve) => chrome.tabs.setZoomSettings({ mode: 'manual' }, resolve))
    await chrome.tabs.setZoom(1.25)
    return active.id!
  })
  const manual = { mode: 'manual', scope: 'per-tab', defaultZoomFactor: 1 }
  const disabled = { ...manual, mode: 'disabled' }
  const read = () =>
    options.evaluate(
      async (id) => [await chrome.tabs.getZoom(id), await chrome.tabs.getZoomSettings(id)],
      id,
    )
  const changes = () => options.evaluate(() => Reflect.get(globalThis, 'changes'))
  const first = { tabId: id, oldZoomFactor: 1, newZoomFactor: 1.25, zoomSettings: manual }
  await expect.poll(changes).toEqual([first])
  expect(await ratio()).toBeCloseTo(baseline, 4)
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'zoomIn')
  await expect.poll(read).toEqual([1.5, manual])
  expect(await ratio()).toBeCloseTo(baseline, 4)
  await options.evaluate(() => chrome.tabs.setZoomSettings({ mode: 'disabled' }))
  expect(await read()).toEqual([1, disabled])
  const enabled = () =>
    d.app.evaluate(({ Menu }) =>
      ['zoomIn', 'zoomOut', 'resetZoom'].map(
        (id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.enabled,
      ),
    )
  await expect.poll(enabled).toEqual([false, false, false])
  const failures = await options.evaluate(
    async (id) =>
      Promise.all(
        [
          chrome.tabs.setZoom(id, 1.5),
          chrome.tabs.setZoomSettings(id, { mode: 'manual', scope: 'per-origin' }),
          chrome.tabs.setZoomSettings(id, { mode: 'typo' }),
          chrome.tabs.setZoomSettings(id, { scope: 'other' }),
          chrome.tabs.setZoomSettings(-17, { scope: 'per-tab' }),
        ].map((p) =>
          p.then(
            () => false,
            () => true,
          ),
        ),
      ),
    id,
  )
  expect(failures).toEqual([true, true, true, true, true])
  await expect
    .poll(changes)
    .toEqual([
      first,
      { ...first, oldZoomFactor: 1.25, newZoomFactor: 1.5 },
      { ...first, oldZoomFactor: 1.5, newZoomFactor: 1, zoomSettings: disabled },
    ])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  expect(await read()).toEqual([1, disabled])
  expect((await d.snapshot()).profiles[0].sites[origin]?.zoom).toBeUndefined()
  await options.evaluate(() => chrome.tabs.setZoomSettings({}))
  await expect.poll(enabled).toEqual([true, true, true])
  await applicationAction(d, 'zoomOut')
  await expect.poll(ratio).toBeCloseTo(baseline * 0.9, 3)
})

test('a worker can control manual zoom on a background tab with a nonstandard Profile default', async ({
  desktop: d,
}) => {
  const options = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener(({id,mode},_,send)=>{
    chrome.tabs.setZoomSettings(id,{mode},async ()=>{
      try {
        if(mode==='manual')await chrome.tabs.setZoom(id,2)
        send([await chrome.tabs.getZoomSettings(id),await chrome.tabs.getZoom(id)])
      } catch(e){send(String(e))}
    })
    return true
  })`,
  )
  const id = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id!)
  const physical = () =>
    d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.getZoomFactor(), id)
  await options.evaluate((id) => chrome.tabs.setZoom(id, 1.25), id)
  await focusNativeWindow(d, d.page)
  await d.open('arc://settings/appearance')
  const control = d.page.getByRole('combobox', { name: 'Page zoom' })
  await control.selectOption({ label: '90%' })
  await expect
    .poll(() =>
      options.evaluate(async (id) => (await chrome.tabs.getZoomSettings(id)).defaultZoomFactor, id),
    )
    .toBe(0.9)
  const set = (mode: string) =>
    options.evaluate((args) => chrome.runtime.sendMessage(args), { id, mode })
  const base = { scope: 'per-tab', defaultZoomFactor: 0.9 }
  expect(await set('manual')).toEqual([{ ...base, mode: 'manual' }, 2])
  await expect.poll(physical).toBeCloseTo(0.9, 4)
  expect(await set('disabled')).toEqual([{ ...base, mode: 'disabled' }, 0.9])
  await control.selectOption({ label: '110%' })
  await expect.poll(physical).toBeCloseTo(1.1, 4)
  expect(await options.evaluate((id) => chrome.tabs.getZoom(id), id)).toBe(1.1)
  await set('automatic')
  await expect.poll(physical).toBeCloseTo(1.25, 4)
  await expect(control).toBeVisible()
})

test('temporary zoom travels with a live tab and disabling the extension restores normal magnification', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Live transfers require a native view')
  const options = await notebook(d)
  const main = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const ext = new URL(options.url()).hostname
  await focusNativeWindow(d, main)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const baseline = await d.guest<number>('devicePixelRatio')
  const id = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    await chrome.tabs.setZoomSettings(active.id!, { scope: 'per-tab' })
    await chrome.tabs.setZoom(active.id!, 1.75)
    return active.id!
  })
  const ratio = () => d.guest<number>('devicePixelRatio')
  await expect.poll(ratio).toBeCloseTo(baseline * 1.75, 4)
  const opening = d.app.waitForEvent('window')
  await options.evaluate((tabId) => chrome.windows.create({ tabId }), id)
  d.page = await opening
  await d.ready('Italian Gardens')
  await expect
    .poll(() =>
      options.evaluate(
        async (id) => [await chrome.tabs.getZoom(id), (await chrome.tabs.getZoomSettings(id)).scope],
        id,
      ),
    )
    .toEqual([1.75, 'per-tab'])
  expect(await ratio()).toBeCloseTo(baseline * 1.75, 4)
  await main.evaluate((args) => window.arc.request('extensions', { ...args, op: 'disable' }), {
    id: ext,
    profileId,
  })
  await expect.poll(ratio).toBeCloseTo(baseline, 4)
  expect(Object.values((await d.snapshot()).profiles[0].sites).every((s) => s.zoom === undefined)).toBe(
    true,
  )
})

test('a queued zoom change obeys the mode requested immediately before it', async ({ desktop: d }) => {
  const options = await notebook(d)
  const result = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    const id = active.id!
    const send = (mode: string, factor: number) =>
      Promise.all([
        chrome.tabs.setZoomSettings(id, { mode, scope: 'per-tab' }).then(
          () => true,
          () => false,
        ),
        chrome.tabs.setZoom(id, factor).then(
          () => true,
          () => false,
        ),
      ])
    const locked = await send('disabled', 1.25)
    const free = await send('automatic', 1.5)
    return { locked, free, zoom: await chrome.tabs.getZoom(id) }
  })
  expect(result).toEqual({ locked: [true, false], free: [true, true], zoom: 1.5 })
})

test('autoDiscardable protects just one live tab from Memory Saver until the extension releases it', async ({
  desktop: d,
}) => {
  const main = d.page
  await main.clock.install({ time: Date.now() })
  await main.reload()
  const options = await notebook(d)
  const id = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    const flags: boolean[][] = []
    chrome.tabs.onUpdated.addListener((tabId, changed, tab) => {
      if (tabId === active.id && changed.autoDiscardable !== undefined)
        flags.push([changed.autoDiscardable, tab.autoDiscardable])
    })
    Object.assign(globalThis, { flags })
    return active.id!
  })
  const kept = () =>
    options.evaluate(async () => (await chrome.tabs.query({ autoDiscardable: false })).map((t) => t.id))
  const flags = () => options.evaluate(() => Reflect.get(globalThis, 'flags'))
  const update = (autoDiscardable: boolean) =>
    options.evaluate(
      async ({ id, autoDiscardable }) =>
        (await chrome.tabs.update(id, { autoDiscardable }))?.autoDiscardable,
      { id, autoDiscardable },
    )
  expect(await kept()).toEqual([])
  expect(await update(false)).toBe(false)
  expect(await update(false)).toBe(false)
  await expect.poll(kept).toEqual([id])
  await expect.poll(flags).toEqual([[false, false]])
  await focusNativeWindow(d, main)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  expect(await kept()).toEqual([id])
  await d.guest("window.liveNote='retained'")
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await d.open()
  await d.ready('Hotel de Russie')
  const count = () => options.evaluate(async () => (await chrome.tabs.query({})).length)
  await expect.poll(count).toBe(3)
  await main.clock.fastForward(31 * 60_000)
  await expect.poll(count).toBe(2)
  expect(await kept()).toEqual([id])
  expect(
    await d.app.evaluate(
      ({ webContents }, id) => webContents.fromId(id)?.executeJavaScript('liveNote'),
      id,
    ),
  ).toBe('retained')
  expect(await update(true)).toBe(true)
  await expect.poll(flags).toEqual([
    [false, false],
    [true, true],
  ])
  await expect.poll(kept).toEqual([])
  await main.clock.fastForward(2 * 60_000)
  await expect.poll(count).toBe(1)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(3)
})

test('a live tab keeps its Memory Saver choice while changing windows and releases it on extension removal', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Live transfers require a native view')
  const options = await notebook(d)
  const main = d.page
  await focusNativeWindow(d, main)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const id = await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    await new Promise<void>((resolve) =>
      chrome.tabs.update(active.id!, { autoDiscardable: false }, () => resolve()),
    )
    return active.id!
  })
  const opening = d.app.waitForEvent('window')
  await options.evaluate((tabId) => chrome.windows.create({ tabId }), id)
  d.page = await opening
  await d.ready('Italian Gardens')
  await expect
    .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).autoDiscardable, id))
    .toBe(false)
  const profileId = (await d.snapshot()).profiles[0].id
  const ext = new URL(options.url()).hostname
  await main.evaluate((args) => window.arc.request('extensions', { ...args, op: 'disable' }), {
    profileId,
    id: ext,
  })
  const next = await main.evaluate(
    async (args) => {
      await window.arc.request('extensions', { ...args, op: 'enable' })
      await window.arc.request('extensions', { ...args, op: 'options' })
      return args.id
    },
    { id: ext, profileId },
  )
  const reopened = () =>
    d.app.windows().find((p) => p.url() === 'chrome-extension://' + next + '/options.html')
  await expect.poll(() => !!reopened()).toBe(true)
  await expect
    .poll(() => reopened()?.evaluate(async (id) => (await chrome.tabs.get(id)).autoDiscardable, id))
    .toBe(true)
})

async function optionsTab(d: Desktop, ui = false) {
  await d.skip()
  if (ui) await addStudioProfile(d)
  const directory = join(d.profile, 'Options Tab')
  await mkdir(directory)
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Options Tab',
      version: '1.0',
      permissions: ['tabs'],
      ...(ui
        ? { options_ui: { page: 'settings.html', open_in_tab: true } }
        : { options_page: 'settings.html' }),
      background: { service_worker: 'worker.js' },
    }),
  )
  await writeFile(
    join(directory, 'settings.html'),
    '<!doctype html><title>Tab settings</title><p>Options</p><input>',
  )
  await writeFile(
    join(directory, 'worker.js'),
    [
      'chrome.tabs.onUpdated.addListener((id,change,tab)=> {',
      '  if (change.status === "complete" && tab.url?.endsWith("?settings")) {',
      '    chrome.runtime.openOptionsPage()',
      '    chrome.runtime.openOptionsPage()',
      '  }',
      '})',
    ].join('\n'),
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, directory)
  const add = (profileId: string) =>
    d.page.evaluate(async (profileId) => {
      const list = await window.arc.request('extensions', { op: 'add', profileId })
      return list.find((item) => item.name === 'Options Tab')!.id
    }, profileId)
  const profiles = (await d.snapshot()).profiles
  const id = await add(profiles[0].id)
  const open = (index = 0) =>
    d.page.evaluate(
      async (args) => {
        await window.arc.request('extensions', { op: 'options', ...args })
      },
      { id, profileId: profiles[index].id },
    )
  return { profiles, id, add, open }
}

test('runtime.openOptionsPage from a worker reuses one live tab across Spaces and preserves its form state', async ({
  desktop: d,
}) => {
  const { id, open } = await optionsTab(d)
  await d.open(d.url + '?settings')
  await d.ready('Tab settings')
  expect(await d.guest('location.href')).toBe('chrome-extension://' + id + '/settings.html')
  await d.guest(`document.querySelector('input').value = 'unsaved changes'
    history.replaceState(null,'','#section')`)
  const copies = () =>
    d.guest<number[]>(
      'chrome.tabs.query({}).then(tabs=>tabs.filter(t=>t.url?.startsWith("chrome-extension://")).map(t=>t.id))',
    )
  await expect.poll(copies).toHaveLength(1)
  const [first] = await copies()
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next?settings')
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  await d.ready('Tab settings')
  expect(await d.guest("document.querySelector('input').value")).toBe('unsaved changes')
  await open()
  await d.guest('chrome.runtime.openOptionsPage()')
  expect(await copies()).toEqual([first])
  const data = await d.snapshot()
  expect(data.spaces[0].today).toHaveLength(2)
  expect(data.spaces[1].today).toHaveLength(1)
  expect(JSON.stringify(data.items)).not.toContain('settings.html')
  await d.guestClick('input')
  await d.guest('window.onbeforeunload=()=>"draft";true')
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      Object.assign(globalThis, { optionDialog: options.detail })
      return 0
    }
  })
  try {
    await applicationAction(d, 'close')
    await expect
      .poll(() => d.app.evaluate(() => (globalThis as { optionDialog?: string }).optionDialog))
      .toContain('Options Tab')
    expect(await d.guest('document.querySelector("input").value')).toBe('unsaved changes')
  } finally {
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
  }
  await d.guest('window.onbeforeunload=null;true')
  await applicationAction(d, 'reload')
  await expect
    .poll(() => d.guest('document.querySelector("input").value').catch(() => undefined))
    .toBe('')
  await d.ready('Tab settings')
})

test('options_ui open_in_tab is scoped to the Profile and the declared extension page', async ({
  desktop: d,
}) => {
  const { profiles, id, add, open } = await optionsTab(d, true)
  expect(await add(profiles[1].id)).toBe(id)
  await open()
  await d.ready('Tab settings')
  await d.guest('document.querySelector("input").value = "personal"')
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await open(1)
  await d.ready('Tab settings')
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  expect(await d.guest('document.querySelector("input").value')).toBe('')
  await d.guest('document.querySelector("input").value = "work"')
  await open()
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  await d.ready('Tab settings')
  expect(await d.guest('document.querySelector("input").value')).toBe('personal')
  await d.restart()
  await d.ready('Tab settings')
  await open(1)
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.ready('Tab settings')
  const data = await d.snapshot()
  expect(data.spaces[0].today).toHaveLength(1)
  expect(data.spaces[1].today).toHaveLength(1)
  await d.page.evaluate(
    async (args) => {
      await window.arc.request('extensions', { ...args, op: 'disable' })
    },
    { profileId: profiles[1].id, id },
  )
  await expect.poll(async () => (await d.snapshot()).spaces[1].today.length).toBe(0)
  await open()
  await expect(d.page.locator('.space-name')).toHaveText('Personal')
  await d.ready('Tab settings')
})

test('package tabs keep two routes separate, switch like web tabs and restore without private routes', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const id = await options.evaluate(() => chrome.runtime.id)
  const background = await options.evaluate(() =>
    chrome.tabs.create({ url: 'start.html?view=board#personal', active: false, pinned: true }),
  )
  expect(background).toMatchObject({ pinned: true, active: false })
  await d.ready('Hotel de Russie')
  const foreground = await options.evaluate(() =>
    chrome.tabs.create({ url: chrome.runtime.getURL('start.html?view=grid#work'), active: true }),
  )
  await d.ready('Notebook welcome')
  expect(await d.guest('location.href')).toBe('chrome-extension://' + id + '/start.html?view=grid#work')
  expect(await d.guest('typeof window.arc')).toBe('undefined')
  await d.guest('document.querySelector("input").value="in progress"')
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), background.id)
  await expect.poll(() => d.guest('location.hash')).toBe('#personal')
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), foreground.id)
  await expect.poll(() => d.guest('location.hash')).toBe('#work')
  expect(await d.guest('document.querySelector("input").value')).toBe('in progress')
  const snapshot = await d.snapshot()
  const urls = Object.values(snapshot.items)
    .flatMap((t) => (t.kind === 'tab' ? t.pages.map((p) => p.url) : []))
    .filter((s) => s.startsWith('arc://extensions/?page='))
  expect(new Set(urls).size).toBe(2)
  expect(JSON.stringify(snapshot)).not.toMatch(/start\.html|view=grid|#personal|#work/)
  await d.restart()
  await d.ready('Notebook welcome')
  expect(await d.guest('location.href')).toBe('chrome-extension://' + id + '/start.html')
})

test('an extension worker can open its bundled welcome page in a normal tab', async ({ desktop: d }) => {
  const options = await notebook(
    d,
    false,
    [
      'chrome.tabs.onUpdated.addListener((id, change, tab)=>{',
      ' if (change.status==="complete" && tab.url?.endsWith("?install"))',
      '   chrome.tabs.create({url:chrome.runtime.getURL("start.html#installed")})',
      '})',
    ].join('\n'),
  )
  await d.open(d.url + '?install')
  await d.ready('Notebook welcome')
  expect(await d.guest('location.hash')).toBe('#installed')
  await expect
    .poll(() => options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].title))
    .toBe('Notebook welcome')
  expect(await d.guest('chrome.runtime.id')).toBe(await options.evaluate(() => chrome.runtime.id))
})

test('a window can mix a package document with a web page from the same Profile', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const added = await options.evaluate(
    (url) => chrome.windows.create({ url: ['start.html#help', url] }),
    d.url + 'next',
  )
  expect(added?.id).toBeDefined()
  const tabs = () => options.evaluate((windowId) => chrome.tabs.query({ windowId }), added?.id)
  await expect
    .poll(async () => (await tabs()).map((t) => [t.active, t.title]))
    .toEqual([
      [true, 'Notebook welcome'],
      [false, 'Italian Gardens'],
    ])
  expect((await tabs())[0].url).toBe(
    await options.evaluate(() => chrome.runtime.getURL('start.html#help')),
  )
  await options.evaluate((id) => chrome.windows.remove(id!), added!.id)
  await expect.poll(async () => (await tabs()).length).toBe(0)
  await d.ready('Hotel de Russie')
})

test('a package tab can navigate to another bundled document and duplicate the new route independently', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const added = await options.evaluate(() => chrome.tabs.create({ url: './start.html', active: true }))
  await d.ready('Notebook welcome')
  await options.evaluate(
    (id) => chrome.tabs.update(id!, { url: chrome.runtime.getURL('options.html#advanced') }),
    added.id,
  )
  await d.ready('Notebook')
  expect(await d.guest('location.hash')).toBe('#advanced')
  const copy = await options.evaluate((id) => chrome.tabs.duplicate(id!), added.id)
  expect(copy?.id).not.toBe(added.id)
  await expect.poll(() => d.guest('location.hash')).toBe('#advanced')
  await options.evaluate((id) => chrome.tabs.update(id!, { url: 'start.html#done' }), copy!.id)
  await d.ready('Notebook welcome')
  expect(await d.guest('location.hash')).toBe('#done')
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), added.id)
  await d.ready('Notebook')
  expect(await d.guest('location.hash')).toBe('#advanced')
})

test('package document requests reject another extension, browser addresses and unregistered handles', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const existing = (await d.snapshot()).spaces[0].today
  const refused = await options.evaluate(async () => {
    const id = chrome.runtime.id
    const result = []
    for (const url of [
      'chrome-extension://' + 'b'.repeat(32) + '/private.html',
      'arc://extensions/?options=' + id,
      'arc://extensions/?page=' + id + '.00000000-0000-0000-0000-000000000000',
      'chrome-extension://' + id + '/../start.html',
      'arc://settings',
      'worker.js',
    ]) {
      try {
        result.push(!!(await chrome.tabs.create({ url, active: false })))
      } catch {
        result.push(false)
      }
    }
    return result
  })
  expect(refused).toEqual(Array(6).fill(false))
  expect((await d.snapshot()).spaces[0].today).toEqual(existing)
  await d.ready('Hotel de Russie')
})

function watchReplacements(options: Awaited<ReturnType<typeof notebook>>) {
  return options.evaluateHandle(() => {
    const ids: number[][] = []
    chrome.tabs.onReplaced.addListener((added, removed) => ids.push([added, removed]))
    return ids
  })
}

async function backgroundSearch(d: Desktop) {
  const { options } = await gardenSearch(d)
  const sender = await options.evaluate(() => chrome.tabs.create({ url: 'start.html', active: true }))
  await d.ready('Notebook welcome')
  const opening = d.app.waitForEvent('window')
  const other = await options.evaluate((url) => chrome.windows.create({ url }), d.url + 'next')
  const front = await opening
  await focusNativeWindow(d, front)
  await expect.poll(() => d.guest('chrome.windows.getLastFocused().then(w=>w.id)')).toBe(other.id)
  return { options, sender, other, front }
}

test('an extension tab searches in its own window while another window is in front', async ({
  desktop: d,
}) => {
  const { options, sender, other, front } = await backgroundSearch(d)
  const results = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map(({ id, windowId, url }) => ({ id, windowId, url })),
    )
  const changes = await watchReplacements(options)
  const before = (await d.snapshot()).spaces[0].today
  // Replace only the issuing tab. Its document vanishes on navigation.
  await d.guest('chrome.search.query({text:"lilies"});true')
  await expect
    .poll(results)
    .toContainEqual({ id: expect.any(Number), windowId: sender.windowId, url: d.url + '?plants=lilies' })
  const result = (await results()).find((t) => t.url === d.url + '?plants=lilies')!
  await expect.poll(() => changes.jsonValue()).toEqual([[result.id, sender.id]])
  expect((await d.snapshot()).spaces[0].today).toEqual(before)
  expect((await results()).filter((t) => t.windowId === other.id).map((t) => t.url)).toEqual([
    d.url + 'next',
  ])
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe(d.url + '?plants=lilies')
  await options.evaluate((id) => chrome.windows.remove(id!), other.id)
  await expect.poll(() => front.isClosed()).toBe(true)
})

test('new search results from a background extension window open beside the sender', async ({
  desktop: d,
}) => {
  const { options, sender, other, front } = await backgroundSearch(d)
  await d.guest('chrome.search.query({text:"bulbs",disposition:"NEW_TAB"})')
  const result = () =>
    options.evaluate(
      async (url) => (await chrome.tabs.query({})).find((t) => t.url === url),
      d.url + '?plants=bulbs',
    )
  await expect.poll(result).toMatchObject({ windowId: sender.windowId, active: true })
  expect((await result())?.id).not.toBe(sender.id)
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe(d.url + '?plants=bulbs')
  await options.evaluate((id) => chrome.windows.remove(id!), other.id)
  await expect.poll(() => front.isClosed()).toBe(true)
})

test('updating a background extension tab to a website preserves its pin and replaces the isolated view', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const first = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const tab = await options.evaluate(() =>
    chrome.tabs.create({ url: 'start.html', active: false, pinned: true }),
  )
  const inspect = (id: number) => options.evaluate((id) => chrome.tabs.get(id), id)
  await expect
    .poll(() => inspect(tab.id!))
    .toMatchObject({ title: 'Notebook welcome', pinned: true, active: false })
  const space = (await d.snapshot()).spaces[0]
  const changes = await watchReplacements(options)
  const updated = await options.evaluate(({ id, url }) => chrome.tabs.update(id!, { url }), {
    id: tab.id,
    url: d.url + 'next',
  })
  expect(updated).toMatchObject({ windowId: tab.windowId, active: false, pinned: true })
  expect(updated!.id).not.toBe(tab.id)
  await expect
    .poll(() => inspect(updated!.id!))
    .toMatchObject({ url: d.url + 'next', title: 'Italian Gardens', active: false, pinned: true })
  await expect.poll(() => changes.jsonValue()).toEqual([[updated!.id, tab.id]])
  expect((await d.snapshot()).spaces[0].pinned).toEqual(space.pinned)
  expect((await inspect(first.id!)).active).toBe(true)
  await d.ready('Hotel de Russie')
  await options.evaluate((id) => chrome.tabs.update(id!, { active: true }), updated!.id)
  await d.ready('Italian Gardens')
  expect(await d.guest('typeof window.chrome?.tabs')).toBe('undefined')
})

test('optional search access appears only after approval and revocation also blocks saved functions', async ({
  desktop: d,
}) => {
  const { options, worker, active } = await gardenSearch(d, true)
  const permission = { permissions: ['search'] }
  const state = () =>
    options.evaluate(
      async (grant) => [
        await chrome.permissions.contains(grant),
        typeof chrome.search,
        await chrome.runtime.sendMessage('available'),
      ],
      permission,
    )
  const request = async (allow: boolean) => {
    await focusNativeWindow(d, d.page)
    const result = options.evaluate((grant) => chrome.permissions.request(grant), permission)
    const prompt = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
    await expect(prompt).toContainText('Send searches to the default search engine')
    await prompt.getByRole('button', { name: allow ? 'Allow' : 'Cancel', exact: true }).click()
    expect(await result).toBe(allow)
  }
  expect(await state()).toEqual([false, 'undefined', 'undefined'])
  await request(false)
  expect(await state()).toEqual([false, 'undefined', 'undefined'])
  await request(true)
  await expect.poll(state).toEqual([true, 'object', 'object'])
  const saved = await options.evaluateHandle(() => chrome.search.query)
  expect(await worker({ text: 'blue iris' })).toBe('done')
  await d.ready('A postcard from Rome')
  await expect.poll(active).toMatchObject({ url: d.url + '?plants=blue%20iris' })
  await options.evaluate(() => chrome.search.query({ text: 'roses' }))
  await expect.poll(active).toMatchObject({ url: d.url + '?plants=roses' })
  expect(await options.evaluate((grant) => chrome.permissions.remove(grant), permission)).toBe(true)
  await expect.poll(state).toEqual([false, 'undefined', 'undefined'])
  await expect(saved.evaluate((query) => query({ text: 'stale' }))).rejects.toThrow(/search permission/)
  expect(await worker({ text: 'stale' })).toMatch(/search permission/)
  expect((await active()).url).toBe(d.url + '?plants=roses')
  await request(true)
  await expect.poll(state).toEqual([true, 'object', 'object'])
  expect(await worker({ text: 'peony' })).toBe('done')
  await expect.poll(active).toMatchObject({ url: d.url + '?plants=peony' })
})

test('tab updates honor selected and an omitted tab ID, and reject bad properties before changing the tab', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener((target, _, reply) => {
      chrome.tabs.update(target,{selected:true}, (...args)=>{
        reply([args[0]?.active,!!chrome.runtime.lastError])
      })
      return true
    })
  `,
  )
  const current = await panel.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id!)
  const other = await panel.evaluate(
    async (url) => (await chrome.tabs.create({ url, active: false })).id!,
    d.url + 'next',
  )
  const result = await panel.evaluate(async (id) => {
    const change = chrome.tabs.update as unknown as (...params: unknown[]) => Promise<chrome.tabs.Tab>
    const rejected = []
    for (const payload of [
      [id, { pinned: true, active: 'false' }],
      [id, { pinned: true, ignored: 1 }],
      [{ active: true }, { pinned: true }],
      ['mistyped', { muted: true }],
      [id, { pinned: true, muted: 1 }],
      [-1, { pinned: true }],
    ]) {
      try {
        await change(...payload)
        rejected.push(false)
      } catch {
        rejected.push(true)
      }
    }
    const before = await chrome.tabs.get(id)
    const activeWins = await change(id, { active: false, selected: true })
    const omitted = await change(undefined, { muted: true })
    const response = await chrome.runtime.sendMessage(id)
    return {
      rejected,
      pinned: before.pinned,
      activeWins: activeWins.active,
      muted: omitted.mutedInfo?.muted,
      target: omitted.id,
      response,
    }
  }, other)
  expect(result).toEqual({
    rejected: [true, true, true, true, true, true],
    pinned: false,
    activeWins: false,
    muted: true,
    target: current,
    response: [true, false],
  })
  await d.ready('Italian Gardens')
  const selected = await panel.evaluate(
    (id) => chrome.tabs.update(id, { active: true, selected: false }),
    current,
  )
  expect(selected).toMatchObject({ id: current, active: true })
  await d.ready('Hotel de Russie')
})

test('tabs.move uses each preceding index and returns the position after each individual move', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const ids = await options.evaluate(async (url) => {
    const [a] = await chrome.tabs.query({ active: true })
    const t = [a.id!]
    for (let i = 1; i < 6; i++)
      t.push((await chrome.tabs.create({ url: url + 'next?i=' + i, index: i, active: false })).id!)
    const changes: unknown[] = []
    chrome.tabs.onMoved.addListener((id, info) => changes.push([id, info.fromIndex, info.toIndex]))
    Object.assign(globalThis, { changes })
    return t
  }, d.url)
  const [a, b, c, fourth, e, f] = ids
  const order = () => options.evaluate(async () => (await chrome.tabs.query({})).map(({ id }) => id))
  const moves = () => options.evaluate(() => Reflect.get(globalThis, 'changes'))
  await d.guest("document.querySelector('input').value='keep my work'")
  const pair = await options.evaluate(
    async (pair) => (await chrome.tabs.move(pair, { index: 2 })).map((t) => [t.id, t.index]),
    [a, b],
  )
  expect(pair).toEqual([
    [a, 2],
    [b, 3],
  ])
  expect(await order()).toEqual([c, a, fourth, b, e, f])
  await expect.poll(moves).toEqual([
    [a, 0, 2],
    [b, 0, 3],
  ])
  expect(await d.guest("document.querySelector('input').value")).toBe('keep my work')
  await d.page.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(order).toEqual(ids)
  const tail = await options.evaluate(
    async (pair) => (await chrome.tabs.move(pair, { index: -1 })).map((t) => [t.id, t.index]),
    [a, c],
  )
  expect(tail).toEqual([
    [a, 5],
    [c, 5],
  ])
  expect(await order()).toEqual([b, fourth, e, f, a, c])
  const single = await options.evaluate(async (id) => {
    const t = (await chrome.tabs.move([id], { index: 0 })) as chrome.tabs.Tab | chrome.tabs.Tab[]
    return Array.isArray(t) ? 'array' : [t.id, t.index]
  }, a)
  expect(single).toEqual([a, 0])
  const twice = await options.evaluate(
    async (id) => (await chrome.tabs.move([id, id], { index: 3 })).map((t) => [t.id, t.index]),
    a,
  )
  expect(twice).toEqual([
    [a, 3],
    [a, 4],
  ])
  expect(await order()).toEqual([b, fourth, e, f, a, c])
})

test('tabs.move joins a group between its members and leaves it again without closing the active document', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  const [a, b, c, r, e, g] = await options.evaluate(async (url) => {
    const [first] = await chrome.tabs.query({ active: true })
    const t = [first.id!]
    for (let i = 1; i < 5; i++)
      t.push((await chrome.tabs.create({ url: url + 'next?i=' + i, index: i, active: false })).id!)
    const group = await chrome.tabs.group({ tabIds: t.slice(1, 4) })
    await chrome.tabGroups.update(group, { title: 'Places', color: 'pink' })
    const changes: unknown[] = []
    chrome.tabs.onUpdated.addListener((id, { groupId }) => {
      if (groupId !== undefined) changes.push([id, groupId])
    })
    Object.assign(globalThis, { changes })
    return [...t, group]
  }, d.url)
  const order = () =>
    options.evaluate(async () => (await chrome.tabs.query({})).map(({ id, groupId }) => [id, groupId]))
  const moves = () => options.evaluate(() => Reflect.get(globalThis, 'changes'))
  const move = (id: number, index: number) =>
    options.evaluate(
      async ({ id, index }) => {
        const t = await chrome.tabs.move(id, { index })
        return [t.id, t.index, t.groupId]
      },
      { id, index },
    )
  await d.guest("document.querySelector('input').value='keep this too'")
  expect(await move(a, 2)).toEqual([a, 2, g])
  expect(await order()).toEqual([
    [b, g],
    [c, g],
    [a, g],
    [r, g],
    [e, -1],
  ])
  await expect.poll(moves).toEqual([[a, g]])
  expect(await move(a, 0)).toEqual([a, 0, g])
  expect(await move(a, -1)).toEqual([a, 4, -1])
  expect(await order()).toEqual([
    [b, g],
    [c, g],
    [r, g],
    [e, -1],
    [a, -1],
  ])
  await expect.poll(moves).toEqual([
    [a, g],
    [a, -1],
  ])
  expect(await d.guest("document.querySelector('input').value")).toBe('keep this too')
})

test('tabs.move reports group changes at each destination before its movement event', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  const { ids, group } = await options.evaluate(async (url) => {
    const [first] = await chrome.tabs.query({ active: true })
    const ids = [first.id!]
    for (let i = 1; i < 6; i++)
      ids.push((await chrome.tabs.create({ url: url + 'next?i=' + i, index: i, active: false })).id!)
    const group = await chrome.tabs.group({ tabIds: ids.slice(1, 4) })
    const events: unknown[] = []
    chrome.tabs.onUpdated.addListener((id, changes, t) => {
      if (changes.groupId !== undefined) events.push(['group', id, changes.groupId, t.groupId, t.index])
    })
    chrome.tabs.onMoved.addListener((id, info) =>
      events.push(['move', id, info.fromIndex, info.toIndex]),
    )
    Object.assign(globalThis, { events })
    return { ids, group }
  }, d.url)
  const [a, b, c, r, e, f] = ids
  const events = () => options.evaluate(() => Reflect.get(globalThis, 'events'))
  const move = (ids: number[], index: number) =>
    options.evaluate(
      async ({ ids, index }) =>
        (await chrome.tabs.move(ids, { index })).map((t) => [t.id, t.index, t.groupId]),
      { ids, index },
    )
  expect(await move([e, f], 2)).toEqual([
    [e, 2, group],
    [f, 3, group],
  ])
  await expect.poll(events).toEqual([
    ['group', e, group, group, 2],
    ['move', e, 4, 2],
    ['group', f, group, group, 3],
    ['move', f, 5, 3],
  ])
  await options.evaluate(() => {
    Reflect.get(globalThis, 'events').length = 0
  })
  expect(await move([c, r], 0)).toEqual([
    [c, 0, -1],
    [r, 1, -1],
  ])
  await expect.poll(events).toEqual([
    ['group', c, -1, -1, 0],
    ['move', c, 4, 0],
    ['group', r, -1, -1, 1],
    ['move', r, 5, 1],
  ])
  expect(
    await options.evaluate(async () => (await chrome.tabs.query({})).map((t) => [t.id, t.groupId])),
  ).toEqual([
    [c, -1],
    [r, -1],
    [a, -1],
    [b, group],
    [e, group],
    [f, group],
  ])
})
