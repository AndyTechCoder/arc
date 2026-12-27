import { createServer } from 'node:http'
import { once } from 'node:events'
import { test, expect, mod, primary, type Desktop } from './browser'

test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Adopting a live child requires native pages')

// Exercise the real key/mouse path. A script injected into an idle
// document must no longer be able to open an unsolicited child.
async function openFromButton(d: Desktop, handler: string) {
  await d.guest(`document.getElementById('preview-button')?.remove()
    document.body.insertAdjacentHTML('afterbegin','<button id="preview-button">Preview</button>')
    document.getElementById('preview-button').onclick = () => { ${handler} }
    void 0`)
  await d.guestClick('#preview-button')
}

async function begin(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.querySelector('input').value = "Please save this draft"
    window.replies = []
    window.addEventListener('message', e => {
      if (e.origin === location.origin) replies.push(e.data)
    })`)
  return (await d.snapshot()).spaces[0].activeId!
}

test('window.open keeps its blank document, opener and script close in one Today tab', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  const p = d.page
  await d.guest(`document.body.insertAdjacentHTML('afterbegin','<button id="report">Preview report</button>')
    document.getElementById("report").onclick = () => {
      const w = window.report = window.open('', 'currentReport')
      window.previewAtStart = w.location.href
      w.document.open()
      w.document.write('<title>Preview Report</title><body><h1>Report preview</h1><button id="continue">Continue</button>')
      w.document.close()
      w.document.getElementById("continue").onclick = () => w.location.replace('/next')
    }
    void 0`)
  await d.guestClick('#report')
  await expect(p.locator('.today .tab')).toHaveCount(2)
  await d.ready('Preview Report')
  expect(await d.guest('opener === null')).toBe(false)
  expect(await d.guest('opener.report === window')).toBe(true)
  expect(await d.guest('opener.document.querySelector("input").value')).toBe('Please save this draft')
  expect(await d.guest('opener.previewAtStart')).toBe('about:blank')
  // document.open() inherits the caller's address.
  expect(await d.guest('location.href')).toBe(d.url)
  expect(
    await d.app.evaluate(
      ({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.isVisible()).length,
    ),
  ).toBe(1)
  const child = (await d.snapshot()).spaces[0].today[1]
  await d.guestClick('#continue')
  await d.ready('Italian Gardens')
  expect((await d.snapshot()).spaces[0].activeId).toBe(child)
  expect(await d.guest('opener.report === window')).toBe(true)
  await d.guest(`opener.postMessage("Report sent",location.origin)
  setTimeout(() => window.close(), 20)
  void 0`)
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(parent)
  await expect.poll(() => d.guest('report.closed')).toBe(true)
  expect(await d.guest('replies')).toEqual(['Report sent'])
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
})

test('a default blank link keeps its referrer and Chromium’s implicit noopener behavior', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  await d.guestClick('#new')
  await d.ready('Around Rome')
  expect(await d.guest('window.opener === null')).toBe(true)
  expect(await d.guest('document.referrer')).toBe(d.url)
  const snap = await d.snapshot()
  expect(snap.spaces[0].today).toHaveLength(2)
  expect(snap.items[snap.spaces[0].today[1]]).toMatchObject({ referrerId: parent })
  await d.page.keyboard.press(mod + '+w')
  await d.ready('Hotel de Russie')
})

test('a form targeted to a new tab submits the original request exactly once', async ({
  desktop: d,
}) => {
  const received: { method: string | undefined; body: string }[] = []
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (req.url === '/send') {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (data) => (body += data))
      req.on('end', () => {
        received.push({ method: req.method, body })
        res.end('<title>Thanks for writing</title><body>Complete</body>')
      })
    } else
      res.end(
        '<title>Write a postcard</title><form target="_blank" action="/send" method="POST"><input name="note" value="See you in Rome"><button>Send</button></form>',
      )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No loopback port')
    const origin = 'http://127.0.0.1:' + address.port
    await d.skip()
    await d.open(origin + '/')
    await d.ready('Write a postcard')
    await d.guestClick('button')
    await expect(d.page.locator('.today .tab')).toHaveCount(2)
    await d.ready('Thanks for writing')
    expect(
      await d.app.evaluate(
        ({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.isVisible()).length,
      ),
    ).toBe(1)
    const workspace = await d.snapshot()
    expect(workspace.items[workspace.spaces[0].today[1]]).toMatchObject({
      pages: [{ url: origin + '/send' }],
    })
    expect(JSON.stringify(workspace)).not.toContain('See+you+in+Rome')
    expect(received).toEqual([{ method: 'POST', body: 'note=See+you+in+Rome' }])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('named targets reuse their own tab and the page survives the original opener closing', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  const p = d.page
  await openFromButton(d, "window.first = window.open('/next', 'directions'); void 0")
  await d.ready('Italian Gardens')
  const child = (await d.snapshot()).spaces[0].today[1]
  expect(await d.guest('opener.first === window')).toBe(true)
  await p.locator('[data-item="' + parent + '"]').click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("window.open('/elsewhere','directions') === first")).toBe(true)
  await expect(p.locator('[data-item="' + child + '"]')).toContainText('Around Rome')
  expect((await d.snapshot()).spaces[0].today).toEqual([parent, child])
  await p.locator('[data-item="' + parent + '"]').click()
  await d.ready('Hotel de Russie')
  await p.keyboard.press(mod + '+w')
  await d.ready('Around Rome')
  expect((await d.snapshot()).spaces[0].today).toEqual([child])
  expect(await d.guest('!opener || opener.closed')).toBe(true)
})

test('a child closing itself in Split View leaves the other pane and its draft untouched', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  const p = d.page
  await openFromButton(d, "window.child = window.open('/next'); void 0")
  await d.ready('Italian Gardens')
  const other = p.locator('.today [data-item="' + parent + '"]')
  await other.click({ modifiers: ['Alt'] })
  await expect(p.locator('.split-tab')).toHaveCount(1)
  await expect(p.locator('.page-frame.visible webview')).toHaveCount(2)
  const views = p.locator('.page-frame.visible webview')
  await expect
    .poll(() =>
      views.evaluateAll((nodes) => Promise.all(nodes.map((n) => (n as Electron.WebviewTag).getTitle()))),
    )
    .toContain('Italian Gardens')
  await views.evaluateAll((nodes) => {
    const el = nodes.find(
      (n) => (n as Electron.WebviewTag).getTitle() === 'Italian Gardens',
    ) as Electron.WebviewTag
    return el.executeJavaScript('setTimeout(() => window.close(), 20); void 0')
  })
  await expect(p.locator('.split-tab')).toHaveCount(0)
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
  expect(await d.guest('child.closed')).toBe(true)
})

test('closing a child in the background preserves the active Command Bar and unsent text', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  await openFromButton(d, "window.child = window.open('/next'); void 0")
  await d.ready('Italian Gardens')
  const p = d.page
  await p.locator('[data-item="' + parent + '"]').click()
  await d.ready('Hotel de Russie')
  await p.keyboard.press(mod + '+t')
  const input = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await input.fill('Travel plans for Friday')
  await d.guest('child.close()')
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await expect(input).toHaveValue('Travel plans for Friday')
  await expect(input).toBeFocused()
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
})

test('two children at the same address keep independent documents in opening order', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  await openFromButton(d, "window.first = window.open('/next'); void 0")
  await d.ready('Italian Gardens')
  const first = (await d.snapshot()).spaces[0].activeId!
  await d.guest('window.marker="first"')
  await d.page.locator('[data-item="' + parent + '"]').click()
  await d.ready('Hotel de Russie')
  await openFromButton(d, "window.second = window.open('/next'); void 0")
  await d.ready('Italian Gardens')
  const space = (await d.snapshot()).spaces[0]
  expect(space.today).toEqual([parent, first, space.activeId])
  expect(await d.guest('opener.first.marker')).toBe('first')
  expect(await d.guest('opener.second === window && window.marker === undefined')).toBe(true)
  expect(await d.guest('typeof process')).toBe('undefined')
  expect(await d.guest('typeof window.arc')).toBe('undefined')
})

test('a script closing a new document immediately leaves no phantom tab', async ({ desktop: d }) => {
  const parent = await begin(d)
  await openFromButton(d, 'window.created=window.open(); window.created.close(); void 0')
  await expect.poll(() => d.guest('window.created?.closed').catch(() => false)).toBe(true)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  const space = (await d.snapshot()).spaces[0]
  expect(space.today).toEqual([parent])
  expect(space.activeId).toBe(parent)
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
})

test('a failed child navigation offers a retry and keeps the opener intact', async ({ desktop: d }) => {
  await begin(d)
  await openFromButton(d, "window.first=window.open('http://127.0.0.1:1/'); void 0")
  await expect(d.page.locator('.today .tab')).toHaveCount(2)
  await expect(d.page.locator('.load-failed')).toContainText('ERR_UNSAFE_PORT')
  await d.page.keyboard.press(mod + '+w')
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
})

test('a private child sees only its Incognito session and never enters the regular sidebar', async ({
  desktop: d,
}) => {
  const parent = await begin(d)
  await d.guest("localStorage.setItem('account','regular')")
  const main = d.page
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await next
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  expect(await d.guest("localStorage.getItem('account')")).toBe(null)
  await openFromButton(
    d,
    "localStorage.setItem('account','private'); window.first=window.open('/next'); void 0",
  )
  await d.ready('Italian Gardens')
  expect(await d.guest('opener.first === window')).toBe(true)
  expect(await d.guest("localStorage.getItem('account')")).toBe('private')
  await expect(d.page.locator('.today .tab')).toHaveCount(2)
  d.page = main
  expect((await d.snapshot()).spaces[0].today).toEqual([parent])
  expect(await d.guest("localStorage.getItem('account')")).toBe('regular')
})

async function pinned(d: Desktop) {
  const id = await begin(d)
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.includes(id)).toBe(true)
  return id
}

test('a pinned blank target keeps Chromium referrer policy and lets the site cancel or retarget Peek', async ({
  desktop: d,
}) => {
  const id = await pinned(d)
  const card = d.page.locator('.page-frame.visible.peek')
  await d.guest(`const a=document.querySelector('#new')
 a.onclick=e=>{e.preventDefault(); window.canceled=true}
 void 0`)
  await d.guestClick('#new')
  await expect.poll(() => d.guest('window.canceled')).toBe(true)
  await expect(card).toHaveCount(0)
  await d.guest(`document.querySelector('#new').onclick=e=>{e.currentTarget.href='/next'}
 void 0`)
  await d.guestClick('#new')
  await d.ready('Italian Gardens')
  await expect(card).toBeVisible()
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  await d.guest(`document.querySelector('#new').onclick=null
 document.querySelector('#new').rel='noreferrer'
 void 0`)
  await d.guestClick('#new')
  await d.ready('Italian Gardens')
  await expect(card).toBeVisible()
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
})

test('a pinned site can message and close its own named Peek without closing the parent', async ({
  desktop: d,
}) => {
  const id = await pinned(d)
  const card = d.page.locator('.page-frame.visible.peek')
  await openFromButton(d, "window.report=window.open('/next','review')")
  await d.ready('Italian Gardens')
  await expect(card).toBeVisible()
  expect(await d.guest('opener && opener.report===window')).toBe(true)
  expect(await d.guest('document.referrer')).toBe(d.url)
  await d.guest(`opener.postMessage('Review complete',location.origin)
 setTimeout(()=>window.close(),30)
 void 0`)
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('replies')).toEqual(['Review complete'])
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
  const state = await d.snapshot()
  expect(state.spaces[0].activeId).toBe(id)
  expect(state.archive[0].reason).toBe('peek')
})

test('closing a parked child Peek leaves the active page and its draft alone', async ({
  desktop: d,
}) => {
  const id = await pinned(d)
  await openFromButton(d, "window.report=window.open('/next','review')")
  await d.ready('Italian Gardens')
  const child = await d.page
    .locator('.page-frame.visible.peek webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(d.page.locator('.side-row .peek-badge')).toHaveCount(1)
  const next = (await d.snapshot()).spaces[0].activeId
  await d.guest('document.querySelector("input").value="Other draft"')
  await d.app.evaluate(
    ({ webContents }, child) =>
      webContents.fromId(child)!.executeJavaScript('setTimeout(()=>window.close(),20); void 0'),
    child,
  )
  await expect(d.page.locator('.side-row .peek-badge')).toHaveCount(0)
  const state = await d.snapshot()
  expect(state.spaces[0].activeId).toBe(next)
  expect(state.spaces[0].pinned).toContain(id)
  expect(state.archive[0].reason).toBe('peek')
  expect(await d.guest('document.querySelector("input").value')).toBe('Other draft')
})
