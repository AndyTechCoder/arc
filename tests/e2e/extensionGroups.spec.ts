import { test, expect } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

test('extension groups use real Today headers, keep indexes and events in sync, and leave the page alive', async ({
  desktop: d,
}, info) => {
  const options = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((message,sender,reply)=>{
   chrome.tabGroups.get(message.id).then(group=>reply(group),e=>reply({error:String(e)}))
   return true
 })`,
    'groups',
  )
  const [a, b, c] = await options.evaluate(async (url) => {
    const [first] = await chrome.tabs.query({ active: true })
    const second = await chrome.tabs.create({ url: url + 'next', active: false, index: 1 })
    const third = await chrome.tabs.create({ url: url + 'content-sample', active: false, index: 2 })
    const events: unknown[] = []
    Object.assign(globalThis, { events })
    for (const key of ['onCreated', 'onUpdated', 'onMoved', 'onRemoved'] as const) {
      chrome.tabGroups[key].addListener((group) =>
        events.push([key, group.id, group.title, group.collapsed]),
      )
    }
    chrome.tabs.onUpdated.addListener((id, changes) => {
      if (changes.groupId !== undefined) events.push(['tab', id, changes.groupId])
    })
    return [first.id!, second.id!, third.id!]
  }, d.url)
  await d.guest('document.querySelector("input").value="still editing"')
  const id = await options.evaluate((tabIds) => chrome.tabs.group({ tabIds }), [a, c])
  expect(id).toBeGreaterThan(0)
  const header = d.page.locator('.today-group')
  await expect(header).toHaveText('Tab Group')
  const order = () =>
    options.evaluate(async () => (await chrome.tabs.query({})).map((t) => [t.id, t.index, t.groupId]))
  expect(await order()).toEqual([
    [a, 0, id],
    [c, 1, id],
    [b, 2, -1],
  ])
  const state = await options.evaluate(async (id) => {
    const initial = await chrome.tabGroups.get(id)
    const result = await chrome.tabGroups.update(id, {
      title: 'Research',
      color: 'purple',
      collapsed: true,
    })
    const called = await new Promise((resolve) => chrome.tabGroups.get(id, resolve))
    const worker = await chrome.runtime.sendMessage({ id })
    const matches = await chrome.tabGroups.query({ title: 'R?se*', color: 'purple', collapsed: true })
    const others = await chrome.tabGroups.query({ color: 'green' })
    return {
      initial,
      result,
      called,
      worker,
      matches,
      others,
      ids: (await chrome.tabs.query({ groupId: id })).map((tab) => tab.id),
    }
  }, id)
  expect(state.initial).toMatchObject({ title: '', collapsed: false, color: 'grey' })
  expect(state.result).toMatchObject({ id, title: 'Research', color: 'purple', collapsed: true })
  expect(state.called).toEqual(state.result)
  expect(state.worker).toEqual(state.result)
  expect(state.matches).toEqual([state.result])
  expect(state.others).toEqual([])
  expect(state.ids).toEqual([a, c])
  await expect(header.getByRole('button', { name: 'Research' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await expect(d.page.locator('.today .side-row.tab')).toHaveCount(1)
  await header.getByRole('button', { name: 'Research' }).click()
  await expect
    .poll(() => options.evaluate(async (id) => (await chrome.tabGroups.get(id)).collapsed, id))
    .toBe(false)
  await expect(d.page.locator('.today .side-row.tab')).toHaveCount(3)
  await d.page.screenshot({ path: info.outputPath('extension-group.png') })
  await options.evaluate((id) => chrome.tabGroups.move(id, { index: -1 }), id)
  expect(await order()).toEqual([
    [b, 0, -1],
    [a, 1, id],
    [c, 2, id],
  ])
  expect(
    await options.evaluate(({ b, id }) => chrome.tabs.group({ tabIds: b, groupId: id }), { b, id }),
  ).toBe(id)
  expect(await order()).toEqual([
    [a, 0, id],
    [c, 1, id],
    [b, 2, id],
  ])
  await options.evaluate((c) => chrome.tabs.ungroup(c), c)
  expect(await order()).toEqual([
    [a, 0, id],
    [b, 1, id],
    [c, 2, -1],
  ])
  await options.evaluate((ids) => chrome.tabs.ungroup(ids), [a, b])
  await expect(header).toHaveCount(0)
  expect(await options.evaluate(() => chrome.tabGroups.query({}))).toEqual([])
  const gone = await options.evaluate(
    (id) =>
      new Promise((resolve) =>
        chrome.tabGroups.get(id, () => resolve(chrome.runtime.lastError?.message)),
      ),
    id,
  )
  expect(gone).toMatch(/Unknown tab group/)
  await expect
    .poll(() => options.evaluate(() => Reflect.get(globalThis, 'events')))
    .toEqual(
      expect.arrayContaining([
        ['tab', a, id],
        ['tab', b, -1],
        ['onCreated', id, '', false],
        ['onUpdated', id, 'Research', true],
        ['onUpdated', id, 'Research', false],
        ['onMoved', id, 'Research', false],
        ['onRemoved', id, 'Research', false],
      ]),
    )
  expect(await d.guest('document.querySelector("input").value')).toBe('still editing')
})

test('assigning one split pane groups its entire live row and requires no metadata permission', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value='First pane'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = await options.evaluate(() => chrome.tabs.query({}))
  expect(split).toHaveLength(2)
  expect(await options.evaluate(() => typeof chrome.tabGroups)).toBe('undefined')
  const group = await options.evaluate(
    (id) => new Promise<number>((resolve) => chrome.tabs.group({ tabIds: id }, resolve)),
    split[1].id!,
  )
  expect(group).toBeGreaterThan(0)
  expect(
    await options.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.groupId)),
  ).toEqual([group, group])
  await expect(d.page.locator('.today-group')).toHaveCount(1)
  await options.evaluate((id) => chrome.tabs.ungroup(id), split[0].id!)
  expect(
    await options.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.groupId)),
  ).toEqual([-1, -1])
  await expect(d.page.locator('.today-group')).toHaveCount(0)
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  await options.evaluate(
    (id) => chrome.tabs.update(id, { active: true }),
    split.find((t) => t.url === d.url)!.id!,
  )
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('First pane')
})

test('queued group edits reject pins, mixed windows and malformed titles, then follow a Profile in the background', async ({
  desktop: d,
}) => {
  const options = await notebook(d, true, undefined, 'groups')
  const [a, pin] = await options.evaluate(async (url) => {
    const first = (await chrome.tabs.query({ active: true }))[0]
    const pin = await chrome.tabs.create({ pinned: true, active: false, url })
    return [first.id!, pin.id!]
  }, d.url + 'next')
  const id = await options.evaluate(
    async ({ a, pin }) => {
      const bad = await chrome.tabs.group({ tabIds: [a, pin] }).then(
        () => true,
        () => false,
      )
      if (bad) return -5
      const id = await chrome.tabs.group({ tabIds: a })
      const updates = await Promise.allSettled([
        chrome.tabGroups.update(id, { title: 'Initial' }),
        chrome.tabGroups.move(id, { index: 0, windowId: 999998 }),
        chrome.tabGroups.update(id, { title: 'Not\u202eAllowed' }),
        chrome.tabGroups.update(id, { color: 'red' }),
      ])
      if (updates.map((r) => r.status).join() !== 'fulfilled,rejected,rejected,fulfilled') return -4
      return id
    },
    { a, pin },
  )
  expect(id).toBeGreaterThan(0)
  const lookup = () => options.evaluate((id) => chrome.tabGroups.get(id), id)
  expect(await lookup()).toMatchObject({ title: 'Initial', color: 'red' })
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  const own = await options.evaluate(async (id) => {
    const first = await chrome.tabGroups.update(id, { title: 'Ideas' })
    return [first.title, (await chrome.tabs.query({ groupId: id })).map((t) => t.id)]
  }, id)
  expect(own).toEqual(['Ideas', [a]])
  await expect(d.page.locator('.today-group')).toHaveCount(0)
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.ready('Document rules')
  const data = await d.snapshot()
  const work = data.items[data.spaces[1].today[0]]
  expect(work).not.toHaveProperty('todayGroup')
  await options.evaluate((a) => chrome.tabs.update(a, { active: true }), a)
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.today-group')).toHaveText('Ideas')
  await options.evaluate((a) => chrome.tabs.update(a, { pinned: true }), a)
  await expect.poll(() => options.evaluate(() => chrome.tabGroups.query({}))).toEqual([])
})
