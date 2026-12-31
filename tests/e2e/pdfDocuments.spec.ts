import { createServer } from 'node:http'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { postcardPDF } from './pdfFixture'
import { test, expect, primary, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

async function documents(d: Desktop, pdf = postcardPDF()) {
  await d.skip()
  const requests: string[] = []
  const delayed = new Map<string, () => void>()
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const path = req.url
    if (path === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><title>Guides to Rome</title>
        <a id="open" href="/map.pdf">View map</a>
        <a id="attached" href="/ticket">Ticket</a>
        <a id="article" href="/text.pdf">Article</a>
        <div><a id="plain" href="/ticket" target="_blank">Download</a></div>
        <div><a id="noopener" href="/ticket" target="_blank" rel="noopener">Download separately</a></div>
        <div><a id="opener" href="/ticket" target="_blank" rel="opener">Download with opener</a></div>
        <button id="script" onclick="window.open('/ticket','_blank')">Scripted</button>
        <button id="detached" onclick="window.open('/ticket','_blank','noopener')">No opener</button>
        <form action="/guide" method="post"><button id="generate">Generate</button></form>`)
      return
    }
    if (path?.startsWith('/slow')) {
      delayed.set(path, () => res.writeHead(302, { Location: '/ticket' }).end())
      return
    }
    if (path === '/text.pdf') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end('<!doctype html><title>Walking tours</title>')
      return
    }
    if (path === '/map.pdf' || path === '/guide' || path === '/ticket') {
      requests.push(req.method + ' ' + path)
      res.setHeader('Content-Type', 'application/pdf')
      if (path === '/guide')
        res.setHeader('Content-Disposition', "inline; filename*=UTF-8''Rome%20Guide.pdf")
      if (path === '/ticket') res.setHeader('Content-Disposition', 'attachment; filename="Ticket.pdf"')
      res.end(pdf)
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Cannot start local document server')
  const base = 'http://127.0.0.1:' + address.port + '/'
  return {
    base,
    requests,
    async startSlow(path = 'slow') {
      await d.open(base + path)
      await expect.poll(() => delayed.has('/' + path)).toBe(true)
      return delayed.get('/' + path)!
    },
    async visit() {
      await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
      await d.open(base)
      await d.ready('Guides to Rome')
    },
    async saved(name: string) {
      await expect
        .poll(
          async () =>
            readFile(join(d.profile, name)).then(
              (f) => f.equals(pdf),
              () => false,
            ),
          { timeout: 25000 },
        )
        .toBe(true)
    },
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}

test('PDF documents preserves inline viewing by default and respects server attachments', async ({
  desktop: d,
}, info) => {
  const docs = await documents(d)
  try {
    await docs.visit()
    await d.guestClick('#attached')
    await docs.saved('Ticket.pdf')
    await d.ready('Guides to Rome')
    await d.guestClick('#open')
    await expect.poll(() => d.guest('document.contentType').catch(() => '')).toBe('application/pdf')
    await expect
      .poll(() =>
        d.app.evaluate(({ webContents }) =>
          webContents
            .getAllWebContents()
            .some((w) =>
              w.mainFrame.framesInSubtree.some((f) =>
                f.url.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'),
              ),
            ),
        ),
      )
      .toBe(true)
    await d.snap(info.outputPath('pdf-viewer.png'))
    expect(await readdir(d.profile)).not.toContain('map.pdf')
  } finally {
    docs.close()
  }
})

test('Download PDFs survives restart, retains the original form response and keeps the originating page', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const docs = await documents(d)
  try {
    await d.open('arc://settings/content')
    const prefs = d.page.locator('.web-settings')
    await prefs.getByRole('button', { name: 'Additional content settings' }).click()
    await prefs.getByRole('button', { name: 'PDF documents' }).click()
    await expect(prefs).toHaveAttribute('data-route', 'content/pdfDocuments')
    await expect(prefs.getByRole('radio', { name: 'Open PDFs in Arc' })).toBeChecked()
    await prefs.getByRole('radio', { name: 'Download PDFs' }).check()
    await d.snap(info.outputPath('pdf-settings.png'))
    await expect.poll(async () => (await d.snapshot()).profiles[0].downloadPDFs).toBe(true)
    await d.restart()
    await docs.visit()
    await d.guestClick('#generate')
    await docs.saved('Rome Guide.pdf')
    await d.ready('Guides to Rome')
    expect(docs.requests).toEqual(['POST /guide'])
    await d.guestClick('#open')
    await docs.saved('map.pdf')
    await d.ready('Guides to Rome')
    await d.guestClick('#article')
    await d.ready('Walking tours')
    expect(docs.requests).toEqual(['POST /guide', 'GET /map.pdf'])
    await d.open('arc://settings/content/pdfDocuments')
    await d.page.locator('.web-settings').getByRole('radio', { name: 'Open PDFs in Arc' }).check()
    await expect.poll(async () => (await d.snapshot()).profiles[0].downloadPDFs).toBe(false)
    await d.open(docs.base + 'map.pdf')
    await expect.poll(() => d.guest('document.contentType').catch(() => '')).toBe('application/pdf')
  } finally {
    docs.close()
  }
})

test('a direct attachment goes straight to Library without leaving a blank tab or changing Archive', async ({
  desktop: d,
}) => {
  const docs = await documents(d)
  try {
    await docs.visit()
    const before = await d.snapshot()
    await d.open(docs.base + 'ticket')
    await docs.saved('Ticket.pdf')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
    await d.ready('Guides to Rome')
    const after = await d.snapshot()
    expect(after.archive).toEqual(before.archive)
    expect(after.spaces[0].activeId).toBe(before.spaces[0].activeId)
    await d.page.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(d.page.locator('.download-row')).toContainText('Ticket.pdf')
    expect(docs.requests).toEqual(['GET /ticket'])
  } finally {
    docs.close()
  }
})

test('a late attachment never steals focus and Undo and Redo only affect real tabs', async ({
  desktop: d,
}) => {
  test.setTimeout(60_000)
  const docs = await documents(d)
  try {
    await docs.visit()
    const first = (await d.snapshot()).spaces[0]
    const release = await docs.startSlow()
    await d.open(d.url + 'next')
    await d.ready('Italian Gardens')
    const last = (await d.snapshot()).spaces[0].activeId!
    const expected = [last, ...first.today]
    release()
    await docs.saved('Ticket.pdf')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(expected)
    await d.ready('Italian Gardens')
    const run = async (label: string) => {
      await d.page.locator('.side-row.new-tab').first().click()
      const field = d.page.locator('.command input')
      await field.fill('/ ' + label)
      await expect(d.page.locator('.result.selected strong').first()).toHaveText(label)
      await field.press('Enter')
    }
    await run('Undo New Tab')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(first.today)
    await d.ready('Guides to Rome')
    await run('Redo New Tab')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(expected)
    await d.ready('Italian Gardens')
    expect(docs.requests).toEqual(['GET /ticket'])
    expect((await d.snapshot()).archive).toEqual([])
  } finally {
    docs.close()
  }
})

test('pinning the destination before a download arrives preserves the pin', async ({ desktop: d }) => {
  const docs = await documents(d)
  try {
    await docs.visit()
    const release = await docs.startSlow()
    const id = (await d.snapshot()).spaces[0].activeId!
    await applicationAction(d, 'pin')
    await expect.poll(async () => (await d.snapshot()).spaces[0].pinned).toContain(id)
    release()
    await docs.saved('Ticket.pdf')
    const data = await d.snapshot()
    expect(data.spaces[0].pinned).toContain(id)
    expect(data.items[id]).toMatchObject({
      kind: 'tab',
      pages: [{ url: docs.base + 'slow', home: { url: docs.base + 'slow' } }],
    })
    expect(data.archive).toEqual([])
  } finally {
    docs.close()
  }
})

test('a download opened in Peek returns to the live source page without an archive entry', async ({
  desktop: d,
}) => {
  const docs = await documents(d)
  try {
    await docs.visit()
    const before = (await d.snapshot()).spaces[0].today
    await d.guest("window.testSource='still here'")
    await d.guestClick('#attached', ['shift'])
    await docs.saved('Ticket.pdf')
    await expect(d.page.locator('.page-frame.peek')).toHaveCount(0)
    await d.ready('Guides to Rome')
    expect(await d.guest('window.testSource')).toBe('still here')
    const after = await d.snapshot()
    expect(after.spaces[0].today).toEqual(before)
    expect(after.archive).toEqual([])
  } finally {
    docs.close()
  }
})

test('two delayed URLs landing in order return to the last document and keep its draft', async ({
  desktop: d,
}) => {
  const docs = await documents(d)
  try {
    await docs.visit()
    await d.guest("document.body.insertAdjacentHTML('beforeend', '<textarea>Unsent draft</textarea>')")
    const before = (await d.snapshot()).spaces[0]
    const first = await docs.startSlow('slow-a')
    const second = await docs.startSlow('slow-b')
    const pending = (await d.snapshot()).spaces[0]
    first()
    await docs.saved('Ticket.pdf')
    await expect
      .poll(async () => (await d.snapshot()).spaces[0].today)
      .toEqual([pending.activeId, ...before.today])
    second()
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(before.today)
    await d.ready('Guides to Rome')
    expect(await d.guest('document.querySelector("textarea").value')).toBe('Unsent draft')
    expect((await d.snapshot()).spaces[0].activeId).toBe(before.activeId)
    await expect
      .poll(async () => (await readdir(d.profile)).filter((s) => s.endsWith('.pdf')))
      .toHaveLength(2)
  } finally {
    docs.close()
  }
})

test('Save Page As keeps the inline PDF returned by a form, without repeating the request', async ({
  desktop: d,
}) => {
  const docs = await documents(d)
  const path = join(d.profile, 'City guide.pdf')
  try {
    await docs.visit()
    await d.guestClick('#generate')
    await viewerReady(d)
    await choosePDF(d, path)
    await applicationAction(d, 'save')
    await confirmName(d, 'Rome Guide.pdf')
    await docs.saved('City guide.pdf')
    const saved = () =>
      d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)
    await expect.poll(saved).toHaveLength(1)
    expect((await saved())[0]).toMatchObject({
      name: 'City guide.pdf',
      source: docs.base + 'guide',
      path,
      bytes: postcardPDF().length,
    })
    expect(docs.requests).toEqual(['POST /guide'])
    expect(await d.guest('document.contentType')).toBe('application/pdf')
  } finally {
    docs.close()
  }
})
async function viewerReady(d: Desktop, timeout?: number) {
  await expect.poll(() => d.guest('document.contentType').catch(() => undefined)).toBe('application/pdf')
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
  await expect
    .poll(
      () =>
        d.app.evaluate(async ({ webContents }, id) => {
          const frame = webContents
            .fromId(id)
            ?.mainFrame.frames.find(
              (f) => f.url === 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html',
            )
          return frame
            ?.executeJavaScript('document.querySelector("pdf-viewer")?.loadProgress_')
            .catch(() => 0)
        }, id),
      { timeout },
    )
    .toBe(100)
  return id
}

async function choosePDF(d: Desktop, path: string, hold = false) {
  await d.app.evaluate(
    ({ dialog }, { path, hold }) => {
      const original = dialog.showSaveDialog
      Reflect.deleteProperty(globalThis, 'pdfChoice')
      dialog.showSaveDialog = async (...args: unknown[]) => {
        dialog.showSaveDialog = original
        Reflect.set(globalThis, 'pdfChoice', args.at(-1))
        if (hold) await new Promise<void>((resolve) => Reflect.set(globalThis, 'releaseChoice', resolve))
        return { canceled: !path, filePath: path }
      }
    },
    { path, hold },
  )
}
async function confirmName(d: Desktop, name: string) {
  await expect
    .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'pdfChoice')))
    .toMatchObject({ defaultPath: join(d.profile, name), filters: [{ extensions: ['pdf'] }] })
}

test('saving a large PDF from the keyboard keeps every block and the page fragment', async ({
  desktop: d,
}) => {
  const docs = await documents(d, postcardPDF({ padding: 16_010_000 }))
  try {
    await docs.visit()
    await d.guest('location.assign("/map.pdf#page=1");void 0')
    // The viewer is already attached at this point, but can still be
    // receiving the 16 MB response. Match the budget for writing it.
    await viewerReady(d, 25_000)
    const path = join(d.profile, 'City plan.pdf')
    await choosePDF(d, path)
    await d.guestKey('S', [primary, 'shift'])
    await confirmName(d, 'map.pdf')
    await docs.saved('City plan.pdf')
    expect(docs.requests).toEqual(['GET /map.pdf'])
    expect(await d.guest('location.hash')).toBe('#page=1')
  } finally {
    docs.close()
  }
})

test('cancelling Save Page As or leaving an inline PDF protects the existing file', async ({
  desktop: d,
}) => {
  const docs = await documents(d)
  const path = join(d.profile, 'Existing.pdf')
  try {
    await docs.visit()
    await d.guestClick('#open')
    await viewerReady(d)
    await writeFile(path, 'Previous version')
    await choosePDF(d, '')
    await applicationAction(d, 'save')
    await confirmName(d, 'map.pdf')
    await choosePDF(d, path, true)
    await applicationAction(d, 'save')
    await confirmName(d, 'map.pdf')
    await d.guest('location.assign("/text.pdf");void 0')
    await d.ready('Walking tours')
    await d.app.evaluate(() => Reflect.get(globalThis, 'releaseChoice')())
    await d.guest(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    )
    expect(await readFile(path, 'utf8')).toBe('Previous version')
    expect(
      await d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads),
    ).toEqual([])
    expect(docs.requests).toEqual(['GET /map.pdf'])
  } finally {
    docs.close()
  }
})

// Use Chromium's hit testing so input reaches the PDF plugin in a child
// process. Leave the insertion point in the field while choosing Save.
async function fillRecipient(d: Desktop, recipient = 'Roma') {
  const id = await viewerReady(d)
  await d.readyForPageInput()
  const field = () =>
    d.app.evaluate(async ({ webContents }, id) => {
      const viewer = webContents
        .fromId(id)!
        .mainFrame.frames.find(
          (f) => f.url === 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html',
        )!
      return (await viewer.executeJavaScript(`(()=>{
      const pdf=document.querySelector('pdf-viewer')
      const r=pdf.viewport.getPageScreenRect(0)
      const box=pdf.shadowRoot.querySelector('#plugin').getBoundingClientRect()
      return {focus:pdf.formFieldFocus_,
        x:Math.round(box.x+r.x+r.width*250/612),
        y:Math.round(box.y+r.y+r.height*(792-453)/792)}
    })()`)) as { x: number; y: number; focus: string }
    }, id)
  const { x, y } = await field()
  const input = (typing: boolean) =>
    d.app.evaluate(
      async ({ webContents }, { id, x, y, typing, recipient }) => {
        const w = webContents.fromId(id)!
        if (!typing) w.focus()
        const protocol = w.debugger
        const attach = !protocol.isAttached()
        if (attach) protocol.attach()
        try {
          if (!typing)
            for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
              await protocol.sendCommand('Input.dispatchMouseEvent', {
                type,
                x,
                y,
                button: type === 'mouseMoved' ? 'none' : 'left',
                clickCount: type === 'mouseMoved' ? 0 : 1,
              })
            }
          else
            for (const text of recipient) {
              await protocol.sendCommand('Input.dispatchKeyEvent', { type: 'char', text })
            }
        } finally {
          if (attach) protocol.detach()
        }
      },
      { id, x, y, typing, recipient },
    )
  await input(false)
  await expect.poll(async () => (await field()).focus).toBe('text')
  await input(true)
}
async function expectRecipient(path: string, recipient = 'Roma') {
  await expect
    .poll(() =>
      readFile(path, 'latin1').then(
        (b) => b.match(/\/V\s*\(([^)]*)\)/)?.[1],
        () => undefined,
      ),
    )
    .toBe(recipient)
}

test('Save Page As preserves text typed into a filled PDF', async ({ desktop: d }, info) => {
  const docs = await documents(d, postcardPDF({ field: true }))
  try {
    await docs.visit()
    await d.guestClick('#open')
    await fillRecipient(d)
    await d.snap(info.outputPath('filled.png'))
    const path = join(d.profile, 'Filled.pdf')
    await choosePDF(d, path)
    await applicationAction(d, 'save')
    await confirmName(d, 'map.pdf')
    await expectRecipient(path)
    expect(docs.requests).toEqual(['GET /map.pdf'])
  } finally {
    docs.close()
  }
})

async function openLocalForm(d: Desktop, original: string) {
  await d.app.evaluate(({ dialog }, path) => {
    const choose = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = choose
      return { canceled: false, filePaths: [path] }
    }
  }, original)
  await d.open('Open File')
  await expect(d.page.locator('.side-row.current')).toContainText(basename(original))
}

test('two live PDF tabs keep each filled form with its own file', async ({ desktop: d }) => {
  await d.skip()
  const folder = join(d.profile, 'Downloads')
  const sources = [join(folder, 'Itinerary one.pdf'), join(folder, 'Itinerary two.pdf')]
  const names = ['Roma', 'Lisboa']
  const blank = postcardPDF({ field: true })
  for (const path of sources) {
    await writeFile(path, blank)
    await openLocalForm(d, path)
    await viewerReady(d)
  }
  await expect(d.page.locator('.side-row').filter({ hasText: 'Itinerary' })).toHaveCount(2)
  const chooseTab = async (path: string) => {
    const row = d.page.locator('.side-row').filter({ hasText: basename(path) })
    await row.click()
    await expect(row).toHaveClass(/current/)
  }
  for (const [i, path] of sources.entries()) {
    await chooseTab(path)
    await fillRecipient(d, names[i])
  }
  for (const i of [1, 0]) {
    const path = sources[i]
    if (!i) await chooseTab(path)
    await expect(d.page.locator('.side-row.current')).toContainText(basename(path))
    const copy = join(folder, 'Filled-' + i + '.pdf')
    await choosePDF(d, copy)
    await applicationAction(d, 'save')
    await expectRecipient(copy, names[i])
    expect((await readFile(path)).equals(blank)).toBe(true)
  }
})

test('saving a filled PDF from Finder preserves the original and respects its file grant', async ({
  desktop: d,
}) => {
  await d.skip()
  const bytes = postcardPDF({ field: true })
  const original = join(d.profile, 'Downloads', 'Roma – 入場.pdf')
  const copy = join(d.profile, 'Downloads', 'Filled.pdf')
  await writeFile(original, bytes)
  await openLocalForm(d, original)
  await fillRecipient(d)
  await choosePDF(d, copy)
  await applicationAction(d, 'save')
  await expectRecipient(copy)
  expect((await readFile(original)).equals(bytes)).toBe(true)
  // Replacing the selected file invalidates access even if PDFium already
  // has everything it would need to make another copy.
  await rename(original, original + '.old')
  await writeFile(original, postcardPDF())
  const existing = join(d.profile, 'Downloads', 'Previous.pdf')
  await writeFile(existing, 'Another document')
  await choosePDF(d, existing)
  await applicationAction(d, 'save')
  await expect(d.page.getByText('Choose the original file again.')).toBeVisible()
  expect(await readFile(existing, 'utf8')).toBe('Another document')
})

test('attachment links and script windows leave no temporary tab with or without an opener', async ({
  desktop: d,
}) => {
  test.setTimeout(60_000)
  const docs = await documents(d)
  try {
    await docs.visit()
    const before = await d.snapshot()
    const [{ today, activeId }] = before.spaces
    const cases = ['plain', 'noopener', 'opener', 'script', 'detached']
    for (const [i, mode] of cases.entries()) {
      await test.step(mode, async () => {
        await d.guestClick('#' + mode)
        await docs.saved('Ticket' + (i ? ' (' + i + ')' : '') + '.pdf')
        await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(today)
        await d.ready('Guides to Rome')
        expect((await d.snapshot()).spaces[0].activeId).toBe(activeId)
      })
    }
    expect((await d.snapshot()).archive).toEqual(before.archive)
    expect(docs.requests).toEqual(cases.map(() => 'GET /ticket'))
  } finally {
    docs.close()
  }
})
