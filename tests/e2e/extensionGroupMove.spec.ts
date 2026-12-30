import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moves require native page views')

async function openDestination(d: Desktop, path = 'content-sample') {
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'browser', url }),
    d.url + path,
  )
  d.page = await opening
  await d.ready(path === 'content-sample' ? 'Document rules' : 'A postcard from Rome')
}

test('a folded group moves between windows with its ID, selection and live form intact', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  const primary = d.page
  await d.guest('document.querySelector("input").value="an unfinished booking"')
  const { a, b, c, origin, id } = await options.evaluate(async (url) => {
    const [a] = await chrome.tabs.query({ active: true })
    const b = await chrome.tabs.create({ url: url + 'next', active: false, index: 0 })
    const c = await chrome.tabs.create({ url: url + 'content-sample', active: true, index: 2 })
    const id = await chrome.tabs.group({ tabIds: [a.id!, b.id!] })
    await chrome.tabGroups.update(id, { title: 'Check in', color: 'pink', collapsed: true })
    return { a: a.id!, b: b.id!, c: c.id!, origin: a.windowId, id }
  }, d.url)
  await d.ready('Document rules')
  await openDestination(d, '?destination')
  await d.guest('document.querySelector("input").value="the other form"')
  const { windowId: destination, id: other } = await options.evaluate(
    async (origin) => (await chrome.tabs.query({})).find((t) => t.windowId !== origin)!,
    origin,
  )
  const expected = { id, collapsed: true, title: 'Check in', color: 'pink', windowId: destination }
  const moved = await options.evaluate(
    async ({ id, destination }) => {
      const changes: unknown[] = []
      Object.assign(globalThis, { changes })
      for (const key of ['onCreated', 'onUpdated', 'onRemoved', 'onMoved'] as const) {
        chrome.tabGroups[key].addListener((group) =>
          changes.push([key, group.id, group.windowId, group.collapsed]),
        )
      }
      return chrome.tabGroups.move(id, { index: 1, windowId: destination })
    },
    { id, destination },
  )
  expect(moved).toMatchObject(expected)
  const rows = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map((t) => [t.id, t.windowId, t.index, t.groupId, t.active]),
    )
  await expect.poll(rows).toEqual([
    [c, origin, 0, -1, true],
    [other, destination, 0, -1, true],
    [b, destination, 1, id, false],
    [a, destination, 2, id, false],
  ])
  await expect(d.page.locator('.today-group').getByRole('button', { name: 'Check in' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(await d.guest('document.querySelector("input").value')).toBe('the other form')
  expect(await options.evaluate(async () => chrome.tabGroups.query({}))).toEqual([moved])
  const events = () =>
    options.evaluate(() => (globalThis as typeof globalThis & { changes: unknown[] }).changes)
  await expect.poll(events).toEqual([
    ['onRemoved', id, origin, true],
    ['onCreated', id, destination, true],
    ['onUpdated', id, destination, true],
  ])
  await options.evaluate(
    async ({ a, id }) => {
      await chrome.tabGroups.update(id, { collapsed: false })
      await chrome.tabs.update(a, { active: true })
    },
    { a, id },
  )
  await d.ready('Hotel de Russie')
  await expect
    .poll(() => d.guest('document.querySelector("input")?.value'))
    .toBe('an unfinished booking')
  const back = await options.evaluate(
    ({ id, origin }) => chrome.tabGroups.move(id, { windowId: origin, index: -1 }),
    { id, origin },
  )
  expect(back).toEqual({ ...moved, windowId: origin, collapsed: false })
  d.page = primary
  await d.ready('Hotel de Russie')
  await expect
    .poll(() => d.guest('document.querySelector("input")?.value'))
    .toBe('an unfinished booking')
  await expect.poll(rows).toEqual([
    [c, origin, 0, -1, false],
    [b, origin, 1, id, false],
    [a, origin, 2, id, true],
    [other, destination, 0, -1, true],
  ])
  await expect(
    primary.locator('.today-group').getByRole('button', { name: 'Check in' }),
  ).toHaveAttribute('aria-expanded', 'true')
})

test('group moves respect pins and other headers before carrying a live group out of a Blank Window', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  const primary = d.page
  const { windowId, group, pin, one, two } = await options.evaluate(async (url) => {
    const [one] = await chrome.tabs.query({ active: true })
    const two = await chrome.tabs.create({ url: url + 'next', active: false, index: 1 })
    const pin = await chrome.tabs.create({ url: url + '?pin', active: false, pinned: true })
    const group = await chrome.tabs.group({ tabIds: [one.id!, two.id!] })
    return { windowId: one.windowId, group, pin: pin.id, one: one.id, two: two.id }
  }, d.url)
  const opening = d.app.waitForEvent('window')
  const other = await options.evaluate((url) => chrome.windows.create({ url }), d.url + '?blank')
  d.page = await opening
  await d.ready('A postcard from Rome')
  await d.guest('document.querySelector("input").value="Italy"')
  const { id, a, b } = await options.evaluate(
    async ({ destination, url }) => {
      const [a] = await chrome.tabs.query({ windowId: destination })
      const b = await chrome.tabs.create({
        url: url + 'content-sample',
        active: false,
        index: 1,
        windowId: destination,
      })
      const id = await chrome.tabs.group({
        tabIds: [a.id!, b.id!],
        createProperties: { windowId: destination },
      })
      await chrome.tabGroups.update(id, { title: 'From blank', color: 'cyan' })
      return { id, a: a.id, b: b.id }
    },
    { destination: other.id!, url: d.url },
  )
  const rows = () =>
    options.evaluate(async () => (await chrome.tabs.query({})).map((t) => [t.id, t.windowId, t.groupId]))
  const before = [
    [pin, windowId, -1],
    [one, windowId, group],
    [two, windowId, group],
    [a, other.id, id],
    [b, other.id, id],
  ]
  await expect.poll(rows).toEqual(before)
  const rejectedMoves = () =>
    options.evaluate(
      async ({ id, windowId }) => {
        const move = (index: number) =>
          chrome.tabGroups.move(id, { index, windowId }).then(
            () => '',
            (err) => err.message,
          )
        return [await move(0), await move(2)]
      },
      { id, windowId },
    )
  const errors = await rejectedMoves()
  expect(errors[0]).toContain('middle of pinned tabs')
  expect(errors[1]).toContain('middle of another group')
  expect(await rows()).toEqual(before)
  expect(await d.guest('document.querySelector("input").value')).toBe('Italy')
  const blank = d.page
  const moved = await options.evaluate(
    ({ id, windowId }) => chrome.tabGroups.move(id, { windowId, index: 1 }),
    { id, windowId },
  )
  expect(moved).toMatchObject({ id, windowId, title: 'From blank', color: 'cyan' })
  d.page = primary
  await d.ready('A postcard from Rome')
  expect(await d.guest('document.querySelector("input").value')).toBe('Italy')
  await expect.poll(rows).toEqual([
    [pin, windowId, -1],
    [a, windowId, id],
    [b, windowId, id],
    [one, windowId, group],
    [two, windowId, group],
  ])
  await expect.poll(() => blank.isClosed()).toBe(true)
  expect(await rejectedMoves()).toEqual(errors)
})

test('a live split group checks the destination Profile before handing over either pane', async ({
  desktop: d,
}) => {
  const options = await notebook(d, true, undefined, 'groups')
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value='Left page'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='Right page'")
  const { group, ids, origin } = await options.evaluate(async () => {
    const [a, b] = await chrome.tabs.query({})
    const group = await chrome.tabs.group({ tabIds: b.id! })
    await chrome.tabGroups.update(group, { title: 'Plans', color: 'purple' })
    return { group, ids: [a.id!, b.id!], origin: a.windowId }
  })
  await openDestination(d)
  const destination = await options.evaluate(
    async (origin) => (await chrome.tabs.query({})).find((t) => t.windowId !== origin)!.windowId,
    origin,
  )
  const move = () =>
    options.evaluate(
      ({ group, destination }) => chrome.tabGroups.move(group, { index: 0, windowId: destination }),
      { group, destination },
    )
  const members = () =>
    options.evaluate(
      async (group) =>
        (await chrome.tabs.query({ groupId: group })).map(({ id, windowId }) => [id, windowId]),
      group,
    )
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + '?work')
  await d.ready('A postcard from Rome')
  await expect(move()).rejects.toThrow(/same Profile/)
  await expect(
    options.evaluate(
      ({ destination, id }) =>
        chrome.tabs.group({ createProperties: { windowId: destination }, tabIds: id }),
      { destination, id: ids[1] },
    ),
  ).rejects.toThrow(/same Profile/)
  expect(await members()).toEqual(ids.map((id) => [id, origin]))
  await expect(d.page.locator('.today-group')).toHaveCount(0)
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Document rules')
  expect(await move()).toMatchObject({
    id: group,
    windowId: destination,
    title: 'Plans',
    color: 'purple',
  })
  await expect.poll(members).toEqual(ids.map((id) => [id, destination]))
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  expect(await d.guest("document.querySelector('input').value")).toBe('Right page')
  await options.evaluate((id) => chrome.tabs.update(id, { active: true }), ids[0])
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Left page')
})

test('a group with members live in different windows cannot be moved in pieces', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  await d.guest("document.querySelector('input').value='Do not reload'")
  const { id, origin, first, second } = await options.evaluate(async (url) => {
    const [a] = await chrome.tabs.query({ active: true })
    const b = await chrome.tabs.create({ url: url + 'next', active: true, index: 1 })
    const id = await chrome.tabs.group({ tabIds: [a.id!, b.id!] })
    return { id, origin: a.windowId, first: a.id, second: b.id }
  }, d.url)
  await d.ready('Italian Gardens')
  await openDestination(d)
  await d.page.locator('.today .side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  const membership = () =>
    options.evaluate(
      async ({ first, second }) =>
        (await chrome.tabs.query({}))
          .filter((t) => t.id === first || t.id === second)
          .map((t) => [t.id, t.windowId, t.groupId]),
      { first, second },
    )
  await expect.poll(membership).toEqual([
    [second, origin, id],
    [first, expect.any(Number), expect.any(Number)],
  ])
  const before = await membership()
  const destination = before[1][1]!
  expect(destination).not.toBe(origin)
  expect(before[1][2]).toBeGreaterThan(0)
  expect(before[1][2]).not.toBe(id)
  await expect(
    options.evaluate(({ id, windowId }) => chrome.tabGroups.move(id, { index: 0, windowId }), {
      id,
      windowId: destination,
    }),
  ).rejects.toThrow(/Open every tab/)
  expect(await membership()).toEqual(before)
  expect(await d.guest("document.querySelector('input').value")).toBe('Do not reload')
  await expect(d.page.locator('.today-group')).toHaveCount(1)
})

test('grouping live tabs into another window keeps local order and leaves the destination selected', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  await d.guest("document.querySelector('input').value='Keep my draft'")
  const { origin, a, b, c } = await options.evaluate(async (url) => {
    const [a] = await chrome.tabs.query({ active: true })
    const b = await chrome.tabs.create({ url: url + 'next', active: false, index: 1 })
    const c = await chrome.tabs.create({ url: url + 'content-sample', active: false, index: 2 })
    return { origin: a.windowId, a: a.id!, b: b.id!, c: c.id! }
  }, d.url)
  await openDestination(d, '?destination')
  await d.guest("document.querySelector('input').value='Destination draft'")
  const { destination, x, y } = await options.evaluate(
    async ({ origin, url }) => {
      const x = (await chrome.tabs.query({})).find((t) => t.windowId !== origin)!
      const y = await chrome.tabs.create({
        windowId: x.windowId,
        url: url + '?later',
        active: false,
        index: 1,
      })
      const events: unknown[] = []
      Object.assign(globalThis, { events })
      for (const key of ['onCreated', 'onUpdated', 'onRemoved', 'onMoved'] as const)
        chrome.tabGroups[key].addListener((g) =>
          events.push([key, g.id, g.windowId, g.color, g.collapsed]),
        )
      return { destination: x.windowId, x: x.id!, y: y.id! }
    },
    { origin, url: d.url },
  )
  const group = await options.evaluate(
    async ({ b, c, destination }) => {
      const id = await chrome.tabs.group({
        createProperties: { windowId: destination },
        tabIds: [c, b],
      })
      // Do not wait for a render before addressing the arriving pages.
      await chrome.tabGroups.update(id, { title: 'Notes', color: 'pink', collapsed: true })
      return id
    },
    { b, c, destination },
  )
  const rows = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map((t) => [t.id, t.windowId, t.groupId, t.active]),
    )
  await expect.poll(rows).toEqual([
    [a, origin, -1, true],
    [x, destination, -1, true],
    [y, destination, -1, false],
    [c, destination, group, false],
    [b, destination, group, false],
  ])
  const joined = await options.evaluate(
    ({ group, a, y }) => chrome.tabs.group({ groupId: group, tabIds: [a, y, y] }),
    { group, a, y },
  )
  expect(joined).toBe(group)
  await expect.poll(rows).toEqual([
    [x, destination, -1, true],
    [y, destination, group, false],
    [c, destination, group, false],
    [b, destination, group, false],
    [a, destination, group, false],
  ])
  await expect
    .poll(() => options.evaluate(() => Reflect.get(globalThis, 'events')))
    .toEqual([
      ['onCreated', group, destination, 'blue', false],
      ['onUpdated', group, destination, 'blue', false],
      ['onUpdated', group, destination, 'pink', true],
    ])
  await expect(d.page.locator('.today-group').getByRole('button', { name: 'Notes' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(await d.guest("document.querySelector('input').value")).toBe('Destination draft')
  await options.evaluate(
    async ({ group, a }) => {
      await chrome.tabGroups.update(group, { collapsed: false })
      await chrome.tabs.update(a, { active: true })
    },
    { group, a },
  )
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep my draft')
})

test('a background organizer gathers several windows only after validating every live tab', async ({
  desktop: d,
}) => {
  const options = await notebook(d)
  const controller = await options.evaluate(() =>
    chrome.tabs.create({ url: 'start.html', active: true }),
  )
  await d.ready('Notebook welcome')
  async function blank(path: string) {
    const opening = d.app.waitForEvent('window')
    const other = await options.evaluate((url) => chrome.windows.create({ url }), d.url + path)
    const page = await opening
    const [tab] = await options.evaluate((windowId) => chrome.tabs.query({ windowId }), other.id!)
    await expect
      .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).status, tab.id!))
      .toBe('complete')
    return { page, id: tab.id!, windowId: other.id! }
  }
  const left = await blank('next')
  const right = await blank('content-sample')
  const last = await options.evaluate(
    ({ windowId, url }) => chrome.tabs.create({ windowId, url, active: false, index: 1 }),
    { windowId: left.windowId, url: d.url + '?third' },
  )
  await expect
    .poll(() => options.evaluate(async (id) => (await chrome.tabs.get(id)).status, last.id!))
    .toBe('complete')
  await focusNativeWindow(d, right.page)
  const rows = () =>
    options.evaluate(async () =>
      (await chrome.tabs.query({})).map((t) => [t.id, t.windowId, t.groupId, t.active]),
    )
  const before = await rows()
  const gather = (ids: number[]) =>
    d.guest(`chrome.tabs.group({tabIds:${JSON.stringify(ids)}}).catch(e=>e.message)`)
  const ids = [last.id!, right.id, left.id]
  expect(await gather([...ids, 999998])).toBe('No tab with id: 999998.')
  expect(await rows()).toEqual(before)
  const group = await gather(ids)
  expect(group).toBeGreaterThan(0)
  await expect
    .poll(rows)
    .toEqual([
      ...before.filter((r) => r[1] === controller.windowId),
      ...ids.map((id) => [id, controller.windowId, group, false]),
    ])
  await expect.poll(() => left.page.isClosed() && right.page.isClosed()).toBe(true)
  expect(await d.guest('document.title')).toBe('Notebook welcome')
  await expect(d.page.locator('.today-group')).toHaveCount(1)
})

test('ungroup visits windows in request order and stops at the first missing tab', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, undefined, 'groups')
  const { origin, ids, first } = await options.evaluate(async (url) => {
    const [a] = await chrome.tabs.query({ active: true })
    const ids = [a.id!]
    for (let i = 1; i < 6; i++)
      ids.push((await chrome.tabs.create({ url: url + '?tab=' + i, index: i, active: false })).id!)
    return { origin: a.windowId, ids, first: await chrome.tabs.group({ tabIds: ids }) }
  }, d.url)
  await openDestination(d)
  const { c, e, second, destination } = await options.evaluate(
    async ({ origin, url }) => {
      const c = (await chrome.tabs.query({})).find((t) => t.windowId !== origin)!
      const e = await chrome.tabs.create({
        url: url + '?extra',
        windowId: c.windowId,
        index: 1,
        active: false,
      })
      const second = await chrome.tabs.group({
        tabIds: [c.id!, e.id!],
        createProperties: { windowId: c.windowId },
      })
      return { c: c.id!, e: e.id!, second, destination: c.windowId }
    },
    { origin, url: d.url },
  )
  const [a, b, f, h, i, j] = ids
  const rows = (windowId: number) =>
    options.evaluate(
      async (windowId) => (await chrome.tabs.query({ windowId })).map((t) => [t.id, t.groupId]),
      windowId,
    )
  await options.evaluate((tabIds) => chrome.tabs.ungroup(tabIds), [f, c, b])
  const local = [
    [f, -1],
    [b, -1],
    [a, first],
    [h, first],
    [i, first],
    [j, first],
  ]
  expect(await rows(origin)).toEqual(local)
  expect(await rows(destination)).toEqual([
    [c, -1],
    [e, second],
  ])
  const error = await options.evaluate(
    (tabIds) =>
      new Promise((resolve) =>
        chrome.tabs.ungroup(tabIds, () => resolve(chrome.runtime.lastError?.message)),
      ),
    [e, 999998, i],
  )
  expect(error).toBe('No tab with id: 999998.')
  expect(await rows(destination)).toEqual([
    [c, -1],
    [e, -1],
  ])
  expect(await rows(origin)).toEqual(local)
  await options.evaluate(
    async ({ c, i }) => {
      await chrome.tabs.update(c, { pinned: true })
      await chrome.tabs.ungroup([c, i, i])
    },
    { c, i },
  )
  expect(await rows(origin)).toEqual([
    [f, -1],
    [b, -1],
    [a, first],
    [h, first],
    [j, first],
    [i, -1],
  ])
  await d.ready('Document rules')
})
