import { type Desktop, expect } from './browser'
import { optInMax } from './max'

export async function fixture(d: Desktop) {
  await d.skip()
  await optInMax(d, '5-Second Previews')
  const profile = (await d.snapshot()).profiles[0].id
  const image = await d.page.evaluate(() => {
    const el = document.createElement('canvas')
    el.width = 600
    el.height = 200
    const c = el.getContext('2d')!
    c.fillStyle = '#326047'
    c.fillRect(0, 0, 600, 200)
    c.fillStyle = '#fdecc7'
    c.beginPath()
    c.arc(425, 73, 46, 0, 7)
    c.fill()
    c.fillStyle = '#194236'
    c.beginPath()
    c.moveTo(0, 185)
    c.quadraticCurveTo(122, -10, 390, 115)
    c.lineTo(600, 39)
    c.lineTo(600, 200)
    c.lineTo(0, 200)
    c.fill()
    return el.toDataURL().split(',')[1]
  })
  await d.app.evaluate(
    ({ session }, { profile, image }) => {
      const ses = session.fromPartition('persist:arc-' + profile)
      const calls: string[] = []
      Object.assign(process, { previewCalls: calls })
      const origin =
        '<title>Links to Rome</title><style>body{background:#f6f6ef;color:#24231e;font:14px Verdana,sans-serif;margin:32px}h1{font-size:15px;background:#ff6600;padding:8px}a{color:inherit;display:inline-block}small{display:block;color:#666;margin-left:20px;margin-top:3px}#bottom{position:fixed;bottom:20px;right:10px}p{margin-top:45px}</style><h1>Hacker News</h1><div class="title">1. <span class="titleline"><a id="story" href="https://story.example.org/gardens">The Gardens of Rome</a></span></div><small><a id="same" href="/item?id=12">84 comments</a></small><p><a id="bad" href="https://127.0.0.1/private">Local link</a></p><p id="search"><a id="organic" href="https://story.example.org/gardens">Google result</a></p><a id="bottom" href="https://story.example.org/gardens">Bottom link</a>'
      ses.protocol.handle(
        'https',
        () => new Response(origin, { headers: { 'content-type': 'text/html' } }),
      )
      Object.defineProperty(ses, 'resolveProxy', { value: async () => 'DIRECT' })
      Object.defineProperty(ses, 'resolveHost', {
        value: async (host: string) => ({
          endpoints: [
            { address: host === 'private.example.org' ? '192.168.0.1' : '8.8.4.4', family: 'ipv4' },
          ],
        }),
      })
      // Replace the TLS transport only inside the isolated fixture process.
      const https = process.getBuiltinModule('node:https')!
      const { Readable } = process.getBuiltinModule('node:stream')!
      const { EventEmitter } = process.getBuiltinModule('node:events')!
      Object.defineProperty(https, 'get', {
        value: (options: { path: string; headers: { Host: string } }, done: (r: unknown) => void) => {
          calls.push(JSON.stringify(options))
          const pic = options.path === '/banner.png'
          const data = pic
            ? Buffer.from(image, 'base64')
            : Buffer.from(
                '<!doctype html><head><title>The Gardens of Rome</title><meta property="og:image" content="/banner.png"><meta name="description" content="Villa Borghese is a public park in Rome."></head><body><main><p>Visitors can explore the grounds on foot or by bicycle.</p><p>Reservations are required for the gallery.</p></main></body>',
              )
          const response = Object.assign(Readable.from([data]), {
            statusCode: 200,
            headers: { 'content-type': pic ? 'image/png' : 'text/html' },
          })
          setTimeout(() => done(response), 180)
          return new EventEmitter()
        },
      })
    },
    { profile, image },
  )
  await d.open('https://news.ycombinator.com/')
  await d.ready('Links to Rome')
  const p = d.page
  const view = p.locator('.page-frame.visible.active webview')
  await expect(view).toBeVisible()
  const card = p.getByRole('group', { name: 'Link Preview' })
  const move = async (selector: string, shift = false) => {
    const box = await d.guest<DOMRect>(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      const v = visualViewport
      return {x:(r.x-v.offsetLeft)*v.scale,y:(r.y-v.offsetTop)*v.scale,
        bottom:(r.bottom-v.offsetTop)*v.scale,height:r.height*v.scale}
    })()`)
    const origin = (await view.boundingBox())!
    const guest = await view.evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
    await d.app.evaluate(
      ({ webContents }, { guest, x, y, shift }) => {
        webContents
          .fromId(guest)!
          .sendInputEvent({ type: 'mouseMove', x, y, modifiers: shift ? ['shift'] : [] })
      },
      { guest, x: Math.round(box.x + 7), y: Math.round(box.y + box.height / 2), shift },
    )
    return { x: origin.x + box.x, y: origin.y + box.y, bottom: origin.y + box.bottom }
  }
  const calls = () => d.app.evaluate(() => Reflect.get(process, 'previewCalls') as string[])
  return { p, card, move, calls }
}
