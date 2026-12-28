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
