import { test, expect, type Desktop } from './browser'
import { notebook } from './notebook'

test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moving documents requires native page views')

async function organizer(d: Desktop) {
  const options = await notebook(d, false, undefined, 'groups')
  const target = await options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
  const ready = async (id: number) => {
    await expect
      .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).status, id))
      .toBe('complete')
  }
  async function blank(path: string) {
    const opening = d.app.waitForEvent('window')
    const created = await options.evaluate((url) => chrome.windows.create({ url }), d.url + path)
    const page = await opening
    const [tab] = await options.evaluate((windowId) => chrome.tabs.query({ windowId }), created.id!)
    await ready(tab.id!)
    return { page, id: tab.id!, windowId: created.id! }
  }
  async function add(windowId: number, path: string) {
    const result = await options.evaluate(
      ({ windowId, url }) => chrome.tabs.create({ windowId, url, index: 50, active: false }),
      { windowId, url: d.url + path },
    )
    await ready(result.id!)
    return result.id!
  }
  const listen = () =>
    options.evaluate(() => {
      const moves: unknown[] = []
      Object.assign(globalThis, { moves })
      chrome.tabs.onDetached.addListener((id, info) =>
        moves.push(['detach', id, info.oldWindowId, info.oldPosition]),
      )
      chrome.tabs.onAttached.addListener((id, info) =>
        moves.push(['attach', id, info.newWindowId, info.newPosition]),
      )
      chrome.tabs.onMoved.addListener((id, info) =>
        moves.push(['move', id, info.windowId, info.fromIndex, info.toIndex]),
      )
      chrome.tabs.onUpdated.addListener((id, change, tab) => {
        if ('groupId' in change) moves.push(['group', id, change.groupId, tab.index])
      })
      chrome.tabs.onActivated.addListener((info) => moves.push(['activate', info.tabId, info.windowId]))
    })
  const events = () => options.evaluate(() => Reflect.get(globalThis, 'moves'))
  const tabs = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map((t) => [t.id, t.windowId, t.index, t.groupId, t.active]),
    )
  const move = (ids: number[], index: number) =>
    options.evaluate(
      async ({ ids, index, windowId }) => {
        const moved = await chrome.tabs.move(ids, { index, windowId })
        return (Array.isArray(moved) ? moved : [moved]).map((t) => [
          t.id,
          t.windowId,
          t.index,
          t.groupId,
          t.active,
        ])
      },
      { ids, index, windowId: target.windowId },
    )
  return { options, target: target.windowId, first: target.id!, blank, add, listen, events, tabs, move }
}

test('tabs.move gathers live tabs in sequence without replacing the active document at the destination', async ({
  desktop: d,
}) => {
  const { options, target, first, blank, add, listen, events, tabs, move } = await organizer(d)
  const main = d.page
  await d.guest("document.querySelector('input').value='Destination draft'")
  const g = await add(target, '?next')
  const h = await add(target, '?later')
  const i = await add(target, '?last')
  const left = await blank('next')
  const a = await add(left.windowId, '?postcard')
  const b = await add(left.windowId, '?backup')
  const right = await blank('content-sample')
  const other = await add(right.windowId, '?other')
  await listen()
  const before = await tabs()
  await expect(move([a, b, 999998], 1)).rejects.toThrow(/no longer available/)
  expect(await tabs()).toEqual(before)
  expect(await events()).toEqual([])
  expect(await move([a, a, other, a], 1)).toEqual([
    [a, target, 1, -1, false],
    [a, target, 2, -1, false],
    [other, target, 3, -1, false],
    [a, target, 4, -1, false],
  ])
  await expect.poll(events).toEqual([
    ['detach', a, left.windowId, 1],
    ['attach', a, target, 1],
    ['move', a, target, 1, 2],
    ['detach', other, right.windowId, 1],
    ['attach', other, target, 3],
    ['move', a, target, 2, 4],
  ])
  await expect.poll(tabs).toEqual([
    [first, target, 0, -1, true],
    [g, target, 1, -1, false],
    [other, target, 2, -1, false],
    [h, target, 3, -1, false],
    [a, target, 4, -1, false],
    [i, target, 5, -1, false],
    [left.id, left.windowId, 0, -1, true],
    [b, left.windowId, 1, -1, false],
    [right.id, right.windowId, 0, -1, true],
  ])
  d.page = main
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Destination draft')
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), other)
  await d.ready('A postcard from Rome')
})

test('tabs.move rejects an incoming tab inside a group and detaches group members at their live positions', async ({
  desktop: d,
}) => {
  const { options, target, first, blank, add, listen, events, tabs, move } = await organizer(d)
  const g = await add(target, '?first')
  const h = await add(target, '?second')
  const left = await blank('next')
  const a = await add(left.windowId, '?a')
  const b = await add(left.windowId, '?b')
  const group = await options.evaluate(
    async ({ target, left, g, h, a, b }) => {
      const id = await chrome.tabs.group({ tabIds: [g, h], createProperties: { windowId: target } })
      await chrome.tabs.group({ tabIds: [a, b], createProperties: { windowId: left } })
      return id
    },
    { target, left: left.windowId, g, h, a, b },
  )
  await listen()
  const before = await tabs()
  await expect(move([a, b], 2)).rejects.toThrow(/group/)
  expect(await tabs()).toEqual(before)
  expect(await events()).toEqual([])
  expect(await move([a, b], 1)).toEqual([
    [a, target, 1, -1, false],
    [b, target, 2, -1, false],
  ])
  await expect.poll(events).toEqual([
    ['group', a, -1, -1],
    ['detach', a, left.windowId, 1],
    ['attach', a, target, 1],
    ['group', b, -1, -1],
    ['detach', b, left.windowId, 1],
    ['attach', b, target, 2],
  ])
  await expect.poll(tabs).toEqual([
    [first, target, 0, -1, true],
    [a, target, 1, -1, false],
    [b, target, 2, -1, false],
    [g, target, 3, group, false],
    [h, target, 4, group, false],
    [left.id, left.windowId, 0, -1, true],
  ])
})
test('tabs.move keeps the live draft and activates the next remaining tab in the sender', async ({
  desktop: d,
}) => {
  const { options, target, first, blank, add, listen, events, tabs, move } = await organizer(d)
  const main = d.page
  const g = await add(target, '?green')
  const left = await blank('next')
  const a = await add(left.windowId, '?postcard')
  const b = await add(left.windowId, '?other')
  const c = await add(left.windowId, 'content-sample')
  d.page = left.page
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), a)
  await d.ready('A postcard from Rome')
  await d.guest("document.querySelector('input').value='Keep this with the postcard'")
  await listen()
  expect(await move([a, b, g], 1)).toEqual([
    [a, target, 1, -1, false],
    [b, target, 2, -1, false],
    [g, target, 3, -1, false],
  ])
  expect(await tabs()).toEqual([
    [first, target, 0, -1, true],
    [a, target, 1, -1, false],
    [b, target, 2, -1, false],
    [g, target, 3, -1, false],
    [left.id, left.windowId, 0, -1, false],
    [c, left.windowId, 1, -1, true],
  ])
  await d.ready('Document rules')
  await expect.poll(events).toEqual([
    ['detach', a, left.windowId, 1],
    ['activate', b, left.windowId],
    ['attach', a, target, 1],
    ['detach', b, left.windowId, 1],
    ['activate', c, left.windowId],
    ['attach', b, target, 2],
  ])
  d.page = main
  await d.ready('Hotel de Russie')
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), a)
  await d.ready('A postcard from Rome')
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep this with the postcard')
})
test('tabs.move prefers another member of the sender’s group over an unrelated neighbor', async ({
  desktop: d,
}) => {
  const { options, target, first, blank, add, listen, events, tabs, move } = await organizer(d)
  const left = await blank('next')
  const a = await add(left.windowId, 'content-sample')
  const b = await add(left.windowId, '?postcard')
  const c = await add(left.windowId, '?other')
  const group = await options.evaluate(
    async ({ windowId, a, b }) => {
      const id = await chrome.tabs.group({ createProperties: { windowId }, tabIds: [a, b] })
      await chrome.tabs.update(b, { active: true })
      return id
    },
    { windowId: left.windowId, a, b },
  )
  d.page = left.page
  await d.ready('A postcard from Rome')
  await listen()
  expect(await move([b], -1)).toEqual([[b, target, 1, -1, false]])
  expect(await tabs()).toEqual([
    [first, target, 0, -1, true],
    [b, target, 1, -1, false],
    [left.id, left.windowId, 0, -1, false],
    [a, left.windowId, 1, group, true],
    [c, left.windowId, 2, -1, false],
  ])
  await d.ready('Document rules')
  await expect.poll(events).toEqual([
    ['group', b, -1, -1],
    ['detach', b, left.windowId, 2],
    ['activate', a, left.windowId],
    ['attach', b, target, 1],
  ])
})
