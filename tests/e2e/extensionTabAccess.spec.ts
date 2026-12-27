import { test, expect } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { installNotebook, notebook } from './notebook'

test('an extension without page access sees tab IDs and selection but cannot match page details', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, [])
  const first = await panel.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  expect(first).toMatchObject({ active: true, id: expect.any(Number) })
  const check = (tab: object) => {
    for (const key of ['url', 'pendingUrl', 'title', 'favIconUrl']) expect(tab).not.toHaveProperty(key)
  }
  check(first)
  const filters = () =>
    panel.evaluate(async () => [
      (await chrome.tabs.query({ title: '*Russie*' })).length,
      (await chrome.tabs.query({ url: 'http://127.0.0.1/*' })).length,
    ])
  expect(await filters()).toEqual([0, 0])
  await panel.evaluate(() => {
    const log: object[] = []
    const record = (info: object) => {
      log.push(info)
      document.body.dataset.events = JSON.stringify(log)
    }
    chrome.tabs.onCreated.addListener((tab) => record(tab))
    chrome.tabs.onUpdated.addListener((_id, change, tab) => {
      record(change)
      record(tab)
    })
  })
  const second = await panel.evaluate((url) => chrome.tabs.create({ url }), d.url + 'next')
  check(second)
  await d.ready('Italian Gardens')
  const events = () => panel.evaluate(() => JSON.parse(document.body.dataset.events ?? '[]') as object[])
  await expect.poll(events).toContainEqual(expect.objectContaining({ status: 'complete' }))
  expect((await events()).some((row) => 'id' in row && row.id === second.id)).toBe(true)
  for (const event of await events()) check(event)
  check(await panel.evaluate((id) => chrome.tabs.get(id!), second.id))
  check(await panel.evaluate((id) => chrome.tabs.update(id!, { muted: true }), second.id))
  const windows = await panel.evaluate(() => chrome.windows.getAll({ populate: true }))
  expect(windows).toHaveLength(1)
  expect(windows[0].tabs).toHaveLength(2)
  for (const tab of windows[0].tabs!) check(tab)
  expect(await filters()).toEqual([0, 0])
})

test('an activeTab gesture covers one tab until it changes origins, even after navigating back', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus'])
  const first = await panel.evaluate(async () => {
    chrome.contextMenus.create({ id: 'read', title: 'Read this tab', contexts: ['link'] })
    return (await chrome.tabs.query({ active: true }))[0]
  })
  expect(first.url).toBeUndefined()
  const second = await panel.evaluate(
    (url) => chrome.tabs.create({ url, active: false }),
    d.url + 'next',
  )
  const details = () =>
    panel.evaluate(async () =>
      (await chrome.tabs.query({})).filter((t) => t.url).map((t) => [t.id, t.url]),
    )
  expect(await details()).toEqual([])
  await focusNativeWindow(d, d.page)
  await pick(d, () => d.guestClick('#link', [], undefined, 'right'), ['Read this tab'])
  await expect.poll(details).toEqual([[first.id, d.url]])
  expect(await panel.evaluate((id) => chrome.tabs.get(id!), second.id)).not.toHaveProperty('title')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect.poll(details).toEqual([[first.id, d.url + 'next']])
  const other = d.url.replace('127.0.0.1', 'localhost') + 'elsewhere'
  await panel.evaluate(({ id, url }) => chrome.tabs.update(id!, { url }), { id: first.id, url: other })
  await d.ready('Around Rome')
  await expect.poll(details).toEqual([])
  await d.guest('history.back()')
  await d.ready('Italian Gardens')
  expect(await details()).toEqual([])
})

test('host permission filters snapshots and events per extension without changing the shared cache', async ({
  desktop: d,
}) => {
  const all = await notebook(d)
  const limited = await installNotebook(d, {
    name: 'Site Notebook',
    search: [],
    hosts: ['http://127.0.0.1/*'],
  })
  for (const panel of [limited, all])
    await panel.evaluate(() => {
      const seen: string[] = []
      chrome.tabs.onUpdated.addListener((_id, change, tab) => {
        for (const row of [tab, change]) if (row.url) seen.push(row.url)
        document.body.dataset.seen = JSON.stringify(seen)
      })
    })
  const urls = (panel: typeof all) =>
    panel.evaluate(async () => (await chrome.tabs.query({})).map(({ url }) => url ?? null))
  const seen = (panel: typeof all) =>
    panel.evaluate(() => JSON.parse(document.body.dataset.seen ?? '[]'))
  expect(await urls(limited)).toEqual([d.url])
  const other = d.url.replace('127.0.0.1', 'localhost') + 'elsewhere'
  const next = await all.evaluate((url) => chrome.tabs.create({ url }), other)
  await d.ready('Around Rome')
  await expect.poll(() => seen(all)).toContain(other)
  expect(await seen(limited)).not.toContain(other)
  expect(await urls(limited)).toEqual([null, d.url])
  expect(await urls(all)).toEqual([other, d.url])
  const own = d.url + 'next'
  await all.evaluate(({ id, url }) => chrome.tabs.update(id!, { url }), { id: next.id, url: own })
  await d.ready('Italian Gardens')
  await expect.poll(() => seen(limited)).toContain(own)
  expect(await seen(limited)).not.toContain(other)
  expect(await urls(limited)).toEqual([own, d.url])
  expect(await urls(all)).toEqual([own, d.url])
})

test('Viewing source revokes activeTab even at the same address', async ({ desktop: d }) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus'])
  const id = await panel.evaluate(async () => {
    chrome.contextMenus.create({ id: 'read', title: 'Read this tab', contexts: ['link'] })
    return (await chrome.tabs.query({ active: true }))[0].id!
  })
  const current = () => panel.evaluate((id) => chrome.tabs.get(id), id)
  await focusNativeWindow(d, d.page)
  await pick(d, () => d.guestClick('#link', [], undefined, 'right'), ['Read this tab'])
  await expect.poll(current).toMatchObject({ url: d.url })
  await d.page.locator('.address-body').click()
  await d.enter('view-source:' + d.url)
  await expect
    .poll(() => d.guest<string>('document.body.innerText').catch(() => ''))
    .toContain('<title>Hotel de Russie</title>')
  expect(await current()).not.toHaveProperty('url')
  await d.page.locator('.address-body').click()
  await d.enter(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await current()).not.toHaveProperty('url')
})
