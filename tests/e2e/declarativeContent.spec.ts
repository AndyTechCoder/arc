import type { Page } from 'playwright'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { installNotebook } from './notebook'
import { addStudioProfile } from './studio'

const worker = `
chrome.runtime.onMessage.addListener((message, _, reply) => {
  const dc = chrome.declarativeContent
  if (!dc?.onPageChanged) { reply('absent'); return }
  const done = (rows) => reply(chrome.runtime.lastError?.message ?? rows ?? 'OK')
  if (message === 'add') {
    dc.onPageChanged.addRules([{
      id: 'travel',
      conditions: [new dc.PageStateMatcher({pageUrl:{pathPrefix:'/next'}})],
      actions: [new dc.ShowAction()],
      tags: ['paths']
    }], done)
  } else if (message === 'get') dc.onPageChanged.getRules(done)
  else dc.onPageChanged.removeRules(undefined, done)
  return true
})`
const send = (options: Page, message: string) =>
  options.evaluate((message) => chrome.runtime.sendMessage(message), message)
const button = (d: Desktop) => d.page.locator('.sidebar .extension-pin')
async function install(
  d: Desktop,
  permissions = ['declarativeContent'],
  eventRules?: object[],
  studio = false,
) {
  await d.skip()
  if (studio) await addStudioProfile(d)
  const options = await installNotebook(d, {
    worker,
    search: permissions,
    openPage: true,
    popup: true,
    disabled: true,
    eventRules,
  })
  await options.evaluate(() => chrome.action.disable())
  const p = d.page
  await focusNativeWindow(d, p)
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const tile = p.locator('.site-ext')
  await tile.hover()
  await tile.locator('.pin-ext').click()
  await p.keyboard.press('Escape')
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
  return options
}

test('a worker can light its pin for matching pages without gaining access to those addresses', async ({
  desktop: d,
}) => {
  const options = await install(d)
  const result = await send(options, 'add')
  expect(result).toMatchObject([{ id: 'travel', tags: ['paths'], priority: 100 }])
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.pushState({}, '', '/next?test=1')")
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  expect(
    await options.evaluate(async () => {
      const [active] = await chrome.tabs.query({ active: true })
      return [active.url, await chrome.action.isEnabled(active.id)]
    }),
  ).toEqual([undefined, false])
  await expect(options.evaluate(() => chrome.action.openPopup())).rejects.toThrow(
    /disabled|active window/i,
  )
  await d.guest('history.back()')
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  expect(await send(options, 'get')).toEqual(result)
  expect(await send(options, 'remove')).toBe('OK')
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
  expect(await send(options, 'get')).toEqual([])
})

test('rules remain unavailable to a package with only tabs access', async ({ desktop: d }) => {
  const options = await install(d, ['tabs'])
  expect(await options.evaluate(() => typeof chrome.declarativeContent?.onPageChanged)).toBe('undefined')
  expect(await send(options, 'get')).toBe('absent')
})

test('a selector and a custom icon follow a displayed element, a same-origin frame and a real click', async ({
  desktop: d,
}, info) => {
  const options = await install(d)
  const pin = button(d)
  const registered = await options.evaluate(
    () =>
      new Promise((resolve) => {
        const dc = chrome.declarativeContent
        const icon = new ImageData(32, 32)
        for (let i = 0; i < icon.data.length; i += 4) icon.data.set([55, 177, 24, 255], i)
        dc.onPageChanged.addRules(
          [
            {
              conditions: [
                new dc.PageStateMatcher({ css: ['input', 'button[data-destination="Rome"]'] }),
              ],
              actions: [new dc.ShowAction(), new dc.SetIcon({ imageData: icon })],
            },
          ],
          (rows) => resolve(chrome.runtime.lastError?.message ?? rows[0].id),
        )
      }),
  )
  expect(registered).toBe('_0_')
  await d.guest(
    "document.body.insertAdjacentHTML('beforeend', '<button id=offer data-destination=Rome hidden>Reserve</button>')",
  )
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest('document.getElementById("offer").hidden=false')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  const icon = pin.locator('img')
  await expect(icon).toHaveAttribute('src', /^data:image\/png;base64,/)
  expect(
    await icon.evaluate(async (element: HTMLImageElement) => {
      await element.decode()
      const canvas = document.createElement('canvas')
      const g = canvas.getContext('2d')!
      g.drawImage(element, 0, 0)
      return [...g.getImageData(0, 0, 1, 1).data]
    }),
  ).toEqual([55, 177, 24, 255])
  await d.snap(info.outputPath('page-action.png'))
  const pending = d.app.waitForEvent('window')
  await pin.click()
  const popup = await pending
  await expect(popup.getByText('Notebook settings')).toBeVisible()
  await popup.keyboard.press('Escape')
  await focusNativeWindow(d, d.page)
  await d.guest('document.getElementById("offer").remove()')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest(
    "let frame=document.createElement('iframe');frame.id='child';frame.srcdoc='<input><button data-destination=Rome>Reserve</button>';document.body.append(frame);true",
  )
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  // A sandboxed document without allow-same-origin is opaque even
  // with identical markup. Its match cannot substitute for the first.
  await d.guest(`new Promise(resolve => {
    const other = document.createElement('iframe')
    other.sandbox = ''
    other.srcdoc = '<input><button data-destination=Rome>Reserve</button>'
    other.onload = () => resolve(true)
    document.body.append(other)
  })`)
  await d.guest("document.getElementById('child').hidden=true")
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest("document.getElementById('child').hidden=false")
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await d.guest("document.getElementById('child').srcdoc='<input>'")
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
})

test('declared button rules persist through restart and a malformed batch leaves the older rules intact', async ({
  desktop: d,
}) => {
  const options = await install(d)
  const before = await send(options, 'add')
  expect(
    await options.evaluate(
      () =>
        new Promise((resolve) => {
          const dc = chrome.declarativeContent
          const rule = {
            conditions: [new dc.PageStateMatcher({ pageUrl: { schemes: ['http'] } })],
            actions: [new dc.ShowAction()],
          }
          dc.onPageChanged.addRules(
            [
              { ...rule, id: 'new' },
              { ...rule, id: 'travel' },
            ],
            () => resolve(chrome.runtime.lastError?.message),
          )
        }),
    ),
  ).toMatch(/duplicate/i)
  expect(await send(options, 'get')).toEqual(before)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(button(d)).toBeVisible()
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.replaceState({}, '', '/day-two')")
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.replaceState({}, '', '/next')")
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
})

test('bookmark matches start and stop with the user grant and react to edits', async ({
  desktop: d,
}) => {
  const options = await install(d, ['declarativeContent', 'bookmarks'])
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await options.evaluate(() => chrome.runtime.id)
  const change = (op: 'grantBookmarks' | 'grantBookmarkEdits' | 'revokeBookmarks') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  const match = (isBookmarked: boolean) =>
    options.evaluate(
      (isBookmarked) =>
        new Promise((resolve) => {
          const dc = chrome.declarativeContent
          dc.onPageChanged.removeRules(undefined, () => {
            dc.onPageChanged.addRules(
              [
                {
                  conditions: [new dc.PageStateMatcher({ isBookmarked })],
                  actions: [new dc.ShowAction()],
                },
              ],
              () => resolve(chrome.runtime.lastError?.message ?? 'OK'),
            )
          })
        }),
      isBookmarked,
    )
  const pin = button(d)
  expect(await match(false)).toBe('OK')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await change('grantBookmarks')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await change('grantBookmarkEdits')
  const bookmark = await options.evaluate(
    (url) => chrome.bookmarks.create({ title: 'Trip', url }),
    d.url,
  )
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  expect(await match(true)).toBe('OK')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await change('revokeBookmarks')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await change('grantBookmarks')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await change('grantBookmarkEdits')
  await options.evaluate((id) => chrome.bookmarks.remove(id), bookmark.id)
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
})

test('a manifest rule survives removing the dynamic rules, disabling and enabling its extension', async ({
  desktop: d,
}) => {
  const options = await install(d, undefined, [
    {
      event: 'declarativeContent.onPageChanged',
      id: 'stay',
      conditions: [{ type: 'declarativeContent.PageStateMatcher', pageUrl: { pathEquals: '/fr' } }],
      actions: [{ type: 'declarativeContent.ShowAction' }],
    },
  ])
  expect(await send(options, 'get')).toMatchObject([{ id: 'stay' }])
  expect(await send(options, 'add')).toMatchObject([{ id: 'travel' }])
  expect(await send(options, 'remove')).toBe('OK')
  expect(await send(options, 'get')).toMatchObject([{ id: 'stay' }])
  expect(
    await options.evaluate(
      () =>
        new Promise((resolve) => {
          chrome.declarativeContent.onPageChanged.removeRules(['stay'], () =>
            resolve(chrome.runtime.lastError?.message),
          )
        }),
    ),
  ).toMatch(/manifest/i)
  await d.guest("history.replaceState({}, '', '/fr')")
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await options.evaluate(() => chrome.runtime.id)
  const change = (op: 'enable' | 'disable') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await change('disable')
  await expect(button(d)).toHaveCount(0)
  await change('enable')
  await expect(button(d)).toBeVisible()
  await expect(button(d)).not.toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.replaceState({}, '', '/next')")
  await expect(button(d)).toHaveAttribute('aria-disabled', 'true')
})

test('an explicit tab setting wins over a page match until the next document', async ({
  desktop: d,
}) => {
  const options = await install(d)
  const pin = button(d)
  await send(options, 'add')
  await d.guest("history.replaceState({}, '', '/next')")
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await options.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    await chrome.action.enable()
    await chrome.action.disable(active.id)
    await chrome.action.disable()
  })
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.replaceState({}, '', '/next?travel')")
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest('location.reload()')
  await d.ready('A postcard from Rome')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
})

test('a same-document navigation starts and stops matching without exposing bookmark state', async ({
  desktop: d,
}) => {
  const options = await install(d)
  const pin = button(d)
  const add = (bookmarks: boolean) =>
    options.evaluate(
      (bookmarks) =>
        new Promise((resolve) => {
          const dc = chrome.declarativeContent
          dc.onPageChanged.addRules(
            [
              {
                conditions: [
                  new dc.PageStateMatcher(
                    bookmarks
                      ? { isBookmarked: false }
                      : { pageUrl: { pathEquals: '/next' }, css: ['.tour'] },
                  ),
                ],
                actions: [new dc.ShowAction()],
              },
            ],
            () => resolve(chrome.runtime.lastError?.message ?? 'OK'),
          )
        }),
      bookmarks,
    )
  expect(await add(true)).toMatch(/bookmarks permission/)
  expect(await add(false)).toBe('OK')
  await d.guest('document.body.classList.add("tour")')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest("history.pushState({}, '', '/next')")
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
  await d.guest('history.back()')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest('document.body.classList.remove("tour");history.forward()')
  await expect(pin).toHaveAttribute('aria-disabled', 'true')
  await d.guest('document.body.classList.add("tour")')
  await expect(pin).not.toHaveAttribute('aria-disabled', 'true')
})

test('the same package in two Profiles keeps independent rules and removal forgets only its own', async ({
  desktop: d,
}) => {
  const first = await install(d, undefined, undefined, true)
  const id = await first.evaluate(() => chrome.runtime.id)
  const [, studio] = (await d.snapshot()).profiles
  const p = d.page
  async function add() {
    const installed = await p.evaluate(async (profileId) => {
      const list = await window.arc.request('extensions', { op: 'add', manager: true, profileId })
      return list.find((item) => item.name === 'Notebook')?.id
    }, studio.id)
    expect(installed).toBe(id)
    const opening = d.app.waitForEvent('window')
    await p.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
      { profileId: studio.id, id },
    )
    const page = await opening
    await expect(page.getByText('Notebook settings')).toBeVisible()
    return page
  }
  expect(await send(first, 'add')).toMatchObject([{ id: 'travel' }])
  const second = await add()
  expect(await send(second, 'get')).toEqual([])
  expect(await send(second, 'add')).toMatchObject([{ id: 'travel' }])
  await focusNativeWindow(d, p)
  await p.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'remove', profileId, id }),
    { profileId: studio.id, id },
  )
  expect(await send(first, 'get')).toMatchObject([{ id: 'travel' }])
  const replacement = await add()
  expect(await send(replacement, 'get')).toEqual([])
  expect(await send(first, 'get')).toMatchObject([{ id: 'travel' }])
})
