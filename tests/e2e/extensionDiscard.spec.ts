import { test, expect, type Desktop } from './browser'
import { notebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'

async function watchRequests(d: Desktop, tabId: number) {
  await d.app.evaluate(({ webContents }, id) => {
    const requests: string[] = []
    const guest = webContents.fromId(id)!
    Reflect.set(guest, 'requests', requests)
    guest.on('did-start-navigation', (details) => {
      if (details.isMainFrame) requests.push(details.url)
    })
  }, tabId)
  return () =>
    d.app.evaluate(({ webContents }, id) => Reflect.get(webContents.fromId(id)!, 'requests'), tabId)
}

test('discard replaces a background tab with an unloaded slot and wakes it with its own Back list', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await d.guest('document.getElementById("link").click()')
  await d.ready('Italian Gardens')
  const current = await panel.evaluate(
    (url) => chrome.tabs.create({ url, active: true }),
    d.url + 'content-sample',
  )
  await d.ready('Document rules')
  const before = await panel.evaluate((id) => chrome.tabs.get(id), first.id!)
  expect(before).toMatchObject({ active: false, title: 'Italian Gardens', url: d.url + 'next' })
  const after = await panel.evaluate(async (id) => {
    const changes: unknown[] = []
    Object.assign(globalThis, { changes })
    chrome.tabs.onCreated.addListener((tab) => changes.push(['create', tab.id]))
    chrome.tabs.onRemoved.addListener((id) => changes.push(['remove', id]))
    chrome.tabs.onReplaced.addListener((next, old) => changes.push(['replace', next, old]))
    chrome.tabs.onUpdated.addListener((id, change, tab) => {
      if (change.discarded !== undefined)
        changes.push(['discard', id, change.discarded, tab.discarded, tab.status])
    })
    return await chrome.tabs.discard(id)
  }, first.id!)
  const id = after.id!
  expect(id).toBeGreaterThan(0)
  expect(id).not.toBe(first.id)
  expect(after).toMatchObject({
    active: false,
    discarded: true,
    frozen: false,
    status: 'unloaded',
    title: before.title,
    url: before.url,
    index: before.index,
    windowId: before.windowId,
    groupId: before.groupId,
    pinned: before.pinned,
  })
  const changes = () => panel.evaluate(() => Reflect.get(globalThis, 'changes'))
  const expected = [
    ['replace', id, first.id],
    ['discard', id, true, true, 'unloaded'],
  ]
  await expect.poll(changes).toEqual(expected)
  const snapshot = () =>
    panel.evaluate(async () => ({
      asleep: (await chrome.tabs.query({ discarded: true })).map((t) => t.id),
      active: (await chrome.tabs.query({ active: true })).map((t) => t.id),
      unloaded: (
        await chrome.tabs.query({ status: 'unloaded' } as unknown as chrome.tabs.QueryInfo)
      ).map((t) => t.id),
    }))
  expect(await snapshot()).toEqual({ asleep: [id], active: [current.id], unloaded: [id] })
  await expect(panel.evaluate((id) => chrome.tabs.get(id), first.id!)).rejects.toThrow('No tab with id')
  await expect(panel.evaluate((id) => chrome.tabs.discard(id), id)).rejects.toThrow('Cannot discard tab')
  expect(
    await d.app.evaluate(
      ({ webContents }, { old, id }) => {
        const next = webContents.fromId(id)
        return [!!webContents.fromId(old), !!next, next?.getURL(), next?.isLoadingMainFrame()]
      },
      { old: first.id!, id },
    ),
  ).toEqual([false, true, '', false])
  await d.ready('Document rules')
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), id)
  await d.ready('Italian Gardens')
  await expect.poll(snapshot).toEqual({ asleep: [], active: [id], unloaded: [] })
  await expect.poll(changes).toEqual([...expected, ['discard', id, false, false, expect.any(String)]])
  await panel.evaluate((id) => chrome.tabs.goBack(id), id)
  await d.ready('Hotel de Russie')
})

test('discard leaves a visible page, a user edit and a tab protected from automatic discard alone', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const discard = (id?: number) => panel.evaluate(async (id) => chrome.tabs.discard(id), id)
  await expect(discard(first.id)).rejects.toThrow('Cannot discard tab')
  await expect(discard(0x7fffffff)).rejects.toThrow('No tab with id')
  await d.guest('document.querySelector("input").select()')
  await d.app.evaluate(
    ({ webContents }, id) => webContents.fromId(id)!.insertText('still editing'),
    first.id!,
  )
  expect(await d.guest('document.querySelector("input").value')).toBe('still editing')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('protectedTabs', 'otherWindows')))
    .toHaveLength(1)
  const second = await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(discard(first.id)).rejects.toThrow('Cannot discard tab')
  await expect(discard()).rejects.toThrow('Cannot find a tab to discard')
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('still editing')
  await panel.evaluate((id) => chrome.tabs.update(id, { autoDiscardable: false }), second.id!)
  await expect(discard()).rejects.toThrow('Cannot find a tab to discard')
  const explicit = await discard(second.id)
  expect(explicit).toMatchObject({ discarded: true, autoDiscardable: false })
  await panel.evaluate((id) => chrome.tabs.reload(id), explicit.id!)
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), explicit.id!))
    .toMatchObject({
      active: false,
      discarded: false,
      status: 'complete',
      autoDiscardable: false,
      url: d.url + 'next',
    })
})

test('discard from a worker reports replacement without revealing the page and a sidebar click wakes the same ID', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((id, _, reply)=>{
   function answer(...result){reply({result,error:chrome.runtime.lastError?.message})}
   if(id === 'oldest') chrome.tabs.discard(answer)
   else chrome.tabs.discard(id,answer)
   return true
 })`,
    [],
  )
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const next = await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  const message = (id: number | string) => panel.evaluate((id) => chrome.runtime.sendMessage(id), id)
  const changed = await message('oldest')
  expect(changed.error).toBeUndefined()
  const [slot] = changed.result
  expect(slot).toMatchObject({ discarded: true, status: 'unloaded', active: false, index: 1 })
  for (const key of ['url', 'pendingUrl', 'title', 'favIconUrl']) expect(slot).not.toHaveProperty(key)
  expect(await message(first.id!)).toEqual({ result: [], error: 'No tab with id: ' + first.id + '.' })
  expect(await message(slot.id)).toEqual({
    result: [],
    error: 'Cannot discard tab with id: ' + slot.id + '.',
  })
  const tab = d.page.locator('.today .side-row').filter({ hasText: 'Hotel de Russie' })
  await expect(tab).toHaveCount(1)
  await d.open('arc://settings/performance')
  await d.page.locator('.web-settings').getByRole('switch', { name: 'Inactive tabs appearance' }).click()
  const marker = tab.locator('.inactive-site-icon')
  await expect(marker).toBeVisible()
  await tab.click()
  await d.ready('Hotel de Russie')
  await expect(marker).toHaveCount(0)
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), slot.id))
    .toMatchObject({ id: slot.id, active: true, discarded: false, status: 'complete' })
  expect((await panel.evaluate((id) => chrome.tabs.get(id), next.id!)).active).toBe(false)
})

test('discard keeps a media tab playing, skips visible split neighbors and considers only idle tabs', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await d.page.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter(d.url + 'music')
  await d.ready('Night Train')
  const [music] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await expect(panel.evaluate((id) => chrome.tabs.discard(id), first.id!)).rejects.toThrow(
    'Cannot discard tab',
  )
  await d.guest("document.querySelector('audio').play().then(()=>true)")
  await expect(d.page.locator('.split-tab.current .tab-speaker')).toBeVisible()
  await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(panel.evaluate((id) => chrome.tabs.discard(id), music.id!)).rejects.toThrow(
    'Cannot discard tab',
  )
  await expect(panel.evaluate(() => chrome.tabs.discard())).rejects.toThrow(
    'Cannot find a tab to discard',
  )
  expect(
    await d.app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id)?.executeJavaScript('document.querySelector("audio").paused'),
      music.id!,
    ),
  ).toBe(false)
})

test('a discarded pin retains its mute setting and a new destination never requests the prior URL', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await panel.evaluate((id) => chrome.tabs.update(id, { pinned: true, muted: true }), first.id!)
  await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  const slot = await panel.evaluate((id) => chrome.tabs.discard(id), first.id!)
  expect(slot).toMatchObject({ discarded: true, pinned: true, mutedInfo: { muted: true } })
  const requests = await watchRequests(d, slot.id!)
  await panel.evaluate(({ id, url }) => chrome.tabs.update(id, { url, active: false }), {
    id: slot.id!,
    url: d.url + 'content-sample',
  })
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), slot.id!))
    .toMatchObject({
      active: false,
      discarded: false,
      status: 'complete',
      title: 'Document rules',
      mutedInfo: { muted: true },
      pinned: true,
    })
  expect(await requests()).toEqual([d.url + 'content-sample'])
  await d.ready('Italian Gardens')
})

test('discard replaces the only member of a group without dissolving it or losing the opener', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, 'groups')
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const next = await panel.evaluate(
    ({ url, openerTabId }) => chrome.tabs.create({ url, openerTabId, active: true }),
    { url: d.url + 'next', openerTabId: first.id! },
  )
  await d.ready('Italian Gardens')
  const groupId = await panel.evaluate((id) => chrome.tabs.group({ tabIds: [id] }), first.id!)
  const before = await panel.evaluate(
    (groupId) => chrome.tabGroups.update(groupId, { title: 'Weekend', color: 'pink', collapsed: true }),
    groupId,
  )
  const updated = await panel.evaluate(async (id) => {
    const log: unknown[] = []
    chrome.tabGroups.onRemoved.addListener(({ id }) => log.push(['remove', id]))
    chrome.tabGroups.onCreated.addListener(({ id }) => log.push(['create', id]))
    const tab = await chrome.tabs.discard(id)
    return { log, tab }
  }, first.id!)
  expect(updated.log).toEqual([])
  expect(updated.tab.groupId).toBe(groupId)
  expect(await panel.evaluate((groupId) => chrome.tabGroups.get(groupId), groupId)).toEqual(before)
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), next.id!))
    .toMatchObject({ openerTabId: updated.tab.id })
  await panel.evaluate((id) => chrome.tabs.remove(id), updated.tab.id!)
  await expect.poll(() => panel.evaluate(() => chrome.tabGroups.query({}))).toEqual([])
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), next.id!))
    .not.toHaveProperty('openerTabId')
})

test('an extension cannot discard another Profile’s tab or start an old page after closing the replacement', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, true)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  const other = await d.app.evaluate(
    ({ webContents }) =>
      webContents.getAllWebContents().find((w) => w.getTitle() === 'Document rules')!.id,
  )
  await d.open(d.url + '?work')
  await d.ready('A postcard from Rome')
  await expect(panel.evaluate((id) => chrome.tabs.discard(id), other)).rejects.toThrow('No tab with id')
  expect(await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.getTitle(), other)).toBe(
    'Document rules',
  )
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Italian Gardens')
  const slot = await panel.evaluate((id) => chrome.tabs.discard(id), first.id!)
  await panel.evaluate((id) => chrome.tabs.remove(id), slot.id!)
  await expect
    .poll(() => panel.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url)))
    .toEqual([d.url + 'next'])
  await expect
    .poll(() => d.app.evaluate(({ webContents }, id) => !!webContents.fromId(id), slot.id!))
    .toBe(false)
  await d.ready('Italian Gardens')
})

test('moving an unloaded page into a new window wakes that same replacement and keeps its Back entry', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moves require native views')
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await d.guest('document.getElementById("link").click()')
  await d.ready('Italian Gardens')
  await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'content-sample')
  await d.ready('Document rules')
  const slot = await panel.evaluate((id) => chrome.tabs.discard(id), first.id!)
  const opening = d.app.waitForEvent('window')
  const target = await panel.evaluate((tabId) => chrome.windows.create({ tabId }), slot.id!)
  d.page = await opening
  const get = () => panel.evaluate((id) => chrome.tabs.get(id), slot.id!)
  await expect.poll(get).toMatchObject({
    id: slot.id,
    active: true,
    windowId: target!.id,
    title: 'Italian Gardens',
    status: 'complete',
    discarded: false,
  })
  await d.ready('Italian Gardens')
  await panel.evaluate((id) => chrome.tabs.goBack(id), slot.id!)
  await d.ready('Hotel de Russie')
})

test('targeting a sleeping tab with a Profile search starts that request only', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, true)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const { id: profileId } = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, profile) => {
    session
      .fromPartition('persist:arc-' + profile)
      .protocol.handle(
        'https',
        () =>
          new Response('<title>Library results</title>', { headers: { 'Content-Type': 'text/html' } }),
      )
  }, profileId)
  await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  const target = await panel.evaluate((id) => chrome.tabs.discard(id), first.id!)
  const tabId = target.id!
  const requests = await watchRequests(d, tabId)
  await panel.evaluate((tabId) => chrome.search.query({ text: 'violet', tabId }), tabId)
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), tabId))
    .toMatchObject({
      id: tabId,
      active: false,
      title: 'Library results',
      url: expect.stringContaining('violet'),
      discarded: false,
      status: 'complete',
    })
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), tabId)
  await d.ready('Library results')
  expect(await requests()).toEqual([expect.stringContaining('violet')])
})

test('Memory Saver and extensions leave a submitted POST result in memory until a fresh GET commits', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  await d.guest(`const order=document.createElement('form')
 order.method='post'
 order.action='/submitted-form'
 document.body.append(order)
 order.submit()
 true`)
  await d.ready('Received POST')
  const protectedIds = () => d.page.evaluate(() => window.arc.request('protectedTabs', 'otherWindows'))
  await expect.poll(protectedIds).toHaveLength(1)
  const second = await panel.evaluate(
    (url) => chrome.tabs.create({ url, active: true }),
    d.url + 'content-sample',
  )
  await d.ready('Document rules')
  await expect(panel.evaluate((id) => chrome.tabs.discard(id), first.id!)).rejects.toThrow(
    'Cannot discard tab',
  )
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), first.id!)
  await d.ready('Received POST')
  await d.guest("document.getElementById('link').click()")
  await d.ready('Italian Gardens')
  await expect.poll(protectedIds).toEqual([])
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), second.id!)
  await d.ready('Document rules')
  await expect
    .poll(() => panel.evaluate((id) => chrome.tabs.get(id), first.id!))
    .toMatchObject({ active: false, status: 'complete' })
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('protectedTabs', undefined)))
    .toHaveLength(1)
  const next = await panel.evaluate((id) => chrome.tabs.discard(id), first.id!)
  expect(next).toMatchObject({ discarded: true, url: d.url + 'next' })
})

test('simultaneous discard calls replace each eligible tab at most once and keep the active page', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const [first] = await panel.evaluate(() => chrome.tabs.query({ active: true }))
  const second = await panel.evaluate((url) => chrome.tabs.create({ url, active: true }), d.url + 'next')
  await d.ready('Italian Gardens')
  const foreground = await panel.evaluate(
    (url) => chrome.tabs.create({ url, active: true }),
    d.url + 'content-sample',
  )
  await d.ready('Document rules')
  const original = [first.id!, second.id!]
  const before = await panel.evaluate(
    async (ids) => Promise.all(ids.map((id) => chrome.tabs.get(id))),
    original,
  )
  const results = await panel.evaluate(async (id) => {
    const replacements: number[][] = []
    Reflect.set(globalThis, 'replacedTabs', replacements)
    chrome.tabs.onReplaced.addListener((next, old) => replacements.push([next, old]))
    const attempts = await Promise.allSettled([chrome.tabs.discard(id), chrome.tabs.discard(id)])
    return attempts.map((t) => (t.status === 'fulfilled' ? t.value : undefined)).filter(Boolean)
  }, first.id!)
  expect(results).toHaveLength(1)
  expect(results[0]).toMatchObject({ discarded: true, url: before[0].url })
  const other = await panel.evaluate(() => chrome.tabs.discard())
  expect(other).toMatchObject({ discarded: true, url: before[1].url })
  const replacements = () => panel.evaluate(() => Reflect.get(globalThis, 'replacedTabs'))
  await expect.poll(replacements).toEqual([
    [results[0]!.id, first.id],
    [other.id, second.id],
  ])
  expect(
    await panel.evaluate(async () => (await chrome.tabs.query({ active: true })).map((tab) => tab.id)),
  ).toEqual([foreground.id])
  expect(
    await panel.evaluate(async () =>
      (await chrome.tabs.query({ discarded: true })).map((tab) => tab.id).sort(),
    ),
  ).toEqual([results[0]!.id, other.id].sort())
  await d.ready('Document rules')
})
