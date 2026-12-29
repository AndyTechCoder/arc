import type { Page } from 'playwright'
import { test, expect, primary } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

const active = (panel: Page) =>
  panel.evaluate(async () => (await chrome.tabs.query({ active: true }))[0])
const tab = (panel: Page, id: number) => panel.evaluate((id) => chrome.tabs.get(id), id)

test('page links expose the exact opening pane to the extension and Back returns to it', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener((id, _, reply) => {
      chrome.tabs.get(id).then(tab => reply(tab.openerTabId))
      return true
    })
  `,
  )
  const hotel = await active(panel)
  await focusNativeWindow(d, d.page)
  await d.guest("document.querySelector('input').value = 'Leave me here'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const parent = await active(panel)
  expect(parent.id).not.toBe(hotel.id)
  await panel.evaluate(() => {
    const links: number[][] = []
    chrome.tabs.onCreated.addListener((tab) => links.push([tab.id!, tab.openerTabId!]))
    Object.assign(globalThis, { links })
  })
  await d.guestClick('#new')
  await d.ready('Around Rome')
  const child = await active(panel)
  expect(child).toMatchObject({ openerTabId: parent.id })
  await expect
    .poll(() => panel.evaluate(() => Reflect.get(globalThis, 'links')))
    .toEqual([[child.id, parent.id]])
  expect((await tab(panel, child.id!)).openerTabId).toBe(parent.id)
  const populated = await panel.evaluate(
    (id) => chrome.windows.get(id, { populate: true }),
    parent.windowId,
  )
  expect(populated.tabs?.find((t) => t.id === child.id)?.openerTabId).toBe(parent.id)
  expect(await panel.evaluate((id) => chrome.runtime.sendMessage(id), child.id!)).toBe(parent.id)
  await d.guestKey('[', [primary])
  await d.ready('Italian Gardens')
  expect((await active(panel)).id).toBe(parent.id)
  await panel.evaluate((id) => chrome.tabs.update(id, { active: true }), hotel.id!)
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Leave me here')
})

test('extensions can set and change the Back destination without granting a page access to the opener', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const hotel = await active(panel)
  const { child, parent } = await panel.evaluate(
    async ({ url, hotel }) => {
      const parent = await chrome.tabs.create({ url: url + 'next', active: false })
      const child = await chrome.tabs.create({
        url: url + 'elsewhere',
        openerTabId: hotel,
        active: false,
      })
      return { child, parent }
    },
    { url: d.url, hotel: hotel.id! },
  )
  expect(child).toMatchObject({ active: false, openerTabId: hotel.id })
  expect((await active(panel)).id).toBe(hotel.id)
  const updated = await panel.evaluate(
    ([id, openerTabId]) => chrome.tabs.update(id, { openerTabId, active: true }),
    [child.id!, parent.id!],
  )
  expect(updated?.openerTabId).toBe(parent.id)
  await focusNativeWindow(d, d.page)
  await d.ready('Around Rome')
  expect(await d.guest('[window.opener === null, document.referrer]')).toEqual([true, ''])
  expect((await active(panel)).openerTabId).toBe(parent.id)
  await d.guestKey('[', [primary])
  await d.ready('Italian Gardens')
  expect((await active(panel)).id).toBe(parent.id)
  expect(await panel.evaluate(() => chrome.tabs.query({}).then((tabs) => tabs.length))).toBe(2)
})

test('pinning and duplicating keep the opener while removing the parent clears cached IDs', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const hotel = await active(panel)
  const pin = await panel.evaluate(
    ({ url, openerTabId }) => chrome.tabs.create({ url, openerTabId, active: false, pinned: true }),
    { url: d.url + 'next', openerTabId: hotel.id! },
  )
  expect(pin).toMatchObject({ pinned: true, openerTabId: hotel.id })
  await expect.poll(async () => (await tab(panel, pin.id!)).status).toBe('complete')
  const copy = await panel.evaluate((id) => chrome.tabs.duplicate(id), pin.id!)
  expect(copy?.openerTabId).toBe(hotel.id)
  const rows = () =>
    panel.evaluate(
      async (id) => (await chrome.windows.get(id, { populate: true })).tabs!,
      hotel.windowId,
    )
  expect((await rows()).filter((t) => t.openerTabId === hotel.id)).toHaveLength(2)
  await panel.evaluate((id) => chrome.tabs.remove(id), hotel.id!)
  await expect.poll(async () => (await rows()).length).toBe(2)
  for (const item of await rows()) expect(item).not.toHaveProperty('openerTabId')
  expect(await tab(panel, pin.id!)).not.toHaveProperty('openerTabId')
  expect(await tab(panel, copy!.id!)).not.toHaveProperty('openerTabId')
})

test('missing, foreign and self openers reject before the tab is pinned or created', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const hotel = await active(panel)
  const other = await panel.evaluate(
    (url) => chrome.windows.create({ url, focused: false }),
    d.url + 'next',
  )
  const result = await panel.evaluate(
    async ({ hotel, other }) => {
      const [remote] = await chrome.tabs.query({ windowId: other })
      const errors = []
      for (const openerTabId of [-1, hotel.id! + 10000, remote.id!]) {
        const ops = await Promise.allSettled([
          chrome.tabs.create({ openerTabId, windowId: hotel.windowId, active: false }),
          chrome.tabs.update(hotel.id!, { openerTabId, pinned: true }),
        ])
        errors.push(...ops.map((op) => op.status))
      }
      const self = await new Promise((resolve) =>
        chrome.tabs.update(hotel.id!, { openerTabId: hotel.id!, pinned: true }, () =>
          resolve(chrome.runtime.lastError?.message),
        ),
      )
      return { errors, self, tabs: await chrome.tabs.query({ windowId: hotel.windowId }) }
    },
    { hotel, other: other.id! },
  )
  expect(result.errors).toEqual(Array(6).fill('rejected'))
  expect(result.self).toBeTruthy()
  expect(result.tabs).toHaveLength(1)
  expect(result.tabs[0]).toMatchObject({ id: hotel.id, pinned: false })
  expect(result.tabs[0]).not.toHaveProperty('openerTabId')
})

test('worker creates a pane with a Back target and a rejected update leaves callback state clean', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener(({url, parent}, _, reply) => {
      chrome.tabs.create({url, splitWithTabId:parent, openerTabId:parent, active:false}, (child) => {
        if (!child) return reply({error: chrome.runtime.lastError?.message})
        chrome.tabs.update(child.id, {openerTabId:child.id}, (response) => {
          const message = chrome.runtime.lastError?.message
          chrome.tabs.update(child.id, {active:true}, (tab) => {
            reply({child,selected:tab?.openerTabId,error:chrome.runtime.lastError?.message,message,failed:response === undefined})
          })
        })
      })
      return true
    })
  `,
  )
  const hotel = await active(panel)
  const result = await panel.evaluate((request) => chrome.runtime.sendMessage(request), {
    parent: hotel.id!,
    url: d.url + 'next',
  })
  expect(result).toMatchObject({
    child: { openerTabId: hotel.id, active: false },
    selected: hotel.id,
    failed: true,
    message: expect.stringMatching(/itself/),
  })
  expect(result.error).toBeUndefined()
  await expect.poll(async () => (await active(panel)).id).toBe(result.child.id)
  await panel.evaluate(
    (id) => (chrome.tabs as unknown as { unsplit(id: number): Promise<void> }).unsplit(id),
    result.child.splitViewId,
  )
  expect((await tab(panel, result.child.id)).openerTabId).toBe(hotel.id)
  await focusNativeWindow(d, d.page)
  await d.ready('Italian Gardens')
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
})

test('the first create event precedes the API opener and moving the pane removes the window link', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Moving requires native page views')
  const panel = await notebook(d)
  const hotel = await active(panel)
  const created = await panel.evaluate(
    async ({ url, openerTabId }) => {
      const event = new Promise<chrome.tabs.Tab>((resolve) => chrome.tabs.onCreated.addListener(resolve))
      const result = await chrome.tabs.create({ url, openerTabId, active: false })
      return { event: await event, result }
    },
    { url: d.url + 'next', openerTabId: hotel.id! },
  )
  expect(created.event.id).toBe(created.result.id)
  expect(created.event).not.toHaveProperty('openerTabId')
  expect(created.result.openerTabId).toBe(hotel.id)
  const other = await panel.evaluate((tabId) => chrome.windows.create({ tabId }), created.result.id!)
  expect(other.id).not.toBe(hotel.windowId)
  const moved = await tab(panel, created.result.id!)
  expect(moved.windowId).toBe(other.id)
  expect(moved).not.toHaveProperty('openerTabId')
  const populated = await panel.evaluate((id) => chrome.windows.get(id, { populate: true }), other.id!)
  expect(populated.tabs?.[0]).not.toHaveProperty('openerTabId')
})

test('updates use the calling window when the ID is omitted and reject a closed target', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const hotel = await active(panel)
  const child = await panel.evaluate((url) => chrome.tabs.create({ url, active: false }), d.url + 'next')
  const changed = await panel.evaluate((openerTabId) => chrome.tabs.update({ openerTabId }), child.id!)
  expect(changed).toMatchObject({ id: hotel.id, openerTabId: child.id })
  await panel.evaluate((id) => chrome.tabs.remove(id), child.id!)
  await expect.poll(async () => (await tab(panel, hotel.id!)).openerTabId).toBeUndefined()
  await expect(
    panel.evaluate(
      ([id, openerTabId]) => chrome.tabs.update(id, { openerTabId }),
      [child.id!, hotel.id!],
    ),
  ).rejects.toThrow(/No tab/)
})
