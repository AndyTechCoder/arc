import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'

async function documents(d: Desktop) {
  await d.skip()
  const main = await d.app.browserWindow(d.page)
  const data = await main.evaluate(async (win) =>
    (await win.webContents.printToPDF({ printBackground: true })).toString('base64'),
  )
  await main.dispose()
  const pdf = Buffer.from(data, 'base64')
  const requests: string[] = []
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
