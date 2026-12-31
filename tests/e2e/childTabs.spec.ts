import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, newSpace, openTab } from '../../src/shared/workspace'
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

test('a form targeted to a new tab submits the original request exactly once', async ({ desktop: d }) =>
  targetedForm(d, false))
test('a pinned form opens the original POST result once in Peek', async ({ desktop: d }) =>
  targetedForm(d, true))

async function targetedForm(d: Desktop, asPeek: boolean) {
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
    if (asPeek) {
      await d.guestKey('D', [primary])
      await expect(d.page.locator('.today .tab')).toHaveCount(0)
    }
    await d.guestClick('button')
    if (asPeek) await expect(d.page.locator('.page-frame.visible.peek')).toBeVisible({ timeout: 4000 })
    await expect(d.page.locator('.today .tab')).toHaveCount(asPeek ? 0 : 2)
    await d.ready('Thanks for writing')
    expect(
      await d.app.evaluate(
        ({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.isVisible()).length,
      ),
    ).toBe(1)
    expect(await d.guest('location.href')).toBe(origin + '/send')
    if (asPeek) {
      await d.guestKey('Escape')
      await d.ready('Write a postcard')
      expect(await d.guest('document.querySelector("input").value')).toBe('See you in Rome')
    }
    const workspace = await d.snapshot()
    if (!asPeek)
      expect(workspace.items[workspace.spaces[0].today[1]]).toMatchObject({
        pages: [{ url: origin + '/send' }],
      })
    expect(JSON.stringify(workspace)).not.toMatch(/See(?:\+| )you(?:\+| )in(?:\+| )Rome/)
    expect(received).toEqual([{ method: 'POST', body: 'note=See+you+in+Rome' }])
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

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

test('a popup opened from Peek retains its opener, refreshes the card and closes its own Today tab', async ({
  desktop: d,
}) => {
  const parent = await pinned(d)
  const card = d.page.locator('.page-frame.visible.peek')
  const ticketId = () =>
    card.locator('webview').evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await openFromButton(d, "window.ticket=window.open('/next','ticket')")
  await d.ready('Italian Gardens')
  const ticket = await ticketId()
  await d.guest("document.querySelector('input').value='Before sending';void 0")
  await openFromButton(d, "window.forward=window.open('/elsewhere')")
  await d.ready('Around Rome')
  await expect(card).toHaveCount(0)
  await expect(d.page.locator('.side-row .peek-badge')).toHaveCount(1)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  expect(
    await d.guest(
      `[!!opener,opener?.forward===window, opener?.opener?.ticket===opener,opener?.document.querySelector('input').value,document.referrer]`,
    ),
  ).toEqual([true, true, true, 'Before sending', d.url + 'next'])
  await d.guest('opener.location.reload();setTimeout(()=>window.close(),50);void 0')
  await expect(card).toBeVisible()
  await d.ready('Italian Gardens')
  expect(await ticketId()).toBe(ticket)
  await expect
    .poll(() => d.guest("performance.getEntriesByType('navigation')[0]?.type").catch(() => ''))
    .toBe('reload')
  expect(await d.guest('opener?.ticket===window')).toBe(true)
  await expect(d.page.locator('.today .tab')).toHaveCount(0)
  const state = await d.snapshot()
  expect(state.spaces[0].activeId).toBe(parent)
  await d.guest('setTimeout(()=>window.close(),40);void 0')
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
})

test('a permitted child from a parked Peek belongs to the opener’s Space after a Profile switch', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const work = data.spaces[1]
  data.profiles[0].allowPopups = true
  const pinned = openTab(data, d.url, { spaceId: work.id, zone: 'pinned' }, 'Hotel de Russie')
  const profile = newProfile('Studio')
  const studio = newSpace('Sketches', profile.id)
  data.profiles.push(profile)
  data.spaces.push(studio)
  const draft = openTab(data, d.url + 'elsewhere', { spaceId: studio.id, zone: 'today' }, 'Around Rome')
  data.lastSpaceId = work.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const current = p.locator('.space-name').first()
  await expect(current).toHaveText('Work')
  await d.ready('Hotel de Russie')
  await openFromButton(d, "window.ticket=window.open('/next','ticket')")
  await d.ready('Italian Gardens')
  const card = p.locator('.page-frame.visible.peek')
  const ticket = await card
    .locator('webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.guest("localStorage.setItem('test','work')")
  await p.keyboard.press(mod + '+Alt+ArrowRight')
  await expect(current).toHaveText('Sketches')
  await d.ready('Around Rome')
  await d.guest(
    "document.querySelector('input').value='Keep sketch';localStorage.setItem('test','studio')",
  )
  const created = await d.app.evaluate(
    ({ webContents }, id) =>
      webContents
        .fromId(id)!
        .executeJavaScript("window.forward=window.open('/elsewhere');!!window.forward"),
    ticket,
  )
  expect(created).toBe(true)
  await expect
    .poll(async () => (await d.snapshot()).spaces.map((s) => s.today.length))
    .toEqual([0, 1, 1])
  await expect(current).toHaveText('Sketches')
  expect(await d.guest("[document.querySelector('input').value,localStorage.getItem('test')]")).toEqual([
    'Keep sketch',
    'studio',
  ])
  const state = await d.snapshot()
  expect(state.spaces[2].today).toEqual([draft.id])
  expect(state.items[state.spaces[1].today[0]]).toMatchObject({
    kind: 'tab',
    referrerId: pinned.id,
    unread: true,
  })
  await p.keyboard.press(mod + '+Alt+ArrowLeft')
  await expect(current).toHaveText('Work')
  await d.ready('Italian Gardens')
  await p.locator('.today .tab').first().click()
  await d.ready('Around Rome')
  expect(await d.guest("[localStorage.getItem('test'),opener?.forward===window]")).toEqual([
    'work',
    true,
  ])
  await d.guest('setTimeout(()=>window.close(),50);void 0')
  await expect(card).toBeVisible()
  await d.ready('Italian Gardens')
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

test('modifier-opened links carry the source document policy and preserve Peek, foreground and split targets', async ({
  desktop: d,
}) => {
  const id = await begin(d)
  const card = d.page.locator('.page-frame.visible.peek')
  await d.guest(
    "window.clicks=[];document.querySelector('#link').onclick=e=>window.clicks.push([e.isTrusted,e.shiftKey]);void 0",
  )
  await d.guestClick('#link', ['shift'])
  await expect(card).toBeVisible()
  await d.ready('Italian Gardens')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.clicks')).toEqual([[true, true]])
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
  await d.guest("document.querySelector('#link').rel='NoReferrer';void 0")
  await d.guestClick('#link', [primary, 'shift'])
  await d.ready('Italian Gardens')
  await expect(card).toHaveCount(0)
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
  expect((await d.snapshot()).spaces[0].activeId).not.toBe(id)
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  await d.guestClick('#new', ['alt'])
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  await d.ready('Around Rome')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
})

test('background children follow referrerpolicy without exposing their opener', async ({
  desktop: d,
}) => {
  await begin(d)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const opener = (await d.snapshot()).spaces[0].activeId
  await d.guest("document.querySelector('#new').referrerPolicy='origin';void 0")
  await d.guestClick('#new', [primary])
  const row = d.page.locator('.today .tab').filter({ hasText: 'Around Rome' })
  await expect(row).toBeVisible()
  expect((await d.snapshot()).spaces[0].activeId).toBe(opener)
  await row.click()
  await d.ready('Around Rome')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
})

test('modifier clicks make one request with the page header and the individual link policy', async ({
  desktop: d,
}) => {
  const requests: { path: string; referrer?: string }[] = []
  const server = createServer((req, res) => {
    const path = req.url!
    if (path.startsWith('/article')) requests.push({ path, referrer: req.headers.referer ?? '' })
    res.writeHead(200, { 'Content-Type': 'text/html', 'Referrer-Policy': 'no-referrer' })
    res.end(
      path.startsWith('/article')
        ? '<title>Article</title><p>Chapter one</p>'
        : '<title>Index</title><a id="hidden" href="/article-1">First</a> <a id="explicit" href="/article-2" referrerpolicy="origin">Second</a>',
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as { port: number }
    const base = 'http://127.0.0.1:' + port + '/'
    await d.skip()
    await d.open(base + 'home?section=one#private')
    await d.ready('Index')
    for (const name of ['hidden', 'explicit']) {
      await d.guestClick('#' + name, ['shift'])
      await d.ready('Article')
      expect(await d.guest('document.referrer')).toBe(name === 'hidden' ? '' : base)
      await d.guestKey('Escape')
      await d.ready('Index')
    }
    expect(requests).toEqual([
      { path: '/article-1', referrer: '' },
      { path: '/article-2', referrer: base },
    ])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('Shift-click in a child frame opens one Peek and uses the frame as referrer', async ({
  desktop: d,
}) => {
  const requests: { url: string; referrer?: string }[] = []
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    if (req.url === '/frame')
      return res.end(
        '<title>Frame</title><style>body{margin:0}a{display:block;width:100vw;height:100vh}</style><a href="/detail">Read more</a>',
      )
    if (req.url === '/detail') {
      requests.push({ url: req.url, referrer: req.headers.referer })
      return res.end('<title>Read more</title><h1>Detail</h1>')
    }
    return res.end('<title>Article list</title><iframe id="sub" src="/frame"></iframe>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as { port: number }
    const base = 'http://127.0.0.1:' + port + '/'
    await d.skip()
    await d.open(base + 'home')
    await d.ready('Article list')
    await expect
      .poll(() => d.guest('document.querySelector("#sub").contentDocument.title'))
      .toBe('Frame')
    await d.guestClick('#sub', ['shift'])
    await expect(d.page.locator('.page-frame.visible.peek')).toBeVisible({ timeout: 3500 })
    await d.ready('Read more')
    expect(requests).toEqual([{ url: '/detail', referrer: base + 'frame' }])
    expect(await d.guest('document.referrer')).toBe(base + 'frame')
    expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('SVG and image map links keep their destinations and policies across direct Peek and Split View', async ({
  desktop: d,
}) => {
  await begin(d)
  const images =
    '<section style="position:fixed;left:40px;top:30px;z-index:3"><svg width="163" height="62"><a id="chart" href="/next" rel="noreferrer"><rect id="region" width="160" height="60" fill="navy"/></a></svg><img id="photo" width="132" height="60" usemap="#map" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="><map name="map"><area shape="rect" coords="0,0,132,60" href="/elsewhere"></map></section>'
  await d.guest(`document.body.insertAdjacentHTML('afterbegin',${JSON.stringify(images)});void 0`)
  await d.guestClick('#region', ['shift'])
  await expect(d.page.locator('.page-frame.visible.peek')).toBeVisible()
  await d.ready('Italian Gardens')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  await d.guestClick('#photo', ['alt'])
  await d.ready('Around Rome')
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  expect(await d.guest('document.referrer')).toBe(d.url)
})

test('a pinned site opens a sized popup in Peek with its own cross-origin opener and viewport', async ({
  desktop: d,
}, info) => {
  const receiver = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>Sign-in result</title><p>Completed</p>')
  })
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  try {
    const address = receiver.address()
    if (!address || typeof address === 'string') throw new Error('address')
    const origin = 'http://127.0.0.1:' + address.port
    const id = await pinned(d)
    const windowCount = () =>
      d.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.isVisible()).length)
    const windows = await windowCount()
    await d.guest(`window.addEventListener('message',e=>{
      if(e.origin==='${origin}'&&e.source===window.result)replies.push(e.data)
    });void 0`)
    await openFromButton(
      d,
      `window.result=window.open('${origin}/result','report','popup,width=430,height=220')`,
    )
    const card = d.page.locator('.page-frame.visible.peek')
    await expect(card).toBeVisible({ timeout: 4500 })
    await d.ready('Sign-in result')
    expect(await windowCount()).toBe(windows)
    expect(await d.guest('[!!opener,toolbar.visible,typeof window.arc,innerHeight>220]')).toEqual([
      true,
      false,
      'undefined',
      true,
    ])
    await d.snap(info.outputPath('pinned-popup.png'))
    await d.guest(
      `opener.postMessage('Confirmed',${JSON.stringify(new URL(d.url).origin)});setTimeout(()=>window.close(),45);void 0`,
    )
    await expect(card).toHaveCount(0)
    await d.ready('Hotel de Russie')
    expect(await d.guest('replies')).toEqual(['Confirmed'])
    expect(await d.guest('document.querySelector("input").value')).toBe('Please save this draft')
    expect((await d.snapshot()).spaces[0].activeId).toBe(id)
  } finally {
    receiver.closeAllConnections()
    receiver.close()
  }
})

test('a Favorite keeps the same popup connection when Peek expands into Today', async ({
  desktop: d,
}) => {
  const id = await begin(d)
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  await expect(p.locator('.favorite')).toHaveCount(1)
  await openFromButton(
    d,
    "window.receipt=window.open('/elsewhere','receipt','popup,width=460,height=255')",
  )
  const card = p.locator('.page-frame.visible.peek')
  await expect(card).toBeVisible({ timeout: 4500 })
  await d.ready('Around Rome')
  await d.guest("document.querySelector('input').value='Pending review'")
  const child = await card
    .locator('webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.guestKey('O', [primary])
  await expect(card).toHaveCount(0)
  await expect(p.locator('.today .tab')).toHaveCount(1)
  await d.ready('Around Rome')
  expect(
    await p
      .locator('.page-frame.active webview')
      .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId()),
  ).toBe(child)
  expect(await d.guest("[document.querySelector('input').value,opener?.receipt===window]")).toEqual([
    'Pending review',
    true,
  ])
  await d.guest(
    "opener.postMessage('Received',location.origin);setTimeout(()=>window.close(),45);void 0",
  )
  await expect(p.locator('.today .tab')).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('replies')).toEqual(['Received'])
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
})

test('a pinned page can write to a blank popup before navigating and closing Peek', async ({
  desktop: d,
}) => {
  const id = await pinned(d)
  const card = d.page.locator('.page-frame.visible.peek')
  await openFromButton(
    d,
    `const w=window.review=window.open('','report','popup,width=360,height=250')
    w.document.open()
    w.document.write('<title>Writing report</title><body>Waiting for report…</body>')
    w.document.close()
  `,
  )
  await expect(card).toBeVisible({ timeout: 4000 })
  await d.ready('Writing report')
  expect(await d.guest('opener.review===window')).toBe(true)
  await d.guest("location.replace('/next');void 0").catch(() => {})
  await d.ready('Italian Gardens')
  expect(await d.guest('opener.review===window')).toBe(true)
  await d.guest("opener.postMessage('Read',location.origin);setTimeout(()=>window.close(),45);void 0")
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('replies')).toEqual(['Read'])
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
})

test('an explicit popup block still applies to a click in a pinned site', async ({ desktop: d }) => {
  const id = await pinned(d)
  const p = d.page
  await p.getByLabel('Site Settings', { exact: true }).click()
  await p.locator('.site-card .site-preferences h3').hover()
  await p.getByLabel('All Site Settings', { exact: true }).click()
  const details = p.locator('.peek .ws-site-details')
  await details.getByLabel('Pop-ups and redirects', { exact: true }).selectOption('deny')
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].sites[new URL(d.url).origin]?.permissions?.popups)
    .toBe('deny')
  await p.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await openFromButton(
    d,
    "window.blocked=window.open('/elsewhere','review','popup,width=410,height=240')===null",
  )
  await expect(
    p.locator('.sidebar .address').getByRole('button', { name: 'Pop-ups Blocked' }),
  ).toBeVisible()
  expect(await d.guest('blocked')).toBe(true)
  await expect(p.locator('.page-frame.visible.peek')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
})

test('native modified clicks respect site cancellation and a retargeted destination', async ({
  desktop: d,
}) => {
  const id = await begin(d)
  const before = (await d.snapshot()).spaces[0].today
  const p = d.page
  await d.guest(`const blocked=document.getElementById('link')
 window.seen=[]
 for(const name of ['click','auxclick'])blocked.addEventListener(name,e=>{
   window.seen.push([e.isTrusted,e.type,e.shiftKey])
   if(!window.permit)e.preventDefault()
   else {blocked.href='/elsewhere'; blocked.referrerPolicy='no-referrer'}
 })
 void 0`)
  await d.guestClick('#link', [primary])
  await d.guestClick('#link', ['shift'])
  await d.guestClick('#link', [], undefined, 'middle')
  await expect
    .poll(() => d.guest('seen'))
    .toEqual([
      [true, 'click', false],
      [true, 'click', true],
      [true, 'auxclick', false],
    ])
  await expect(p.locator('.page-frame.visible.peek')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toEqual(before)
  await d.guest('window.permit=true')
  await d.guestClick('#link', ['shift'])
  await expect(p.locator('.page-frame.visible.peek')).toBeVisible({ timeout: 4200 })
  await d.ready('Around Rome')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
  expect(await d.guest('seen.length')).toBe(4)
})

test('Option-Command-click in a private page cannot open a regular Little Arc or forward its referrer', async ({
  desktop: d,
}) => {
  const id = await begin(d)
  const main = d.page
  await d.guest("localStorage.setItem('test','regular')")
  const w = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await w
  await d.enter(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  const next = d.app.waitForEvent('window')
  await d.guestClick('#link', [primary, 'alt'])
  d.page = await next
  await expect(d.page.locator('.private-badge')).toHaveText('Incognito')
  await d.ready('Italian Gardens')
  expect(await d.guest('[document.referrer,window.opener===null,localStorage.getItem("test")]')).toEqual(
    ['', true, null],
  )
  d.page = main
  expect((await d.snapshot()).spaces[0].today).toEqual([id])
  expect(await d.guest("localStorage.getItem('test')")).toBe('regular')
})

test('a direct Little Arc link retains the original policy through a redirect and closes only its own window', async ({
  desktop: d,
}) => {
  const received: { url: string; referrer: string }[] = []
  const server = createServer((req, res) => {
    const path = req.url!
    if (path === '/first' || path === '/receipt')
      received.push({ url: path, referrer: req.headers.referer ?? '' })
    if (path === '/first') {
      res.writeHead(302, { Location: '/receipt' })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html', 'Referrer-Policy': 'no-referrer' })
    res.end(
      path === '/receipt'
        ? '<title>Receipt</title><p>Thank you.</p>'
        : '<title>Statement</title><a referrerpolicy="origin" id="receipt" href="/first">Receipt</a> <input>',
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('address')
    const site = 'http://127.0.0.1:' + address.port + '/'
    await d.skip()
    await d.open(site + 'statement?selection=week')
    await d.ready('Statement')
    await d.guest("document.querySelector('input').value='Keep this draft'")
    const main = d.page
    const windows = d.app.windows()
    const shell = () => d.app.windows().find((w) => !windows.includes(w) && w.url() === main.url())
    await d.guestClick('#receipt', [primary, 'alt'])
    await expect.poll(() => !!shell()).toBe(true)
    d.page = shell()!
    await expect(d.page.locator('.little-toolbar')).toBeVisible()
    await d.ready('Receipt')
    expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([site, true])
    expect(received).toEqual([
      { url: '/first', referrer: site },
      { url: '/receipt', referrer: site },
    ])
    const closed = d.page.waitForEvent('close', { timeout: 4400 })
    await d.guest('setTimeout(()=>window.close(),20);void 0')
    await closed
    d.page = main
    await d.ready('Statement')
    expect(await d.guest('document.querySelector("input").value')).toBe('Keep this draft')
    expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
