import { readFile } from 'node:fs/promises'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook, installNotebook } from './notebook'

const worker =
  'chrome.runtime.onMessage.addListener((op,_sender,send)=>{' +
  'const api=chrome.browsingData;if(!api?.settings){send("absent");return}' +
  'if(op==="settings"){api.settings(result=>send(chrome.runtime.lastError?"denied":result));return true}' +
  'api.removeHistory(op,function(){send([arguments.length,chrome.runtime.lastError?.message??"done"])});return true' +
  '})'

async function review(d: Desktop, approve = false) {
  await d.app.evaluate(({ dialog }, approve) => {
    const prompts: Electron.MessageBoxOptions[] = []
    Reflect.set(globalThis, 'requestsForRemoval', prompts)
    dialog.showMessageBox = async (
      owner: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      prompts.push(options ?? (owner as Electron.MessageBoxOptions))
      return { response: approve ? 1 : 0, checkboxChecked: false }
    }
  }, approve)
  return () =>
    d.app.evaluate(() => Reflect.get(globalThis, 'requestsForRemoval') as Electron.MessageBoxOptions[])
}
const history = (d: Desktop, profileId: string) =>
  d.page.evaluate(
    async (profileId) => (await window.arc.request('history', { profileId })).map((row) => row.url),
    profileId,
  )
async function visit(d: Desktop, profileId: string, url: string) {
  await d.page.evaluate(
    ({ profileId, url }) =>
      window.arc.request('visit', { profileId, page: { url, title: 'Reading' }, count: true }),
    { profileId, url },
  )
}

test('browsing data is absent in an extension page and worker without its own permission', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['history', 'downloads'])
  expect(await page.evaluate(() => typeof chrome.browsingData?.settings)).toBe('undefined')
  expect(await page.evaluate(() => chrome.runtime.sendMessage('settings'))).toBe('absent')
})

test('browsingData settings and reviewed history changes stay within the requested time and Profile', async ({
  desktop: d,
}) => {
  const options = await notebook(d, true, worker, ['browsingData'])
  const [work, studio] = (await d.snapshot()).profiles
  await focusNativeWindow(d, d.page)
  const settings = await options.evaluate(() => chrome.browsingData.settings())
  expect(settings).toMatchObject({
    options: { originTypes: { unprotectedWeb: true, extension: false, protectedWeb: false } },
    dataToRemove: { history: true, cookies: false },
    dataRemovalPermitted: { formData: false, passwords: false },
  })
  expect(await options.evaluate(() => chrome.runtime.sendMessage('settings'))).toMatchObject({
    dataToRemove: settings.dataToRemove,
  })
  const earlier = 'https://first.example/visit'
  const recent = 'https://second.example/visit'
  await visit(d, work.id, earlier)
  await visit(d, studio.id, recent)
  await expect.poll(() => history(d, work.id)).toContain(earlier)
  const since = await d.app.evaluate(() => Date.now())
  await visit(d, work.id, recent)
  await expect.poll(() => history(d, work.id)).toContain(recent)
  const cancelled = await review(d)
  const error = await options.evaluate(() => chrome.runtime.sendMessage({}))
  expect(error).toEqual([0, expect.stringMatching(/cancel/i)])
  expect(await history(d, work.id)).toContain(recent)
  expect(await cancelled()).toMatchObject([
    {
      message: expect.stringContaining('Notebook'),
      detail: expect.stringContaining('All time'),
      cancelId: 0,
      defaultId: 0,
    },
  ])
  expect((await cancelled())[0].message).toContain(work.name)
  const accepted = await review(d, true)
  expect(await options.evaluate((since) => chrome.runtime.sendMessage({ since }), since)).toEqual([
    0,
    'done',
  ])
  expect(await history(d, work.id)).not.toContain(recent)
  expect(await history(d, work.id)).toContain(earlier)
  expect(await history(d, studio.id)).toContain(recent)
  const answers = await accepted()
  expect(answers).toHaveLength(1)
  expect(answers[0].detail).toContain('Since ')
  expect(answers[0].detail).toContain('including imported visits')
  expect(answers[0].detail).not.toContain(recent)
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.guest('document.querySelector("#file").click()')
  const download = () =>
    d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads[0])
  await expect.poll(async () => (await download())?.state).toBe('completed')
  const file = await download()
  await options.evaluate(() =>
    chrome.browsingData.remove({ since: 0 }, { history: true, downloads: true }),
  )
  expect(await history(d, work.id)).toEqual([])
  expect(await history(d, studio.id)).toContain(recent)
  expect((await accepted())[1].detail).toContain('Files stay on disk.')
  expect(await download()).toBeUndefined()
  expect(await readFile(file.path, 'utf8')).toBe('Travel journal')
})

test('cache requests preserve offline data and filtered deletion cannot reach another site or the extension', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, worker, ['browsingData'])
  await focusNativeWindow(d, d.page)
  const prompts = await review(d, true)
  await options.evaluate(() => localStorage.setItem('test', 'extension'))
  const origin = new URL(d.url).origin
  await d.guest(
    "localStorage.setItem('test','first');document.cookie='fixture=one; Path=/';caches.open('fixture').then(()=>true)",
  )
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.open(other)
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('location.href')).toBe(other)
  await d.guest(
    "localStorage.setItem('test','second');document.cookie='fixture=two; Path=/';caches.open('fixture').then(()=>true)",
  )
  const state = () =>
    d.guest("caches.has('fixture').then(cached=>[localStorage.getItem('test'),document.cookie,cached])")
  await expect(
    options.evaluate(() => chrome.browsingData.remove({ origins: [] }, { cookies: true })),
  ).rejects.toThrow()
  await expect(
    options.evaluate(() => chrome.browsingData.remove({}, { passwords: true, history: true })),
  ).rejects.toThrow()
  await expect(
    options.evaluate(() => chrome.browsingData.removeCookies({ since: 42 })),
  ).rejects.toThrow()
  await expect(
    options.evaluate((origin) => chrome.browsingData.removeCache({ origins: [origin] }), origin),
  ).rejects.toThrow()
  expect(
    await options.evaluate(
      () =>
        new Promise((resolve) =>
          chrome.browsingData.removeFormData({}, () => resolve(chrome.runtime.lastError?.message)),
        ),
    ),
  ).toMatch(/cannot be removed/)
  expect(await prompts()).toHaveLength(0)
  const cached = () => d.guest('fetch("/cached").then(r=>r.text())')
  const hit = await cached()
  expect(await cached()).toBe(hit)
  await options.evaluate(() => chrome.browsingData.removeCache({}))
  expect(await cached()).not.toBe(hit)
  expect(await state()).toEqual(['second', 'fixture=two', true])
  await options.evaluate(
    (origin) => chrome.browsingData.remove({ origins: [origin] }, { cookies: true, localStorage: true }),
    origin,
  )
  expect(await state()).toEqual(['second', 'fixture=two', true])
  expect((await prompts())[1].detail).toContain(origin)
  expect((await prompts())[1].detail).toContain('including its subdomains')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(await state()).toEqual([null, '', true])
  await options.evaluate(
    (origin) => chrome.browsingData.removeCacheStorage({ origins: [origin] }),
    origin,
  )
  expect(await state()).toEqual([null, '', false])
  await d.guest("localStorage.setItem('test','kept');caches.open('fixture').then(()=>true)")
  await d.open(other + 'next')
  await d.ready('Italian Gardens')
  expect(await state()).toEqual(['second', 'fixture=two', true])
  await options.evaluate(
    (origin) =>
      chrome.browsingData.remove(
        { excludeOrigins: [origin] },
        { cache: true, cacheStorage: true, localStorage: true },
      ),
    origin,
  )
  await expect.poll(state).toEqual([null, 'fixture=two', false])
  expect(await options.evaluate(() => localStorage.getItem('test'))).toBe('extension')
  await d.open(d.url + 'kept')
  await expect.poll(() => d.guest('location.origin')).toBe(origin)
  expect(await state()).toEqual(['kept', '', true])
})

test('revoking and restoring optional browsingData invalidates an outstanding deletion', async ({
  desktop: d,
}) => {
  await d.skip()
  const options = await installNotebook(d, {
    search: ['storage'],
    worker,
    optional: ['browsingData'],
    openPage: true,
  })
  const profile = (await d.snapshot()).profiles[0].id
  await focusNativeWindow(d, d.page)
  const permission = { permissions: ['browsingData'] }
  expect(await options.evaluate(() => chrome.runtime.sendMessage('settings'))).toBe('absent')
  expect(await options.evaluate(() => typeof chrome.browsingData)).toBe('undefined')
  const grant = async () => {
    const result = options.evaluate((right) => chrome.permissions.request(right), permission)
    const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
    await expect(sheet).toContainText('ask before deleting')
    const allow = sheet.getByRole('button', { name: 'Allow', exact: true })
    await expect(allow).toBeEnabled()
    await allow.click()
    expect(await result).toBe(true)
  }
  await grant()
  await expect.poll(() => options.evaluate(() => typeof chrome.browsingData?.settings)).toBe('function')
  const saved = await options.evaluateHandle(() => chrome.browsingData)
  await expect
    .poll(() => options.evaluate(() => chrome.runtime.sendMessage('settings')))
    .toMatchObject({
      dataToRemove: { history: true },
    })
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () =>
      new Promise((resolve) =>
        Reflect.set(globalThis, 'eraseDecision', () => resolve({ response: 1, checkboxChecked: false })),
      )
  })
  const pending = options.evaluate(() =>
    chrome.browsingData.removeHistory({}).then(
      () => true,
      () => false,
    ),
  )
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'eraseDecision')))
    .toBe('function')
  await expect(options.evaluate(() => chrome.browsingData.removeHistory({}))).rejects.toThrow()
  expect(await options.evaluate((right) => chrome.permissions.remove(right), permission)).toBe(true)
  await grant()
  await d.app.evaluate(() => Reflect.get(globalThis, 'eraseDecision')())
  expect(await pending).toBe(false)
  expect(await history(d, profile)).toContain(d.url)
  expect(
    await options.evaluate(() => chrome.permissions.remove({ permissions: ['browsingData'] })),
  ).toBe(true)
  await expect.poll(() => options.evaluate(() => typeof chrome.browsingData)).toBe('undefined')
  await expect.poll(() => options.evaluate(() => chrome.runtime.sendMessage('settings'))).toBe('absent')
  await expect(saved.evaluate((api) => api.settings())).rejects.toThrow(/browsingData permission/)
  await expect(saved.evaluate((api) => api.removeHistory({}))).rejects.toThrow(/browsingData permission/)
  await saved.dispose()
})
