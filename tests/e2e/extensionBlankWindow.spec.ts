import { notebook } from './notebook'
import { test, expect } from './browser'

test('an extension can create, populate, navigate and close a normal window starting at about:blank', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const hello = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const existing = hello[0]
  const win = await panel.evaluate(() => chrome.windows.create({ type: 'normal', url: 'about:blank' }))
  expect(win.id).not.toEqual(existing.windowId)
  const windowId = win.id!
  const get = () => panel.evaluate((id) => chrome.windows.get(id, { populate: true }), windowId)
  const current = await get()
  expect(current).toMatchObject({
    id: windowId,
    type: 'normal',
    tabs: [{ url: 'about:blank', active: true, windowId }],
  })
  const initial = current.tabs![0].id!
  const second = await panel.evaluate(
    (windowId) => chrome.tabs.create({ windowId, url: 'about:blank' }),
    windowId,
  )
  expect(second).toMatchObject({ windowId, index: 0, active: true })
  const tabs = () => panel.evaluate((id) => chrome.tabs.query({ windowId: id }), windowId)
  await expect
    .poll(async () => (await tabs()).map((t) => [t.id, t.active]))
    .toEqual([
      [second.id, true],
      [initial, false],
    ])
  await panel.evaluate(([id, url]) => chrome.tabs.update(id, { url, active: true }), [
    initial,
    d.url + 'next',
  ] as const)
  await expect
    .poll(async () => (await get()).tabs?.map((t) => [t.url, t.active]))
    .toEqual([
      ['about:blank', false],
      [d.url + 'next', true],
    ])
  await panel.evaluate((id) => chrome.windows.remove(id), windowId)
  await expect
    .poll(async () => (await panel.evaluate(() => chrome.windows.getAll())).map((w) => w.id))
    .not.toContain(windowId)
  expect(await panel.evaluate((id) => chrome.tabs.get(id), existing.id!)).toMatchObject({
    windowId: existing.windowId,
    url: d.url,
  })
})
