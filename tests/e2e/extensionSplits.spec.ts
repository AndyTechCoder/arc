import type { Page } from 'playwright'
import { test, expect } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

type SplitTab = chrome.tabs.Tab & { splitViewId: number }
type SplitWindow = Window & { changes: [number, number, number][] }
async function tabs(panel: Page, splitViewId?: number) {
  return panel.evaluate(
    async (id) =>
      (await chrome.tabs.query(
        (id === undefined ? {} : { splitViewId: id }) as chrome.tabs.QueryInfo,
      )) as SplitTab[],
    splitViewId,
  )
}
async function watch(panel: Page) {
  await panel.evaluate(() => {
    const changes: [number, number, number][] = []
    ;(window as unknown as SplitWindow).changes = changes
    chrome.tabs.onUpdated.addListener((id, change, tab) => {
      if ('splitViewId' in change)
        changes.push([id, Number(change.splitViewId), (tab as SplitTab).splitViewId])
    })
  })
  return () => panel.evaluate(() => (window as unknown as SplitWindow).changes)
}

test('live tab queries follow Split View IDs through a keyboard split and separation', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [before] = await tabs(panel)
  expect(before).toMatchObject({ active: true, splitViewId: -1 })
  expect(
    await panel.evaluate(
      () => (chrome.tabs as typeof chrome.tabs & { SPLIT_VIEW_ID_NONE: number }).SPLIT_VIEW_ID_NONE,
    ),
  ).toBe(-1)
  const changes = await watch(panel)
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value='Leave me here'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = await tabs(panel)
  expect(split).toHaveLength(2)
  const id = split[0].splitViewId
  expect(id).toBeGreaterThanOrEqual(0)
  expect(split[1].splitViewId).toBe(id)
  expect((await tabs(panel, id)).map((t) => t.id)).toEqual(split.map((t) => t.id))
  expect(await tabs(panel, -1)).toEqual([])
  expect(await tabs(panel, id + 1)).toEqual([])
  await expect.poll(changes).toContainEqual([before.id, id, id])
  await d.page.evaluate(() => window.arc.request('command', { id: 'unsplit' }))
  await expect.poll(async () => (await tabs(panel, -1)).map((t) => t.id)).toEqual(split.map((t) => t.id))
  expect(await tabs(panel, id)).toEqual([])
  await expect.poll(changes).toContainEqual([before.id, -1, -1])
  for (const tab of split)
    expect((await changes()).filter(([k, n]) => k === tab.id && n === -1)).toHaveLength(1)
  await panel.evaluate((id) => chrome.tabs.update(id!, { active: true }), before.id)
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Leave me here')
})

test('lastAccessed records real activation and stays still during background edits and repeated queries', async ({
  desktop: d,
}) => {
  const start = Date.now()
  const panel = await notebook(d)
  const [before] = await tabs(panel)
  expect(before.lastAccessed).toBeGreaterThanOrEqual(start)
  const next = await panel.evaluate((url) => chrome.tabs.create({ url, active: false }), d.url + 'next')
  await expect
    .poll(async () => (await tabs(panel)).find((t) => t.id === next.id)?.title)
    .toBe('Italian Gardens')
  const read = (id: number) => panel.evaluate((id) => chrome.tabs.get(id), id)
  const previous = await read(next.id!)
  expect(previous.lastAccessed).toBeGreaterThanOrEqual(start)
  await panel.evaluate((id) => chrome.tabs.update(id!, { muted: true }), next.id)
  expect((await read(next.id!)).lastAccessed).toBe(previous.lastAccessed)
  expect((await read(before.id!)).lastAccessed).toBe(before.lastAccessed)
  await panel.evaluate((id) => chrome.tabs.update(id!, { active: true }), next.id)
  await d.ready('Italian Gardens')
  await expect
    .poll(async () => (await read(next.id!)).lastAccessed)
    .toBeGreaterThan(previous.lastAccessed!)
  const activated = (await read(next.id!)).lastAccessed
  await panel.evaluate((id) => chrome.tabs.update(id!, { active: true }), before.id)
  await d.ready('Hotel de Russie')
  expect((await read(before.id!)).lastAccessed).toBeGreaterThan(before.lastAccessed!)
  expect((await read(next.id!)).lastAccessed).toBe(activated)
})

interface SplitMethods {
  createSplit(ids: number[], cb?: (id?: number) => void): Promise<number>
  unsplit(id: number, cb?: () => void): Promise<void>
}

test('a worker pairs tabs in strip order, retaining the selected pane and live form after separation', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((message,_,reply)=>{
    if (message.ids) chrome.tabs.createSplit(message.ids, id => reply({id,error:chrome.runtime.lastError?.message}))
    else chrome.tabs.unsplit(message.split).then(()=>reply(true),()=>reply(false))
    return true
  })`,
  )
  await d.guest("document.querySelector('input').value='an unsent note'")
  await focusNativeWindow(d, d.page)
  await d.page.evaluate(() => window.arc.request('command', { id: 'rename' }))
  const rename = d.page.getByLabel('Tab name', { exact: true })
  await rename.fill('Our reservation')
  await rename.press('Enter')
  await expect(d.page.locator('.side-row.current')).toContainText('Our reservation')
  const [hotel] = await tabs(panel)
  const gardens = await panel.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'next',
  )
  const ids = (await tabs(panel)).map((t) => t.id)
  expect(ids).toEqual([gardens.id, hotel.id])
  const changes = await watch(panel)
  const split = await panel.evaluate(
    (ids) => chrome.runtime.sendMessage({ ids }),
    [hotel.id, gardens.id],
  )
  expect(split.error).toBeUndefined()
  expect(split.id).toBeGreaterThanOrEqual(0)
  await expect(d.page.locator('.side-row.current .pane-chip').last()).toContainText('Our reservation')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  await d.ready('Hotel de Russie')
  expect((await tabs(panel, split.id)).map((t) => [t.id, t.active, t.highlighted])).toEqual([
    [gardens.id, false, true],
    [hotel.id, true, true],
  ])
  await expect.poll(changes).toHaveLength(2)
  expect(await panel.evaluate((split) => chrome.runtime.sendMessage({ split }), split.id)).toBe(true)
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(1)
  await d.ready('Hotel de Russie')
  expect((await tabs(panel, -1)).map((t) => [t.id, t.active])).toEqual([
    [gardens.id, false],
    [hotel.id, true],
  ])
  expect(await d.guest("document.querySelector('input').value")).toBe('an unsent note')
  await expect(d.page.locator('.side-row.current')).toContainText('Our reservation')
  expect((await tabs(panel)).find((t) => t.id === hotel.id)?.title).toBe('Hotel de Russie')
  expect(await panel.evaluate((split) => chrome.runtime.sendMessage({ split }), split.id)).toBe(false)
  const again = await panel.evaluate((ids) => chrome.runtime.sendMessage({ ids }), ids)
  expect(again.id).toBeGreaterThanOrEqual(0)
  expect(again.id).not.toBe(split.id)
  expect(await panel.evaluate((split) => chrome.runtime.sendMessage({ split }), split.id)).toBe(false)
  expect((await tabs(panel, again.id)).map((t) => t.id)).toEqual(ids)
})

test('queued background pairs keep the current tab and reject invalid or conflicting requests without losing a page', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [hotel] = await tabs(panel)
  await panel.evaluate(async (url) => {
    await chrome.tabs.create({ url: url + 'next', active: false })
    await chrome.tabs.create({ url: url + 'postcard', active: false })
  }, d.url)
  const ids = (await tabs(panel)).map((t) => t.id!)
  const [a, b, c] = ids
  expect(c).toBe(hotel.id)
  const results = await panel.evaluate(async ([a, b, c]) => {
    const api = chrome.tabs as unknown as SplitMethods
    const requests = [[a], [b, b], [a, b, c], [c, -1], [a, c], [b, a], [b, c], [b, a]]
    const edits = await Promise.allSettled(requests.map((ids) => api.createSplit(ids)))
    return edits.map((r) => (r.status === 'fulfilled' ? r.value : 'rejected'))
  }, ids)
  expect(results).toEqual([
    'rejected',
    'rejected',
    'rejected',
    'rejected',
    'rejected',
    expect.any(Number),
    'rejected',
    'rejected',
  ])
  expect((await tabs(panel, +results[5])).map((t) => t.id)).toEqual([a, b])
  expect((await tabs(panel, -1)).map((t) => [t.id, t.active])).toEqual([[c, true]])
  await d.ready('Hotel de Russie')
  expect(
    await panel.evaluate(
      (id) =>
        new Promise((resolve) =>
          (chrome.tabs as unknown as SplitMethods).unsplit(id, () => resolve(!chrome.runtime.lastError)),
        ),
      +results[5],
    ),
  ).toBe(true)
  // All three original pages must survive the overlapping commands and
  // finish in the correct slots. An ID alone could still be a blank tab.
  await expect
    .poll(async () => (await tabs(panel, -1)).map((t) => [t.id, t.status, t.title, t.active]))
    .toEqual([
      [a, 'complete', 'A postcard from Rome', false],
      [b, 'complete', 'Italian Gardens', false],
      [c, 'complete', 'Hotel de Russie', true],
    ])
  await d.ready('Hotel de Russie')
})

type SplitCreate = chrome.tabs.CreateProperties & { splitWithTabId: number }

test('a new split pane respects the requested side and can keep the existing pane active', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [hotel] = await tabs(panel)
  const changes = await watch(panel)
  await d.guest("document.querySelector('input').value='Keep my place'")
  const create = (options: SplitCreate) =>
    panel.evaluate(async (options) => (await chrome.tabs.create(options)) as SplitTab, options)
  const partner = hotel.id!
  const before = await create({
    url: d.url + 'next',
    active: false,
    index: hotel.index,
    splitWithTabId: partner,
  })
  expect(before).toMatchObject({ index: 0, active: false, pinned: false })
  expect(before.splitViewId).toBeGreaterThanOrEqual(0)
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  await d.ready('Hotel de Russie')
  await expect.poll(changes).toContainEqual([partner, before.splitViewId, before.splitViewId])
  expect((await tabs(panel, before.splitViewId)).map((t) => [t.id, t.active])).toEqual([
    [before.id, false],
    [partner, true],
  ])
  await panel.evaluate((id) => (chrome.tabs as unknown as SplitMethods).unsplit(id), before.splitViewId)
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep my place')
  const after = await create({ url: d.url + 'postcard', splitWithTabId: partner })
  await d.ready('A postcard from Rome')
  expect(after.splitViewId).toBeGreaterThanOrEqual(0)
  expect(after.splitViewId).not.toBe(before.splitViewId)
  expect((await tabs(panel, after.splitViewId)).map((t) => [t.id, t.active])).toEqual([
    [partner, false],
    [after.id, true],
  ])
  expect((await tabs(panel, -1)).map((t) => t.id)).toEqual([before.id])
})

test('split creation rejects conflicting pins, other windows, bad indices and occupied targets without creating a loose tab', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [hotel] = await tabs(panel)
  const pin = await panel.evaluate(
    (url) => chrome.tabs.create({ url, pinned: true, active: false }),
    d.url + 'next',
  )
  const result = await panel.evaluate(async (pin) => {
    const base: SplitCreate = { splitWithTabId: pin.id!, active: false }
    const invalid = [
      { index: pin.index + 2 },
      { index: -1 },
      { windowId: 0 },
      { windowId: pin.windowId + 200 },
      { pinned: false },
      { splitWithTabId: -1 },
      { splitWithTabId: pin.id! + 1000 },
    ]
    const attempts = await Promise.allSettled(
      invalid.map((change) => chrome.tabs.create({ ...base, ...change })),
    )
    const created = (await chrome.tabs.create({ ...base, index: pin.index + 1 })) as SplitTab
    const err = await new Promise((resolve) =>
      chrome.tabs.create(base, () => resolve(chrome.runtime.lastError?.message)),
    )
    return { results: attempts.map((v) => v.status), created, err }
  }, pin)
  expect(result.results).toEqual(Array(7).fill('rejected'))
  expect(result.err).toBeTruthy()
  expect(result.created).toMatchObject({ pinned: true, active: false, index: pin.index + 1 })
  expect(result.created.splitViewId).toBeGreaterThanOrEqual(0)
  expect((await tabs(panel)).map((t) => t.id)).toEqual([pin.id, result.created.id, hotel.id])
  expect((await tabs(panel, -1)).map((t) => [t.id, t.active])).toEqual([[hotel.id, true]])
  await d.ready('Hotel de Russie')
})

test('unpairing a three-pane Arc row, undoing and redoing keeps every tab ID, page state and selection', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value='unfinished'")
  let first = -1
  for (const [path, title] of [
    ['next', 'Italian Gardens'],
    ['elsewhere', 'Around Rome'],
  ]) {
    await d.guestKey('=', ['control', 'shift'])
    await d.enter(d.url + path)
    await d.ready(title)
    const [tab] = await tabs(panel)
    if (first === -1) first = tab.splitViewId
    expect(tab.splitViewId).toBe(first)
  }
  expect(first).toBeGreaterThanOrEqual(0)
  const before = await tabs(panel, first)
  expect(before).toHaveLength(3)
  await d.guest("window.scratch='right pane'")
  const state = async () => (await tabs(panel)).map((t) => [t.id, t.active])
  const same = before.map((t) => [t.id, t.active])
  const independent = async () => {
    await expect.poll(async () => (await tabs(panel, -1)).length).toBe(3)
    await expect.poll(state).toEqual(same)
    await d.ready('Around Rome')
    expect(await d.guest('window.scratch')).toBe('right pane')
  }
  await panel.evaluate((id) => (chrome.tabs as unknown as SplitMethods).unsplit(id), first)
  await independent()
  await d.page.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(3)
  await expect.poll(state).toEqual(same)
  const [restored] = await tabs(panel)
  expect(restored.splitViewId).toBeGreaterThanOrEqual(0)
  expect(restored.splitViewId).not.toBe(first)
  expect((await tabs(panel, restored.splitViewId)).map((t) => t.id)).toEqual(before.map((t) => t.id))
  await d.page.evaluate(() => window.arc.request('command', { id: 'redo' }))
  await independent()
  const hotel = before.find((t) => t.title === 'Hotel de Russie')!
  await panel.evaluate((id) => chrome.tabs.update(id!, { active: true }), hotel.id)
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('unfinished')
})

test('split operations respect a worker’s target window and never borrow a page from a neighbor', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [hotel] = await tabs(panel)
  const other = await panel.evaluate(
    (url) => chrome.windows.create({ url, focused: false }),
    d.url + 'next',
  )
  const [garden] = await panel.evaluate((id) => chrome.tabs.query({ windowId: id }), other!.id)
  const outcome = await panel.evaluate(
    async ([a, b]) => {
      const api = chrome.tabs as unknown as SplitMethods
      const details: SplitCreate = { windowId: b.windowId, splitWithTabId: a.id!, active: false }
      const result = await Promise.allSettled([
        api.createSplit([a.id!, b.id!]),
        chrome.tabs.create(details),
      ])
      const correct: SplitCreate = { ...details, splitWithTabId: b.id! }
      const valid = (await chrome.tabs.create(correct)) as SplitTab
      return { results: result.map((r) => r.status), valid }
    },
    [hotel, garden],
  )
  expect(outcome.results).toEqual(['rejected', 'rejected'])
  expect(outcome.valid.windowId).toBe(garden.windowId)
  expect(outcome.valid.splitViewId).toBeGreaterThanOrEqual(0)
  expect((await tabs(panel, outcome.valid.splitViewId)).map((t) => t.id)).toEqual([
    garden.id,
    outcome.valid.id,
  ])
  expect((await tabs(panel, -1)).map((t) => t.id)).toEqual([hotel.id])
  await d.ready('Hotel de Russie')
})
