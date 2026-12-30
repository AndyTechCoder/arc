import { test, expect } from './browser'
import { notebook } from './notebook'

const missing = 2147483601
const noTab = 'No tab with id: ' + missing + '.'
const noWindow = 'No window with id: ' + missing + '.'

test('bulk tab removal stops at the first missing ID and leaves later tabs in place', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const open = () =>
    panel.evaluate(async (url) => (await chrome.tabs.create({ url, active: false })).id!, d.url + 'next')
  const ids = () => panel.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id))
  const remove = (tabs: number[]) =>
    panel.evaluate(
      (ids) =>
        chrome.tabs.remove(ids).then(
          () => 'ok',
          (e: Error) => e.message,
        ),
      tabs,
    )
  const a = await open()
  const b = await open()
  const c = await open()
  const error = await remove([a, missing, b, c])
  await expect.poll(ids).not.toContain(a)
  expect(await ids()).toEqual(expect.arrayContaining([b, c]))
  expect(error).toBe(noTab)
  expect(await remove([b, b, c])).toBe('No tab with id: ' + b + '.')
  await expect.poll(ids).not.toContain(b)
  expect(await ids()).toContain(c)
  // Type errors are rejected before even the first close is issued.
  expect(
    await panel.evaluate(async (id) => {
      try {
        await chrome.tabs.remove([id, 'wrong type' as unknown as number])
        return false
      } catch {
        return true
      }
    }, c),
  ).toBe(true)
  expect(await ids()).toContain(c)
  expect(await remove([])).toBe('ok')
  await d.ready('Hotel de Russie')
})

test('missing tabs and windows report errors to the extension page and worker without closing the browser', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener((id, _, reply) => {
      const result = []
      const check = (api, target) => new Promise(resolve=>api(target,(...args)=>{
        result.push([args.length, chrome.runtime.lastError?.message ?? null])
        resolve()
      }))
      check(chrome.tabs.get,id).then(()=>check(chrome.tabs.remove,id))
        .then(()=>check(chrome.windows.remove,id))
        .then(()=>check(chrome.tabs.remove,[]))
        .then(()=>reply([...result,!!chrome.runtime.lastError]))
      return true
    })
  `,
  )
  const result = await panel.evaluate(async (id) => {
    const failure = (request: Promise<unknown>) =>
      request.then(
        () => 'ok',
        (e: Error) => e.message,
      )
    const errors = await Promise.all([
      failure(chrome.tabs.remove(id)),
      failure(chrome.tabs.get(id)),
      failure(chrome.windows.remove(id)),
      failure(chrome.tabs.update(id, { active: true })),
    ])
    const callback = await new Promise((resolve) =>
      chrome.tabs.remove(id, (...args: unknown[]) =>
        resolve([args.length, chrome.runtime.lastError?.message]),
      ),
    )
    return {
      errors,
      callback,
      worker: await chrome.runtime.sendMessage(id),
      leaked: !!chrome.runtime.lastError,
    }
  }, missing)
  expect(result).toEqual({
    errors: [noTab, noTab, noWindow, noTab],
    callback: [0, noTab],
    worker: [[0, noTab], [0, noTab], [0, noWindow], [0, null], false],
    leaked: false,
  })
  await d.ready('Hotel de Russie')
})

test('closing a window needs an explicit ID and successful tab removal has an empty callback', async ({
  desktop: d,
}) => {
  const panel = await notebook(d)
  const windows = () => panel.evaluate(async () => (await chrome.windows.getAll()).map((w) => w.id))
  const before = await windows()
  expect(before).toHaveLength(1)
  expect(
    await panel.evaluate(async () => {
      const errors = []
      for (const id of [undefined, chrome.windows.WINDOW_ID_CURRENT, '0', 2.5]) {
        try {
          await chrome.windows.remove(id as number)
          errors.push(false)
        } catch {
          errors.push(true)
        }
      }
      return errors
    }),
  ).toEqual([true, true, true, true])
  expect(await windows()).toEqual(before)
  const id = await panel.evaluate(
    async (url) => (await chrome.tabs.create({ url, active: false })).id!,
    d.url + 'next',
  )
  const args = await panel.evaluate(
    (target) =>
      new Promise((resolve) =>
        chrome.tabs.remove(target, (...args: unknown[]) =>
          resolve([args.length, !!chrome.runtime.lastError]),
        ),
      ),
    id,
  )
  expect(args).toEqual([0, false])
  await expect
    .poll(() => panel.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id)))
    .not.toContain(id)
  await d.ready('Hotel de Russie')
})
