import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect } from './browser'
import { applicationAction, pick } from './nativeMenu'

test('a Live Capture shows the original crop of an isolated page, maps clicks to it and can revert', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const visits: string[] = []
  let fill = '#c73262'
  const server = createServer((req, res) => {
    if (req.url === '/card') visits.push(req.headers.cookie ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(`<!doctype html><title>Market rate</title>
   <style>
    body{margin:0;height:2300px;background:#f1f1f1}
    section{position:absolute;left:80px;top:532px;width:300px;height:230px}
    button,a{display:grid;place-content:center;border:0;width:300px;height:115px;background:${fill};color:#fff;font:20px system-ui}
    a{background:#312e45}
   </style>
   <section><button onclick="this.style.background='#ff7148'">Change price</button><a href="${d.url}next">Open the gardens</a></section>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/card'
  const sessions = () =>
    d.app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((c) => c.isOffscreen())
        .map((c) => ({ url: c.getURL(), muted: c.isAudioMuted(), disk: c.session.isPersistent() })),
    )
  try {
    await d.open(url)
    await d.ready('Market rate')
    await d.guest('document.cookie="visit=private; path=/";window.scrollTo(0,400)')
    await expect.poll(() => d.guest('window.scrollY')).toBe(400)
    await p.locator('.dev-toolbar').getByRole('button', { name: 'Capture', exact: true }).click()
    const field = p.locator('.capture-field')
    await expect(field).toBeVisible()
    const r = (await field.boundingBox())!
    await p.mouse.move(r.x + 80, r.y + 132)
    await p.mouse.down()
    await p.mouse.move(r.x + 380, r.y + 362, { steps: 9 })
    await p.mouse.up()
    await p.locator('.capture-menu').getByText('New Easel', { exact: true }).click()
    const canvas = p.getByLabel('Easel canvas')
    await expect(canvas).toBeVisible()
    const board = Object.values((await d.snapshot()).docs).find((o) => o.type === 'easel')!
    const item = board.objects[0]
    expect(item.source).toMatchObject({
      url,
      rect: { x: 80, y: 132, width: 300, height: 230 },
      scroll: { x: 0, y: 400 },
      viewport: { width: r.width, height: r.height },
    })
    const box = (await canvas.boundingBox())!
    const scale = box.width / 1000
    const pos = { x: (item.x + item.width * 0.15) * scale, y: (item.y + item.height * 0.31) * scale }
    const inspect = () =>
      canvas.evaluate((el: HTMLCanvasElement, pt) => {
        const ctx = el.getContext('2d')!
        return Array.from(ctx.getImageData(pt.x * devicePixelRatio, pt.y * devicePixelRatio, 1, 1).data)
      }, pos)
    const menu = (command: string) =>
      pick(d, () => canvas.click({ position: pos, button: 'right' }), [command])
    await expect.poll(inspect).toEqual([199, 50, 98, 255])
    fill = '#123489'
    await menu('Show Live Website')
    const dialog = p.getByRole('dialog', { name: 'Replace this screenshot with the live website?' })
    await expect(dialog).toBeVisible()
    await d.snap(info.outputPath('easel-live-prompt.png'))
    await dialog.getByRole('button', { name: /^Cancel/ }).click()
    await expect(dialog).toHaveCount(0)
    expect(visits).toHaveLength(1)
    expect(await sessions()).toEqual([])
    await menu('Show Live Website')
    await dialog.getByRole('button', { name: /^Show Live Website/ }).click()
    await expect(canvas).toHaveAttribute('data-live', '1')
    await expect.poll(inspect).toEqual([18, 52, 137, 255])
    expect(visits).toEqual(['', ''])
    expect(await sessions()).toEqual([{ url, muted: true, disk: false }])
    await canvas.click({ position: pos })
    await expect.poll(inspect).toEqual([255, 113, 72, 255])
    await d.snap(info.outputPath('easel-live.png'))
    await applicationAction(d, 'reload')
    await expect.poll(inspect).toEqual([18, 52, 137, 255])
    await menu('Show Screenshot')
    await expect.poll(inspect).toEqual([199, 50, 98, 255])
    await expect.poll(sessions).toEqual([])
    await menu('Show Live Website')
    await expect(canvas).toHaveAttribute('data-live', '1')
    await canvas.click({ position: { ...pos, y: (item.y + item.height * 0.76) * scale } })
    await d.ready('Italian Gardens')
    await expect.poll(sessions).toEqual([])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
