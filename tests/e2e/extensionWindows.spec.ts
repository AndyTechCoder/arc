import { test, expect } from './browser'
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
