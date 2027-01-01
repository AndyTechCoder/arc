import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from 'playwright'
import { test, expect, type Desktop } from './browser'
import { installNotebook, notebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'

type Visit = {
  kind: string
  tabId: number
  sourceTabId?: number
  url: string
  frameId: number
  parentFrameId: number
  documentId?: string
  parentDocumentId?: string
  frameType: string
  error?: string
}
const documentToken = /^[0-9A-F]{32}$/
function singleFrame({
  frameId: _frame,
  processId: _process,
  ...detail
}: chrome.webNavigation.GetAllFrameResultDetails) {
  return detail
}
const activeTab = (panel: Page) =>
  panel.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id!)
const frames = (panel: Page, tabId: number) =>
  panel.evaluate(async (tabId) => (await chrome.webNavigation.getAllFrames({ tabId })) ?? [], tabId)
const visits = (panel: Page) =>
  panel.evaluate(() => JSON.parse(document.body.dataset.visits ?? '[]') as Visit[])
async function observe(panel: Page) {
  await panel.evaluate(() => {
    const log: object[] = []
    const record = (kind: string) => (details: object) => {
      log.push({ kind, ...details })
      document.body.dataset.visits = JSON.stringify(log)
    }
    const nav = chrome.webNavigation
    nav.onBeforeNavigate.addListener(record('before'))
    nav.onCommitted.addListener(record('commit'))
    nav.onDOMContentLoaded.addListener(record('dom'))
    nav.onCompleted.addListener(record('done'))
    nav.onHistoryStateUpdated.addListener(record('history'))
    nav.onReferenceFragmentUpdated.addListener(record('fragment'))
    nav.onCreatedNavigationTarget.addListener(record('target'))
    nav.onErrorOccurred.addListener(record('error'))
  })
}

test('webNavigation assigns live document IDs, keeps fragments separate and replaces the ID on reload', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const id = await activeTab(panel)
  const [first] = await frames(panel, id)
  expect(first).toMatchObject({
    url: d.url,
    frameId: 0,
    frameType: 'outermost_frame',
    parentFrameId: -1,
    errorOccurred: false,
    documentId: expect.stringMatching(documentToken),
  })
  await observe(panel)
  await d.guest("location.hash='one';true")
  await expect
    .poll(() => visits(panel))
    .toMatchObject([{ kind: 'fragment', url: d.url + '#one', documentId: first.documentId }])
  await d.guest("history.pushState({},'', '/next?view=1#two');true")
  const url = d.url + 'next?view=1#two'
  await expect
    .poll(async () => (await visits(panel)).at(-1))
    .toMatchObject({ kind: 'history', tabId: id, frameId: 0, documentId: first.documentId, url })
  expect(await frames(panel, id)).toEqual([{ ...first, url }])
  await d.guest('location.reload();true').catch(() => {})
  await expect
    .poll(async () => (await visits(panel)).map((v) => v.kind))
    .toEqual(['fragment', 'history', 'before', 'commit', 'dom', 'done'])
  const [next] = await frames(panel, id)
  expect(next.documentId).toMatch(documentToken)
  expect(next.documentId).not.toBe(first.documentId)
  for (const entry of (await visits(panel)).slice(-3))
    expect(entry).toMatchObject({ tabId: id, frameId: 0, documentId: next.documentId, url })
  const byId = (value: string) =>
    panel.evaluate(
      (documentId) =>
        chrome.webNavigation.getFrame({ documentId } as unknown as chrome.webNavigation.GetFrameDetails),
      value,
    )
  expect(await byId(first.documentId)).toBeNull()
  expect(await byId(next.documentId)).toEqual(singleFrame(next))
  expect(await byId(next.documentId.toLowerCase())).toEqual(singleFrame(next))
  await expect(byId('not-a-document')).rejects.toThrow('Invalid documentId')
  expect(
    await panel.evaluate(
      () =>
        new Promise((resolve) =>
          chrome.webNavigation.getFrame({} as chrome.webNavigation.GetFrameDetails, (result) =>
            resolve([result, chrome.runtime.lastError?.message]),
          ),
        ),
    ),
  ).toEqual([undefined, expect.stringContaining('Either documentId')])
  expect(await panel.evaluate(() => chrome.runtime.lastError)).toBeUndefined()
})

test('webNavigation reports the child URL and its parent once, then forgets a removed frame', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const tabId = await activeTab(panel)
  await observe(panel)
  await d.guest(`new Promise(resolve=>{
    window.article=document.createElement('iframe')
    article.src='/next'
    article.onload=()=>resolve(true)
    document.body.append(article)
  })`)
  const list = await frames(panel, tabId)
  expect(list).toHaveLength(2)
  const [top, child] = list
  expect(child).toMatchObject({
    url: d.url + 'next',
    frameType: 'sub_frame',
    documentId: expect.stringMatching(documentToken),
    parentDocumentId: top.documentId,
    parentFrameId: 0,
  })
  expect(child.frameId).toBeGreaterThan(0)
  expect(child.documentId).not.toBe(top.documentId)
  const read = () =>
    panel.evaluate((query) => new Promise((resolve) => chrome.webNavigation.getFrame(query, resolve)), {
      tabId,
      frameId: child.frameId,
    })
  expect(await read()).toEqual(singleFrame(child))
  await d.guest("article.contentWindow.location.hash='story';true")
  await expect.poll(async () => (await visits(panel)).at(-1)?.kind).toBe('fragment')
  const rows = (await visits(panel)).filter((e) => e.frameId === child.frameId)
  expect(rows.map((e) => e.kind)).toEqual(['before', 'commit', 'dom', 'done', 'fragment'])
  for (const row of rows.slice(1))
    expect(row).toMatchObject({
      tabId,
      frameId: child.frameId,
      documentId: child.documentId,
      parentFrameId: 0,
      parentDocumentId: top.documentId,
      url: child.url + (row.kind === 'fragment' ? '#story' : ''),
    })
  await d.guest('article.remove();true')
  await expect.poll(read).toBeNull()
  expect(await frames(panel, tabId)).toEqual([top])
})

test('webNavigation cannot inspect a tab through a package without its declared permission', async ({
  desktop: d,
}) => {
  const first = await notebook(d, false, undefined, ['tabs'])
  const id = await activeTab(first)
  const panel = await installNotebook(d, { name: 'Pages', search: ['webNavigation'] })
  await observe(panel)
  const available = await first.evaluate(() => !!chrome.webNavigation)
  if (available) await observe(first)
  await d.guest("location.hash='calm';true")
  await expect.poll(async () => (await visits(panel)).length).toBeGreaterThan(0)
  if (available) {
    expect(await frames(first, id)).toEqual([])
    expect(
      await first.evaluate((tabId) => chrome.webNavigation.getFrame({ tabId, frameId: 0 }), id),
    ).toBeNull()
    expect(await visits(first)).toEqual([])
  }
})

test('webNavigation links a real new tab to its opener without inventing a target for an ordinary link', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'A WindowProxy requires a native child tab.')
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const sourceTabId = await activeTab(panel)
  await observe(panel)
  await d.guestClick('#new')
  await d.ready('Around Rome')
  const tabId = await activeTab(panel)
  expect(tabId).not.toBe(sourceTabId)
  const expected = [
    expect.objectContaining({
      kind: 'target',
      sourceTabId,
      tabId,
      sourceFrameId: 0,
      url: d.url + 'elsewhere',
    }),
  ]
  const targets = async () => (await visits(panel)).filter((e) => e.kind === 'target')
  await expect.poll(targets).toEqual(expected)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  expect(await targets()).toEqual(expected)
})
test('webNavigation reports one failed load and a new successful document on recovery', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const id = await activeTab(panel)
  const [original] = await frames(panel, id)
  await observe(panel)
  let working = false
  const server = createServer((req, res) => {
    if (!working) return void req.socket.destroy()
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>City rail</title>Roma Termini')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/rail'
    await d.guest(`location.href=${JSON.stringify(url)}; true`)
    const errors = async () => (await visits(panel)).filter((v) => v.kind === 'error')
    await expect
      .poll(errors)
      .toMatchObject([{ url, frameId: 0, tabId: id, error: expect.stringMatching(/^net::ERR_/) }])
    await expect.poll(() => frames(panel, id)).toMatchObject([{ url, errorOccurred: true }])
    const [failed] = await frames(panel, id)
    expect(failed.documentId).not.toBe(original.documentId)
    expect(await errors()).toMatchObject([{ processId: -1, documentId: failed.documentId }])
    expect((await visits(panel)).filter((v) => v.kind === 'done')).toHaveLength(0)
    working = true
    await panel.evaluate((id) => chrome.tabs.reload(id), id)
    await d.ready('City rail')
    const [ready] = await frames(panel, id)
    expect(ready).toMatchObject({ url, errorOccurred: false })
    expect(ready.documentId).not.toBe(failed.documentId)
    expect(await errors()).toHaveLength(1)
    await expect
      .poll(async () => (await visits(panel)).filter((v) => v.kind === 'done'))
      .toMatchObject([{ url, documentId: ready.documentId }])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('webNavigation filters each subscriber and removes a listener without losing its neighbors', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  expect(
    await panel.evaluate((base) => {
      const event = chrome.webNavigation.onHistoryStateUpdated
      const log: string[] = []
      const exact = () => log.push('exact')
      const broad = (v: { url: string }) => log.push(v.url)
      const miss = () => log.push('miss')
      const url = new URL(base)
      const config = {
        url: [
          { pathEquals: '/other' },
          { hostContains: '.127.0', pathPrefix: '/next', queryEquals: 'view=1', urlSuffix: '?view=1' },
        ],
      }
      event.addListener(exact, config)
      config.url[1].queryEquals = 'different'
      event.addListener(exact)
      event.addListener(broad, {
        url: [
          {
            schemes: ['http'],
            ports: [Number(url.port)],
            urlMatches: 'view=[12]$',
            originAndPathMatches: '/next$',
          },
        ],
      })
      event.addListener(miss, {
        url: [{ hostEquals: url.hostname, pathSuffix: 'Next' }, { urlContains: '#' }, { ports: [1] }],
      })
      Object.assign(globalThis, { log, exact, broad, miss })
      return [event.hasListener(exact), event.hasListener(() => {}), event.hasListeners()]
    }, d.url),
  ).toEqual([true, false, true])
  const send = (n: number) => d.guest("history.pushState({},'', '/next?view=" + n + "#district');true")
  const log = () => panel.evaluate(() => Reflect.get(globalThis, 'log') as string[])
  await send(2)
  const one = d.url + 'next?view=1#district'
  const two = d.url + 'next?view=2#district'
  await expect.poll(log).toEqual([two])
  await send(1)
  await expect.poll(log).toEqual([two, 'exact', one])
  expect(
    await panel.evaluate(() => {
      const event = chrome.webNavigation.onHistoryStateUpdated
      const exact = Reflect.get(globalThis, 'exact')
      event.removeListener(exact)
      return [event.hasListener(exact), event.hasListeners()]
    }),
  ).toEqual([false, true])
  await send(2)
  await expect.poll(log).toEqual([two, 'exact', one, two])
  expect(
    await panel.evaluate(() => {
      const event = chrome.webNavigation.onHistoryStateUpdated
      for (const name of ['broad', 'miss']) event.removeListener(Reflect.get(globalThis, name))
      const result = event.hasListeners()
      event.addListener(Reflect.get(globalThis, 'exact'))
      return result
    }),
  ).toBe(false)
  await send(1)
  await expect.poll(log).toEqual([two, 'exact', one, two, 'exact'])
})
test('a Manifest V3 worker can filter webNavigation and read the matching document by ID', async ({
  desktop: d,
}) => {
  const panel = await notebook(
    d,
    false,
    `
   const log=[]
   chrome.webNavigation.onHistoryStateUpdated.addListener(async e=>{
     const frame=await chrome.webNavigation.getFrame({documentId:e.documentId})
     log.push([e.tabId,e.documentId,frame?.url])
   },{url:[{pathEquals:'/next'}]})
   chrome.runtime.onMessage.addListener((_message,_sender,reply)=>{reply(log)})
 `,
    ['webNavigation'],
  )
  const tabId = await activeTab(panel)
  const [doc] = await frames(panel, tabId)
  const log = () => panel.evaluate(() => chrome.runtime.sendMessage('visits'))
  await expect.poll(log).toEqual([])
  await d.guest(
    "history.pushState({},'', '/unmatched');history.pushState({},'', '/next?train=yes');true",
  )
  await expect.poll(log).toEqual([[tabId, doc.documentId, d.url + 'next?train=yes']])
})
test('webNavigation stays within the installing Profile when the same window switches Spaces', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, true, undefined, ['webNavigation'])
  const tabId = await activeTab(panel)
  const [doc] = await frames(panel, tabId)
  await observe(panel)
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(d.page.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("location.hash='studio';true")
  const work = await d.app.evaluate(
    ({ webContents }) =>
      webContents.getAllWebContents().find((w) => w.getURL().endsWith('/next#studio'))?.id,
  )
  expect(work).toBeGreaterThan(0)
  expect(await frames(panel, work!)).toEqual([])
  expect(
    await panel.evaluate((tabId) => chrome.webNavigation.getFrame({ tabId, frameId: 0 }), work!),
  ).toBeNull()
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Hotel de Russie')
  await d.guest("location.hash='rome';true")
  await expect
    .poll(() => visits(panel))
    .toMatchObject([{ kind: 'fragment', url: d.url + '#rome', documentId: doc.documentId }])
})

test('webNavigation distinguishes a redirected link from a reload and a history traversal', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const tabId = await activeTab(panel)
  await observe(panel)
  const commits = async () => (await visits(panel)).filter((e) => e.kind === 'commit')
  await d.guest("location.href='/redirect';true")
  await d.ready('Italian Gardens')
  const url = d.url + 'next'
  await expect
    .poll(commits)
    .toMatchObject([{ url, transitionType: 'link', transitionQualifiers: ['server_redirect'] }])
  expect((await visits(panel)).filter((v) => v.kind === 'before')).toMatchObject([
    { url: d.url + 'redirect', processId: -1 },
  ])
  await panel.evaluate((id) => chrome.tabs.reload(id), tabId)
  await expect
    .poll(async () => (await commits())[1])
    .toMatchObject({ url, transitionType: 'reload', transitionQualifiers: [] })
  await d.ready('Italian Gardens')
  await panel.evaluate((id) => chrome.tabs.goBack(id), tabId)
  await d.ready('Hotel de Russie')
  await expect
    .poll(async () => (await commits())[2])
    .toMatchObject({
      url: d.url,
      transitionType: 'typed',
      transitionQualifiers: ['forward_back', 'from_address_bar'],
    })
  await panel.evaluate((id) => chrome.tabs.goForward(id), tabId)
  await d.ready('Italian Gardens')
  await expect
    .poll(async () => (await commits())[3])
    .toMatchObject({ url, transitionType: 'reload', transitionQualifiers: ['forward_back'] })
})

test('replacing one extension document discards its listeners and keeps a second listener alive', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const second = await installNotebook(d, { name: 'Commuter', search: ['webNavigation'] })
  await observe(panel)
  await observe(second)
  await d.guest("location.hash='departures';true")
  for (const client of [panel, second])
    await expect.poll(() => visits(client)).toMatchObject([{ url: d.url + '#departures' }])
  await panel.evaluate(() => {
    location.hash = 'preferences'
  })
  await d.guest("location.hash='arrivals';true")
  await expect.poll(() => visits(panel)).toHaveLength(2)
  await panel.reload()
  await expect(panel.getByText('Notebook settings')).toBeVisible()
  await observe(panel)
  await d.guest("location.hash='platforms';true")
  await expect.poll(() => visits(panel)).toMatchObject([{ url: d.url + '#platforms' }])
  await expect.poll(() => visits(second)).toHaveLength(3)
})

test('webNavigation keeps the underlying URL of a source viewer out of web frame queries', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  const previous = await activeTab(panel)
  await observe(panel)
  await d.open('view-source:' + d.url + 'next')
  await expect
    .poll(() => d.guest<string>('document.body.innerText').catch(() => ''))
    .toContain('<title>Italian Gardens</title>')
  await expect.poll(() => activeTab(panel)).not.toBe(previous)
  const id = await activeTab(panel)
  const observations = {
    frames: await frames(panel, id),
    byId: await panel.evaluate((tabId) => chrome.webNavigation.getFrame({ tabId, frameId: 0 }), id),
    events: (await visits(panel)).filter((e) => e.tabId === id),
  }
  expect(observations).toEqual({ frames: [], byId: null, events: [] })
  await d.page.locator('.address-body').click()
  await d.enter(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await expect
    .poll(async () => (await frames(panel, id)).map((f) => f.url))
    .toEqual([d.url + 'elsewhere'])
})

test('failed Back, Forward and Reload report Chrome navigation errors in extension pages and workers', async ({
  desktop: d,
}) => {
  const options = await notebook(
    d,
    false,
    `
    chrome.runtime.onMessage.addListener((id, _, reply) => {
      chrome.tabs.goForward().then(()=> "ok", error => error.message).then(reason => {
        chrome.tabs.reload(id, {bypassCache:true}, (...args)=>{
          const error = chrome.runtime.lastError?.message
          setTimeout(()=>reply([reason,args.length,error,!!chrome.runtime.lastError]),0)
        })
      })
      return true
    })
  `,
  )
  // A malformed explicit target must never reload the selected page.
  await d.guest('window.untouched = true')
  expect(
    await options.evaluate(async () => {
      try {
        await chrome.tabs.reload('mistyped' as unknown as number)
        return false
      } catch {
        return true
      }
    }),
  ).toBe(true)
  const missing = 2147483601
  const edge = 'Cannot find a next page in history.'
  const absent = 'No tab with id: ' + missing + '.'
  const result = await options.evaluate(async (id) => {
    const rejection = (request: Promise<void>) =>
      request.then(
        () => 'ok',
        (e: Error) => e.message,
      )
    const errors = await Promise.all([
      rejection(chrome.tabs.goForward()),
      rejection(chrome.tabs.goBack(id)),
      rejection(chrome.tabs.reload(id)),
    ])
    const callback = await new Promise((resolve) =>
      chrome.tabs.goForward((...args) => {
        const message = chrome.runtime.lastError?.message
        setTimeout(() => resolve([message, args.length, !!chrome.runtime.lastError]), 0)
      }),
    )
    return { errors, callback, worker: await chrome.runtime.sendMessage(id) }
  }, missing)
  expect(result).toEqual({
    errors: [edge, absent, absent],
    callback: [edge, 0, false],
    worker: [edge, 0, absent, false],
  })
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.untouched')).toBe(true)
})

async function navigationTrip(d: Desktop, path: string) {
  const panel = await notebook(d, false, undefined, ['webNavigation'])
  await observe(panel)
  await focusNativeWindow(d, d.page)
  const entries = async () =>
    (await visits(panel)).filter(
      (e) => e.frameId === 0 && ['commit', 'fragment', 'history'].includes(e.kind),
    )
  let index = 0
  async function next(
    kind: 'commit' | 'fragment' | 'history',
    path: string,
    transitionType: string,
    ...transitionQualifiers: string[]
  ) {
    await expect
      .poll(async () => (await entries())[index])
      .toMatchObject({
        kind,
        url: d.url + path,
        transitionType,
        transitionQualifiers,
      })
    index++
  }
  await d.open(d.url + path)
  await d.ready('A postcard from Rome')
  await next('commit', path, 'typed', 'from_address_bar')
  const id = (await entries())[0].tabId
  return {
    panel,
    next,
    back: () => panel.evaluate((id) => chrome.tabs.goBack(id), id),
    forward: () => panel.evaluate((id) => chrome.tabs.goForward(id), id),
    reload: () => panel.evaluate((id) => chrome.tabs.reload(id), id),
    enter: async (target: string) => {
      await d.page.locator('.address-body').click()
      await d.enter(d.url + target)
    },
  }
}

test('webNavigation remembers typed addresses across redirects, page links and a forward trip', async ({
  desktop: d,
}) => {
  const { next, back, forward, reload, enter } = await navigationTrip(d, 'typed-start')
  await enter('redirect')
  await d.ready('Italian Gardens')
  await next('commit', 'next', 'typed', 'server_redirect', 'from_address_bar')
  await d.guest("location.assign('/from-link');true")
  await next('commit', 'from-link', 'link')
  await back()
  await next('commit', 'next', 'typed', 'forward_back', 'from_address_bar')
  await back()
  await next('commit', 'typed-start', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('commit', 'next', 'typed', 'forward_back', 'from_address_bar')
  await reload()
  await next('commit', 'next', 'reload')
  await forward()
  await next('commit', 'from-link', 'link', 'forward_back')
  await back()
  await next('commit', 'next', 'reload', 'forward_back')
})

test('webNavigation follows same-document history and a new address replacing Forward', async ({
  desktop: d,
}) => {
  const { next, back, forward, enter } = await navigationTrip(d, 'typed-history')
  await d.guest("location.hash='more';true")
  await next('fragment', 'typed-history#more', 'link')
  await back()
  await next('fragment', 'typed-history', 'typed', 'forward_back', 'from_address_bar')
  await d.guest("history.pushState({},'', '/city');history.replaceState({},'', '/another');true")
  await next('history', 'city', 'link')
  await next('history', 'another', 'link')
  await back()
  await next('history', 'typed-history', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('history', 'another', 'link', 'forward_back')
  await back()
  await next('history', 'typed-history', 'typed', 'forward_back', 'from_address_bar')
  // A new document can take the old forward position with exactly the same URL.
  await enter('another')
  await next('commit', 'another', 'typed', 'from_address_bar')
  await enter('another')
  await next('commit', 'another', 'typed', 'from_address_bar')
})

test('webNavigation recognizes empty GET and POST forms, redirects and replacement navigations', async ({
  desktop: d,
}) => {
  const { next, back, forward } = await navigationTrip(d, 'empty-form')
  // Only submit buttons. The browser does not need any field contents to
  // tell a form navigation from a link to the same URL.
  await d.guest(`document.body.innerHTML='<form action="/result"><button>Go</button></form>';true`)
  await d.guestClick('button')
  await next('commit', 'result?', 'form_submit')
  await back()
  await next('commit', 'empty-form', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('commit', 'result?', 'form_submit', 'forward_back')
  await d.ready('A postcard from Rome')
  await d.guest(
    `document.body.innerHTML='<form method="post" action="/sent"></form>';document.forms[0].requestSubmit();true`,
  )
  await next('commit', 'sent', 'form_submit')
  await d.ready('A postcard from Rome')
  await d.guest(
    `document.body.innerHTML='<form method="post" action="/redirect"></form>';document.forms[0].submit();true`,
  )
  await next('commit', 'next', 'form_submit', 'server_redirect')
  await d.ready('Italian Gardens')
  await d.guest("location.replace('/new-place');true")
  await next('commit', 'new-place', 'link', 'client_redirect')
  await d.ready('A postcard from Rome')
  await d.guest("location.assign('/assigned');true")
  await next('commit', 'assigned', 'link')
  await d.ready('A postcard from Rome')
  await d.guest("location.replace('/redirect');true")
  await next('commit', 'next', 'link', 'client_redirect', 'server_redirect')
  await back()
  await next('commit', 'new-place', 'link', 'client_redirect', 'forward_back')
  await forward()
  await next('commit', 'next', 'link', 'client_redirect', 'forward_back')
})

test('webNavigation drops a cancelled form before the next link to the same endpoint', async ({
  desktop: d,
}) => {
  const { next } = await navigationTrip(d, 'cancel-form')
  expect(
    await d.guest(`new Promise(resolve=>{
    const form=document.createElement('form')
    form.action='/elsewhere'
    document.body.append(form)
    navigation.addEventListener('navigate', e=>{e.preventDefault();resolve(e.defaultPrevented)},{once:true})
    form.requestSubmit()
  })`),
  ).toBe(true)
  await d.guest("location.assign('/elsewhere?');true")
  await next('commit', 'elsewhere?', 'link')
})

test('webNavigation preserves a typed fragment entry through location.replace and replaceState', async ({
  desktop: d,
}) => {
  const { next, back, forward, enter } = await navigationTrip(d, 'typed')
  await enter('typed#new')
  await next('fragment', 'typed#new', 'typed', 'from_address_bar')
  await back()
  await next('fragment', 'typed', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('fragment', 'typed#new', 'typed', 'forward_back', 'from_address_bar')
  await d.guest("location.replace('#replace');true")
  await next('fragment', 'typed#replace', 'link', 'client_redirect')
  await back()
  await next('fragment', 'typed', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('fragment', 'typed#replace', 'typed', 'forward_back', 'from_address_bar')
  await d.guest("history.replaceState({},'','#state');history.pushState({},'','#more');true")
  await next('fragment', 'typed#state', 'link')
  await next('fragment', 'typed#more', 'link')
  await back()
  await next('fragment', 'typed#state', 'typed', 'forward_back', 'from_address_bar')
  await forward()
  await next('fragment', 'typed#more', 'link', 'forward_back')
})

test('webNavigation carries a client redirect through page state changes until a separate link', async ({
  desktop: d,
}) => {
  const { next, back, forward } = await navigationTrip(d, 'before')
  await d.guest("location.replace('/replaced');true")
  await next('commit', 'replaced', 'link', 'client_redirect')
  await d.ready('A postcard from Rome')
  await d.guest("history.pushState({},'','/another');history.replaceState({},'','/more');true")
  await next('history', 'another', 'link', 'client_redirect')
  await next('history', 'more', 'link', 'client_redirect')
  await back()
  await next('history', 'replaced', 'link', 'client_redirect', 'forward_back')
  await forward()
  await next('history', 'more', 'link', 'client_redirect', 'forward_back')
  await d.guest("location.hash='hash';true")
  await next('fragment', 'more#hash', 'link')
  await d.guest("history.pushState({},'', '/third');true")
  await next('history', 'third', 'link')
  await back()
  await next('history', 'more#hash', 'link', 'forward_back')
  await back()
  await next('fragment', 'more', 'link', 'client_redirect', 'forward_back')
})

test('webNavigation distinguishes new child history entries from replacements, Back and Forward', async ({
  desktop: d,
}) => {
  const { panel, next, back, forward } = await navigationTrip(d, 'parent')
  let index = 0
  async function child(
    path: string,
    type: 'auto_subframe' | 'manual_subframe',
    kind = 'commit',
    ...transitionQualifiers: string[]
  ) {
    await expect
      .poll(
        async () =>
          (await visits(panel)).filter(
            (e) => e.frameId > 0 && ['commit', 'fragment', 'history'].includes(e.kind),
          )[index],
      )
      .toMatchObject({ kind, url: d.url + path, transitionType: type, transitionQualifiers })
    index++
  }
  await d.guest(`new Promise(resolve => {
   window.article = document.createElement('iframe')
   article.src = '/child'
   article.onload = () => resolve(true)
   document.body.append(article)
 })`)
  await child('child', 'auto_subframe')
  await d.guest("article.contentDocument.querySelector('#link').click();true")
  await child('next', 'manual_subframe')
  await d.guest("article.contentWindow.location.replace('/other');true")
  await child('other', 'auto_subframe')
  await d.guest("article.contentWindow.history.pushState({},'','/page2');true")
  await child('page2', 'manual_subframe', 'history')
  await d.guest("article.contentWindow.history.replaceState({},'','/page3');true")
  await child('page3', 'auto_subframe', 'history')
  await d.guest("article.contentWindow.location.hash='story';true")
  await child('page3#story', 'manual_subframe', 'fragment')
  await back()
  await child('page3', 'auto_subframe', 'fragment')
  await back()
  await child('other', 'auto_subframe', 'history')
  await forward()
  await child('page3', 'auto_subframe', 'history')
  await forward()
  await child('page3#story', 'auto_subframe', 'fragment')
  await back()
  await child('page3', 'auto_subframe', 'fragment')
  // Replacing the forward branch adds an entry even when the length
  // of the tab history stays the same.
  await d.guest("article.contentWindow.location.href='/redirect';true")
  await child('next', 'manual_subframe', 'commit', 'server_redirect')
  await d.guest('article.contentWindow.location.reload();true')
  await child('next', 'auto_subframe')
  await d.guest("location.assign('/top');true")
  await next('commit', 'top', 'link')
  await back()
  await next('commit', 'parent', 'typed', 'forward_back', 'from_address_bar')
})

for (const method of ['pushState', 'assign'] as const) {
  test(`webNavigation distinguishes a duplicate ${method} from Forward to the same address`, async ({
    desktop: d,
  }) => {
    const { next, back, forward } = await navigationTrip(d, 'start')
    const kind = method === 'pushState' ? 'history' : 'commit'
    const open = async () => {
      await d.guest(
        method === 'pushState'
          ? "history.pushState({}, '', '/path'); true"
          : "location.assign('/path'); true",
      )
      await next(kind, 'path', 'link')
      if (method === 'assign') await d.ready('A postcard from Rome')
    }
    const returnHome = async () => {
      await back()
      await next(kind, 'start', 'typed', 'forward_back', 'from_address_bar')
      if (method === 'assign') await d.ready('A postcard from Rome')
    }
    await open()
    await returnHome()
    await open()
    await returnHome()
    await forward()
    await next(kind, 'path', 'link', 'forward_back')
  })
}

test('webNavigation keeps the typed slot between duplicate page states at the history limit', async ({
  desktop: d,
}) => {
  const { panel, enter } = await navigationTrip(d, 'start')
  const last = async () =>
    (await visits(panel)).filter((e) => e.frameId === 0 && ['commit', 'history'].includes(e.kind)).at(-1)
  await d.guest("for (let i=0;i<52;i++) history.pushState({}, '', '/path'+i); true")
  await expect.poll(last).toMatchObject({ url: d.url + 'path51' })
  expect(await d.guest('history.length')).toBe(50)
  await enter('typed')
  await expect
    .poll(last)
    .toMatchObject({ kind: 'commit', url: d.url + 'typed', transitionType: 'typed' })
  await d.ready('A postcard from Rome')
  const check = async (script: string, type: string, ...qualifiers: string[]) => {
    const count = (await visits(panel)).filter((e) => e.kind === 'history').length
    await d.guest(script + ';true')
    await expect
      .poll(async () => (await visits(panel)).filter((e) => e.kind === 'history')[count])
      .toMatchObject({
        url: d.url + 'typed',
        transitionType: type,
        transitionQualifiers: qualifiers,
      })
  }
  await check("history.pushState({}, '', location.href)", 'link')
  await check("history.pushState({}, '', location.href)", 'link')
  await check('history.back()', 'link', 'forward_back')
  await check('history.back()', 'typed', 'forward_back', 'from_address_bar')
  await check('history.forward()', 'link', 'forward_back')
})

test('webNavigation reports Return in the current address as typed while the selected page refreshes', async ({
  desktop: d,
}) => {
  const { next, reload } = await navigationTrip(d, 'address')
  const history = await d.guest('history.length')
  await d.guest('window.beforeRefresh=true')
  await d.page.locator('.address-body').click()
  const address = d.page.locator('.command [role="combobox"]')
  await expect(address).toHaveValue(d.url + 'address')
  await address.press('Enter')
  await next('commit', 'address', 'typed', 'from_address_bar')
  await expect
    .poll(() =>
      d.guest(
        '[performance.getEntriesByType("navigation")[0]?.type, history.length, window.beforeRefresh === undefined]',
      ),
    )
    .toEqual(['reload', history, true])
  await reload()
  await next('commit', 'address', 'reload')
})
