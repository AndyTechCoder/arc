import { test, expect, type Desktop } from './browser'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { writeFile } from 'node:fs/promises'
import { applicationAction } from './nativeMenu'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function choose(d: Desktop, path: string) {
  await d.app.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [path] }
    }
  }, path)
  await d.open(pathToFileURL(path).href)
}

test('a saved MHTML opens in the offline document viewer', async ({ desktop: d }, info) => {
  await d.skip()
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  const path = join(d.profile, 'Downloads', 'Rome.mhtml')
  await d.app.evaluate(
    async ({ webContents }, { path, url }) => {
      const w = webContents.getAllWebContents().find((w) => w.getURL().startsWith(url))!
      await w.savePage(path, 'MHTML')
    },
    { path, url: d.url },
  )
  await choose(d, path)
  await expect(d.page.locator('.side-row.current')).toContainText('Rome.mhtml')
  await d.snap(info.outputPath('mhtml-open.png'))
  const status = () =>
    d
      .guest(
        '[document.contentType,document.body?.innerText.trim().slice(0,100),document.images[0]?.naturalWidth,typeof window.loads]',
      )
      .catch(() => null)
  await expect.poll(status).toEqual(['text/html', 'Content sample', 1, 'undefined'])
})

test('an offline snapshot loads archived CSS and images across restarts without contacting its origin', async ({
  desktop: d,
}, info) => {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url!)
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Original</title><p>Live page</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const path = join(d.profile, 'Downloads', 'Atlas.mht')
    const page = [
      'Content-Type: multipart/related; boundary=arc-test',
      'Snapshot-Content-Location: ' + base + '/atlas/',
      '',
      '--arc-test',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<html><head><title>Atlas</title>',
      '<meta http-equiv="refresh" content="0;url=/redirect">',
      '<link rel="stylesheet" href="page.css">',
      '<link rel="preconnect" href="' + base + '">',
      '</head><body onload="window.executed=true">',
      '<img src="cid:local" id="chart"><h1>Archives</h1>',
      '<script>window.executed=true</script>',
      '<img src="/missing.png"><iframe src="/missing"></iframe>',
      '<a href="../visit" id="visit" ping="/trace">Visit original</a>',
      '</body></html>',
      '--arc-test',
      'Content-Type: text/css',
      'Content-Location: ' + base + '/atlas/page.css',
      '',
      '@import "./more.css";body{margin:40px;background-image:url(/absent.jpg)}',
      '--arc-test',
      'Content-Type: text/css',
      'Content-Location: ' + base + '/atlas/more.css',
      '',
      'h1{color:rgb(42, 75, 135)}',
      '--arc-test',
      'Content-Type: image/svg+xml',
      'Content-ID: <local>',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><circle cx="28" cy="28" r="28" fill="skyblue"/></svg>',
      ).toString('base64'),
      '--arc-test--',
      '',
    ].join('\r\n')
    await writeFile(path, page)
    const verify = async () => {
      await expect
        .poll(() =>
          d
            .guest(
              '[document.querySelector("#chart").naturalWidth, getComputedStyle(document.querySelector("h1")).color, typeof window.executed, document.querySelectorAll("iframe").length]',
            )
            .catch(() => undefined),
        )
        .toEqual([56, 'rgb(42, 75, 135)', 'undefined', 0])
      expect(requests).toEqual([])
    }
    await choose(d, path)
    await verify()
    await d.restart()
    await verify()
    await d.snap(info.outputPath('offline-atlas.png'))
    await d.guestClick('#visit')
    await expect
      .poll(() => d.guest('document.body.innerText.trim()').catch(() => ''))
      .toEqual('Live page')
    expect(requests.filter((path) => path !== '/favicon.ico')).toEqual(['/visit'])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('incomplete snapshots show a readable local error and can be reloaded after repair', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = join(d.profile, 'Downloads', 'Page.mhtml')
  const before =
    'Content-Type: multipart/related; boundary=x\n\n--x\nContent-Type: text/html\n\n<p>Repaired page</p>'
  await writeFile(path, before)
  await choose(d, path)
  const text = () => d.guest('document.body.innerText.trim()').catch(() => '')
  await expect.poll(text).toContain('This web archive is incomplete')
  await writeFile(path, before + '\n--x--\n')
  await applicationAction(d, 'reload')
  await expect.poll(text).toBe('Repaired page')
})
