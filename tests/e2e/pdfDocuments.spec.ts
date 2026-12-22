import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

async function documents(d: Desktop) {
  await d.skip()
  const main = await d.app.browserWindow(d.page)
  const data = await main.evaluate(async (win) =>
    (await win.webContents.printToPDF({ printBackground: true })).toString('base64'),
  )
  await main.dispose()
  const pdf = Buffer.from(data, 'base64')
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
