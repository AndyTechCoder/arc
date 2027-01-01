import type { Page } from 'playwright'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { base, createHistoryFile, garden } from '../chromiumHistory'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'

async function settings(d: Desktop, profileId: string, id: string) {
  // A restored website and a child settings window can be created
  // together. Identify the extension document by its actual package.
  const current = () =>
    d.app.windows().find((page) => page.url() === 'chrome-extension://' + id + '/options.html')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
    { profileId, id },
  )
  await expect.poll(() => !!current()).toBe(true)
  const options = current()!
  await expect(options.getByText('Visit log')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return options
}

async function reviewer(
  d: Desktop,
  profileId: string,
  permission = true,
  worker = false,
  topSites = false,
) {
  const name = permission ? 'Reading log' : 'Notebook'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0',
    permissions: [...(permission ? ['history'] : []), ...(topSites ? ['topSites'] : [])],
    options_ui: { page: 'options.html', open_in_tab: false },
    background: worker ? { service_worker: 'worker.js' } : undefined,
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  if (worker)
    await writeFile(
      join(dir, 'worker.js'),
      topSites
        ? [
            'chrome.runtime.onMessage.addListener((_,sender,send) => {',
            '  chrome.topSites.get(sites => send({sites, error:chrome.runtime.lastError?.message}))',
            '  return true',
            '})',
          ].join('\n')
        : [
            'const seen = [], removed = []',
            'chrome.history.onVisited.addListener(item=>seen.push(item.url))',
            'chrome.history.onVisitRemoved.addListener(item=>removed.push(item))',
            'chrome.runtime.onMessage.addListener((url,_,send)=>{',
            '  chrome.history.search({text:""},rows=>{',
            '    chrome.history.getVisits({url},visits=>send({rows,visits,seen,removed}))',
            '  })',
            '  return true',
            '})',
          ].join('\n'),
    )
  await writeFile(join(dir, 'options.html'), '<!doctype html><title>History</title><p>Visit log</p>')
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const id = await d.page.evaluate(
    async ({ profileId, name }) => {
      const extensions = await window.arc.request('extensions', { op: 'add', profileId })
      return extensions.find((item) => item.name === name)!.id
    },
    { profileId, name },
  )
  return { id, options: await settings(d, profileId, id) }
}

const grant = (p: Page) => p.getByRole('switch', { name: 'Allow access to browsing history' })
const search = (p: Page) => p.evaluate(() => chrome.history.search({ text: '' }))
const checkVisits = (p: Page, url: string) => p.evaluate((url) => chrome.history.getVisits({ url }), url)
const denied = (p: Page) =>
  p.evaluate(async () => {
    try {
      await chrome.history.search({ text: '' })
      return false
    } catch {
      return true
    }
  })

test('a history extension needs a separate grant and sees only its own Profile, typed navigation, reloads and links', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const p = d.page
  const { id, options } = await reviewer(d, personal.id)
  await p.evaluate(
    (profileId) =>
      window.arc.request('visit', {
        profileId,
        count: true,
        page: { url: 'https://work.example/', title: 'Work' },
      }),
    studio.id,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await denied(options)).toBe(true)
  await d.open('arc://extensions/?id=' + id)
  const control = grant(p)
  await expect(control).toHaveAttribute('aria-checked', 'false')
  await control.click()
  await expect(control).toHaveAttribute('aria-checked', 'true')
  await d.snap(info.outputPath('history-access.png'))
  const first = await search(options)
  expect(first).toMatchObject([{ url: d.url, title: 'Hotel de Russie', visitCount: 1, typedCount: 1 }])
  expect(await checkVisits(options, d.url)).toMatchObject([{ id: first[0].id, transition: 'typed' }])
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  // Send the key to the focused page in both native and embedded modes.
  await d.guestKey('R', [primary])
  await expect
    .poll(() => checkVisits(options, d.url))
    .toMatchObject([{ transition: 'typed' }, { transition: 'reload' }])
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const reload = (await checkVisits(options, d.url))[1]
  expect(await checkVisits(options, d.url + 'next')).toMatchObject([
    { transition: 'link', referringVisitId: reload.visitId, isLocal: true },
  ])
  await d.restart()
  const restored = await settings(d, personal.id, id)
  expect((await search(restored)).find((row) => row.url === d.url)).toMatchObject({
    id: first[0].id,
    visitCount: 1,
    typedCount: 1,
  })
  await d.open('arc://extensions/?id=' + id)
  const reopened = grant(d.page)
  await expect(reopened).toHaveAttribute('aria-checked', 'true')
  await reopened.click()
  await expect(reopened).toHaveAttribute('aria-checked', 'false')
  expect(await denied(restored)).toBe(true)
})

test('an MV3 worker receives visit and deletion events only while authorized, callbacks return real rows', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId, true, true)
  const state = () => options.evaluate((url) => chrome.runtime.sendMessage(url), d.url)
  expect(await state()).toMatchObject({ seen: [], removed: [] })
  const access = (op: 'grantHistory' | 'revokeHistory') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await access('grantHistory')
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(state).toMatchObject({
    seen: [d.url],
    rows: [{ url: d.url, title: 'Hotel de Russie' }],
    visits: [{ transition: 'typed' }],
  })
  await d.page.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url: d.url,
  })
  const removed = [{ allHistory: false, urls: [d.url] }]
  await expect.poll(state).toMatchObject({ rows: [], visits: [], removed })
  await access('revokeHistory')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await access('grantHistory')
  expect(await state()).toMatchObject({ seen: [d.url], removed, rows: [{ url: d.url + 'elsewhere' }] })
})

test('an extension without history permission gets no module or approval control, removing an extension forgets its grant', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const ordinary = await reviewer(d, profileId, false)
  expect(await ordinary.options.evaluate(() => typeof chrome.history?.search)).toBe('undefined')
  await d.open('arc://extensions/?id=' + ordinary.id)
  await expect(d.page.getByText('No special permissions')).toBeVisible()
  await expect(grant(d.page)).toHaveCount(0)
  await expect(d.page.getByRole('switch', { name: 'Allow access to most visited sites' })).toHaveCount(0)
  const { id, options } = await reviewer(d, profileId)
  const change = (op: 'grantHistory' | 'remove') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await change('grantHistory')
  expect(await search(options)).toEqual([])
  await change('remove')
  const again = await reviewer(d, profileId)
  expect(again.id).toBe(id)
  expect(await denied(again.options)).toBe(true)
})

test('history edits require a fresh native approval, show the extension and preserve unrelated visits', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const site = 'https://reading.example/articles'
  const other = 'https://reading.example/other'
  await d.app.evaluate(({ dialog }) => {
    const reviews: Electron.MessageBoxOptions[] = []
    Reflect.set(globalThis, 'reviews', reviews)
    dialog.showMessageBox = async (
      owner: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      const message = options ?? (owner as Electron.MessageBoxOptions)
      reviews.push(message)
      return { response: reviews.length === 1 ? 0 : 1, checkboxChecked: false }
    }
  })
  const add = (url: string) => options.evaluate((url) => chrome.history.addUrl({ url }), url)
  await expect(add(site)).rejects.toThrow()
  expect(await checkVisits(options, site)).toEqual([])
  await add(site)
  await add(other)
  await d.page.evaluate(
    ({ profileId, url }) =>
      window.arc.request('visit', {
        profileId,
        count: false,
        page: { url, title: 'Café della Vittoria' },
      }),
    { profileId, url: other },
  )
  const matches = await options.evaluate(() =>
    Promise.all(
      ['CAFÉ', 'reading.example', 'No matches'].map((text) => chrome.history.search({ text })),
    ),
  )
  expect(matches.map((rows) => rows.length)).toEqual([1, 2, 0])
  expect(matches[0][0].title).toBe('Café della Vittoria')
  expect(await search(options)).toHaveLength(3)
  const [visit] = await checkVisits(options, site)
  expect(visit.transition).toBe('link')
  const recorded = visit.visitTime!
  await options.evaluate(
    (at) => chrome.history.deleteRange({ startTime: at, endTime: at + 1 }),
    recorded,
  )
  expect(await checkVisits(options, site)).toEqual([])
  expect(await checkVisits(options, other)).toHaveLength(1)
  await options.evaluate((url) => chrome.history.deleteUrl({ url }), other)
  expect(await search(options)).toMatchObject([{ url: d.url }])
  await options.evaluate(() => chrome.history.deleteAll())
  expect(await search(options)).toEqual([])
  const reviews = await d.app.evaluate(
    () => Reflect.get(globalThis, 'reviews') as Electron.MessageBoxOptions[],
  )
  expect(reviews.map((r) => r.buttons?.[1])).toEqual([
    'Add Visit',
    'Add Visit',
    'Add Visit',
    'Delete Visits',
    'Delete Visits',
    'Delete All History',
  ])
  expect(reviews[0].detail).toBe(site)
  for (const item of reviews) {
    expect(item.message).toContain('Reading log')
    expect(item.defaultId).toBe(0)
    expect(item.cancelId).toBe(0)
  }
})

test('revoking history access while an extension deletion waits invalidates that decision', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId)
  const access = (op: 'grantHistory' | 'revokeHistory') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await access('grantHistory')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () =>
      new Promise((resolve) =>
        Reflect.set(globalThis, 'review', () => resolve({ response: 1, checkboxChecked: false })),
      )
  })
  const removal = options.evaluate(() =>
    chrome.history.deleteAll().then(
      () => true,
      () => false,
    ),
  )
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'review')))
    .toBe('function')
  await access('revokeHistory')
  await access('grantHistory')
  await d.app.evaluate(() => Reflect.get(globalThis, 'review')())
  expect(await removal).toBe(false)
  expect(await search(options)).toMatchObject([{ url: d.url }])
})

test('most visited sites have an independent grant, work in a worker and a window, and follow deletions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const p = d.page
  const { id, options } = await reviewer(d, personal.id, true, true, true)
  const service = () => options.evaluate(() => chrome.runtime.sendMessage('sites'))
  const fromPage = () => options.evaluate(() => chrome.topSites.get())
  const permissionError = () =>
    options.evaluate(async () => {
      try {
        await chrome.topSites.get()
        return false
      } catch {
        return true
      }
    })
  await p.evaluate(
    (profileId) =>
      window.arc.request('visit', {
        profileId,
        transition: 'typed',
        count: true,
        page: { url: 'https://work.example/', title: 'Work' },
      }),
    studio.id,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open('arc://extensions/?id=' + id)
  const allow = p.getByRole('switch', { name: 'Allow access to most visited sites' })
  await expect(allow).toHaveAttribute('aria-checked', 'false')
  expect(await permissionError()).toBe(true)
  await grant(p).click()
  await expect(grant(p)).toHaveAttribute('aria-checked', 'true')
  expect(await permissionError()).toBe(true)
  expect((await service()).error).toMatch(/most visited sites/i)
  await grant(p).click()
  await expect(grant(p)).toHaveAttribute('aria-checked', 'false')
  await allow.click()
  await expect(allow).toHaveAttribute('aria-checked', 'true')
  await d.snap(info.outputPath('most-visited-sites.png'))
  expect(await denied(options)).toBe(true)
  const expected = [{ url: d.url, title: 'Hotel de Russie' }]
  expect(await fromPage()).toEqual(expected)
  expect(await service()).toEqual({ sites: expected })
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId: personal.id,
    url: d.url,
  })
  expect(await service()).toEqual({ sites: [] })
  await allow.click()
  await expect(allow).toHaveAttribute('aria-checked', 'false')
  expect(await permissionError()).toBe(true)
})

test('an extension declaring only topSites has no full history and loses access on removal', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId, false, false, true)
  await d.open('arc://extensions/?id=' + id)
  const allow = d.page.getByRole('switch', { name: 'Allow access to most visited sites' })
  await expect(allow).toHaveAttribute('aria-checked', 'false')
  await expect(grant(d.page)).toHaveCount(0)
  await allow.click()
  await expect(allow).toHaveAttribute('aria-checked', 'true')
  expect(await options.evaluate(() => typeof chrome.history?.search)).toBe('undefined')
  expect(await options.evaluate(() => chrome.topSites.get())).toEqual([])
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'remove', profileId, id }),
    { profileId, id },
  )
  const reinstalled = await reviewer(d, profileId, false, false, true)
  expect(reinstalled.id).toBe(id)
  await expect(reinstalled.options.evaluate(() => chrome.topSites.get())).rejects.toThrow()
})

test('approved extension history preserves referring visits and locality after importing several batches', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const path = join(d.profile, 'Synthetic History')
  createHistoryFile(path, 512)
  const file = new DatabaseSync(path)
  try {
    file.exec(`
      ALTER TABLE visits ADD COLUMN from_visit INTEGER;
      ALTER TABLE visits ADD COLUMN originator_cache_guid TEXT;
      UPDATE visits SET from_visit=1 WHERE id=5;
      UPDATE visits SET from_visit=5, originator_cache_guid='synthetic-device-tag' WHERE id=6;
      UPDATE visits SET from_visit=6 WHERE id>13;
    `)
  } finally {
    file.close()
  }
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, path)
  const count = await d.page.evaluate(async (profileId) => {
    const ticket = crypto.randomUUID()
    await window.arc.request('chooseHistory', ticket)
    return window.arc.request('importHistory', { ticket, profileId })
  }, profileId)
  expect(count).toMatchObject({ stopped: false, processed: 516, added: 516, linksChecked: 514 })
  await d.restart()
  const { id, options } = await reviewer(d, profileId)
  expect(await denied(options)).toBe(true)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  const rome = 'https://journals.example/rome'
  const gardens = await checkVisits(options, garden)
  const [first, second] = await checkVisits(options, rome)
  const start = gardens.find((v) => v.visitTime === base)!
  expect(first).toMatchObject({ referringVisitId: start.visitId, isLocal: true })
  expect(second).toMatchObject({ referringVisitId: first.visitId, isLocal: false })
  expect(gardens.filter((v) => v.referringVisitId === second.visitId)).toHaveLength(512)
  await d.page.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url: rome,
  })
  expect(await checkVisits(options, rome)).toEqual([])
  expect((await checkVisits(options, garden)).every((v) => v.referringVisitId === '0')).toBe(true)
})

test('History does not invent a referring visit for a link with no referrer or a typed destination', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('#link').rel='noreferrer'")
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  expect(await d.guest('document.referrer')).toBe('')
  await expect
    .poll(() => checkVisits(options, d.url + 'next'))
    .toMatchObject([{ referringVisitId: '0' }])
  await d.guestKey('L', [primary])
  const bar = d.page.locator('.command input')
  await bar.fill(d.url + 'elsewhere')
  await bar.press('Enter')
  await d.ready('Around Rome')
  await expect
    .poll(() => checkVisits(options, d.url + 'elsewhere'))
    .toMatchObject([{ referringVisitId: '0', transition: 'typed' }])
})

test('a visit from a typed page changes its rank without adding the link or a redirect to Top Sites', async ({
  desktop: d,
}) => {
  const server = createServer((req, res) => {
    if (req.url === '/jump') {
      res.writeHead(302, { Location: '/arrived' })
      res.end()
      return
    }
    const title = req.url?.slice(1) || 'Home'
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(
      '<!doctype html><title>' +
        title +
        '</title><a id="via" href="/jump">via redirect</a><a id="link" href="/detail">read</a>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  try {
    await d.skip()
    const profileId = (await d.snapshot()).profiles[0].id
    const { id, options } = await reviewer(d, profileId, true, false, true)
    await d.page.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { op: 'grantTopSites', profileId, id }),
      { profileId, id },
    )
    const bar = () =>
      d.page.evaluate((profileId) => window.arc.request('commandSites', profileId), profileId)
    const sites = () =>
      options.evaluate(async () => (await chrome.topSites.get()).map((page) => page.url))
    const row = (name: string) => d.page.locator('.today .side-row.tab').filter({ hasText: name })
    for (const name of ['Coast', 'City', 'Hills']) {
      await d.open(origin + '/' + name)
      await d.ready(name)
    }
    const initial = ['Hills', 'City', 'Coast'].map((name) => origin + '/' + name)
    await expect.poll(bar).toEqual(initial)
    await row('City').click()
    await d.ready('City')
    await d.guestClick('#via')
    await d.ready('arrived')
    expect(await sites()).toEqual(initial)
    await row('Coast').click()
    await d.ready('Coast')
    await d.guestClick('#link')
    await d.ready('detail')
    const after = [initial[2], initial[0], initial[1]]
    await expect.poll(bar).toEqual(after)
    expect(await sites()).toEqual(after)
    expect(await denied(options)).toBe(true)
    await d.page.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
      profileId,
      url: origin + '/detail',
    })
    await expect.poll(sites).toEqual(initial)
    expect(await bar()).toEqual(initial)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('Back retains the original history transition without adding autocomplete credit', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  const kinds = (path: string) =>
    checkVisits(options, d.url + path).then((rows) => rows.map((row) => row.transition))
  const article = () =>
    options.evaluate(
      async (url) => (await chrome.history.search({ text: '' })).find((item) => item.url === url),
      d.url + 'typed',
    )
  await d.open(d.url + 'typed')
  await d.ready('A postcard from Rome')
  await expect.poll(article).toMatchObject({ typedCount: 1, visitCount: 1 })
  await d.guest("location.assign('/elsewhere');true")
  await d.ready('Around Rome')
  await d.guest('history.back();true')
  await d.ready('A postcard from Rome')
  await expect.poll(() => kinds('typed')).toEqual(['typed', 'typed'])
  await d.guest("location.hash='go';true")
  await expect.poll(() => kinds('typed#go')).toEqual(['link'])
  await d.guest('history.back();true')
  await expect.poll(() => kinds('typed')).toEqual(['typed', 'typed', 'typed'])
  await expect.poll(article).toMatchObject({ typedCount: 1, visitCount: 3 })
  await d.guest('history.forward();true')
  await expect.poll(() => kinds('typed#go')).toEqual(['link', 'link'])
  await d.page.locator('.address-body').click()
  await d.enter(d.url + 'typed')
  await expect.poll(() => kinds('typed')).toEqual(['typed', 'typed', 'typed', 'typed'])
  await expect.poll(article).toMatchObject({ typedCount: 2, visitCount: 4 })
})

test('history sees a submitted form again on Forward and a reload replaces its label', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  const kinds = (path: string) =>
    checkVisits(options, d.url + path).then((rows) => rows.map((row) => row.transition))
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.body.innerHTML='<form action="/found"><button>Go</button></form>';true`)
  await d.guestClick('button')
  await d.ready('A postcard from Rome')
  await expect.poll(() => kinds('found?')).toEqual(['form_submit'])
  await d.guest('history.back();true')
  await d.ready('Hotel de Russie')
  await d.guest('history.forward();true')
  await d.ready('A postcard from Rome')
  await expect.poll(() => kinds('found?')).toEqual(['form_submit', 'form_submit'])
  await d.guest('location.reload();true').catch(() => {})
  await expect.poll(() => kinds('found?')).toEqual(['form_submit', 'form_submit', 'reload'])
  await d.ready('A postcard from Rome')
  await d.guest(
    `document.body.innerHTML='<form method="post" action="/redirect"></form>';document.forms[0].submit();true`,
  )
  await d.ready('Italian Gardens')
  await expect.poll(() => kinds('next')).toEqual(['form_submit'])
  await d.guest('history.back();true')
  await d.ready('A postcard from Rome')
  await expect.poll(() => kinds('found?')).toEqual(['form_submit', 'form_submit', 'reload', 'reload'])
  await expect.poll(() => kinds('redirect')).toEqual([])
})

test('typed redirects retain their kind after restart even before a history extension is installed', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.open(d.url + 'redirect')
  await d.ready('Italian Gardens')
  await d.guest("location.assign('/elsewhere');true")
  await d.ready('Around Rome')
  await d.guest('history.back();true')
  await d.ready('Italian Gardens')
  const url = d.url + 'next'
  const ranked = () =>
    d.page.evaluate(
      async ({ profileId, url }) =>
        (
          await window.arc.request('history', { profileId, query: 'Italian Gardens', ranked: true })
        ).find((row) => row.url === url),
      { profileId, url },
    )
  await expect.poll(ranked).toMatchObject({ typedCount: 0, visits: 2 })
  await d.restart()
  await expect.poll(ranked).toMatchObject({ typedCount: 0, visits: 2 })
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  const kinds = (url: string) =>
    checkVisits(options, url).then((rows) => rows.map((row) => row.transition))
  await expect.poll(() => kinds(url)).toEqual(['typed', 'typed', 'reload'])
  await d.guest('history.forward();true')
  await d.ready('Around Rome')
  await expect.poll(() => kinds(d.url + 'elsewhere')).toEqual(['link', 'reload'])
  await d.guest('history.back();true')
  await d.ready('Italian Gardens')
  await expect.poll(() => kinds(url)).toEqual(['typed', 'typed', 'reload', 'reload'])
  await expect.poll(ranked).toMatchObject({ typedCount: 0, visits: 2 })
  expect(await checkVisits(options, d.url + 'redirect')).toEqual([])
})

test('restarting a one-page tab twice records reloads without increasing its visit count', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.open()
  await d.ready('Hotel de Russie')
  const ranked = () =>
    d.page.evaluate(
      async ({ profileId, url }) =>
        (
          await window.arc.request('history', { profileId, query: 'Hotel de Russie', ranked: true })
        ).find((row) => row.url === url),
      { profileId, url: d.url },
    )
  await expect.poll(ranked).toMatchObject({ typedCount: 1, visits: 1 })
  for (let i = 0; i < 2; i++) {
    await d.restart()
    await d.ready('Hotel de Russie')
    await expect.poll(ranked).toMatchObject({ typedCount: 1, visits: 1 })
  }
  const { id, options } = await reviewer(d, profileId)
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'grantHistory', profileId, id }),
    { profileId, id },
  )
  expect(await checkVisits(options, d.url)).toMatchObject([
    { transition: 'typed' },
    { transition: 'reload' },
    { transition: 'reload' },
  ])
})
