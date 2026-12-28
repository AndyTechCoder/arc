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
  expect((await tabs(panel, -1)).map((t) => t.id)).toEqual(ids)
  await d.ready('Hotel de Russie')
})
