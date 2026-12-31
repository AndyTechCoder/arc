import { createServer, type ServerResponse } from 'node:http'
import { Resvg } from '@resvg/resvg-js'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

function icon(color: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="${color}"/></svg>`
}

const inline = (color: string) => 'data:image/svg+xml,' + encodeURIComponent(icon(color))

async function saved(d: Desktop, url: string) {
  const data = await d.snapshot()
  for (const item of Object.values(data.items))
    if (item.kind === 'tab') {
      const match = item.pages.find((page) => page.url === url)
      if (match) return match.favicon
    }
  return undefined
}
async function pixels(d: Desktop, url: string) {
  const src = await saved(d, url)
  if (!src?.startsWith('data:image/png;base64,')) return
  return d.page.evaluate(async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const c = canvas.getContext('2d')!
    c.drawImage(img, 0, 0)
    return [
      canvas.width,
      canvas.height,
      ...c.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data,
    ]
  }, src)
}
test('an SVG favicon stays an inert image and only its PNG reaches the sidebar and History', async ({
  desktop: d,
}) => {
  await d.skip()
  const requests: { path: string; credentials: boolean; referrer: boolean }[] = []
  const server = createServer((req, res) => {
    const path = req.url!
    requests.push({
      path,
      credentials: !!req.headers.cookie || !!req.headers.authorization,
      referrer: !!req.headers.referer,
    })
    if (path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Set-Cookie': 'theme=blue; Path=/; SameSite=Lax',
      })
      res.end(
        '<!doctype html><link rel="icon" href="/mark.svg" type="image/svg+xml"><title>Letterpress</title><p>Reading</p>',
      )
    } else if (path === '/mark.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' })
      res.end(
        icon('#2277dd').replace(
          '</svg>',
          '<image href="http://127.0.0.1:' + port + '/extra" width="1" height="1"/></svg>',
        ),
      )
    } else res.writeHead(404).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const port = (server.address() as AddressInfo).port
  const url = 'http://127.0.0.1:' + port + '/'
  try {
    await d.open(url)
    await d.ready('Letterpress')
    await expect.poll(() => pixels(d, url)).toEqual([48, 48, 34, 119, 221, 255])
    const png = await saved(d, url)
    await expect(d.page.locator('.side-row.current img.favicon').first()).toHaveAttribute('src', png!)
    const profileId = (await d.snapshot()).profiles[0].id
    const entry = () =>
      d.page.evaluate(
        async (profileId) =>
          (await window.arc.request('history', { profileId, query: 'Letterpress' }))[0]?.favicon,
        profileId,
      )
    await expect.poll(entry).toBe(png)
    expect(requests.filter((r) => r.path === '/mark.svg')).toEqual([
      { path: '/mark.svg', credentials: false, referrer: false },
    ])
    expect(requests.some((r) => r.path === '/extra')).toBe(false)
    await d.guest("document.querySelector('link').href=" + JSON.stringify(inline('#02af60')))
    await expect.poll(() => pixels(d, url)).toEqual([48, 48, 2, 175, 96, 255])
    expect(await saved(d, url)).not.toBe(png)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('broken and oversized icons fall back to a raster candidate and an older reply cannot overwrite a new icon', async ({
  desktop: d,
}) => {
  await d.skip()
  // This SVG is a solid rectangle. Reading every installed font here can
  // consume the whole test budget on a cold Mac before the tab even opens.
  const bitmap = new Resvg(icon('#ef7031'), {
    font: { loadSystemFonts: false },
    fitTo: { mode: 'width', value: 32 },
  })
    .render()
    .asPng()
  const seen: string[] = []
  let slow: ServerResponse | undefined
  const server = createServer((req, res) => {
    const path = req.url!
    seen.push(path)
    if (path === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end(
        '<!doctype html><title>Wood type</title><link rel="icon" href="/empty.svg">' +
          '<link rel="icon" href="/huge.svg"><link rel="icon" href="/alternate.png">' +
          '<link rel="icon" href="/unused.ico"><p>Playing cards</p>',
      )
    } else if (path === '/slow.svg') slow = res
    else if (path === '/empty.svg')
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('not an icon')
    else if (path === '/huge.svg')
      res
        .writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Length': 1_500_000 })
        .end(Buffer.alloc(1_500_000))
    else if (path === '/alternate.png') res.writeHead(200, { 'Content-Type': 'image/png' }).end(bitmap)
    else res.writeHead(404).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
  try {
    await d.open(url)
    await d.ready('Wood type')
    await expect.poll(() => pixels(d, url)).toEqual([32, 32, 239, 112, 49, 255])
    expect(seen).toContain('/empty.svg')
    expect(seen).toContain('/huge.svg')
    expect(seen).not.toContain('/unused.ico')
    await d.guest(`document.head.querySelectorAll('link').forEach(l=>l.remove())
      const link=document.createElement('link')
      link.rel='icon'
      link.href='/slow.svg'
      document.head.append(link)`)
    await expect.poll(() => !!slow).toBe(true)
    await d.guest("document.querySelector('link').href=" + JSON.stringify(inline('#17488d')))
    const result = [48, 48, 23, 72, 141, 255]
    await expect.poll(() => pixels(d, url)).toEqual(result)
    slow!.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(icon('#fdcf33'))
    // Allow the older completed network request and decoder to return.
    await d.page.waitForTimeout(300)
    expect(await pixels(d, url)).toEqual(result)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('a same-host link to a different port does not copy an icon to the new tab address or History', async ({
  desktop: d,
}) => {
  await d.skip()
  const first = createServer((req, res) => {
    if (req.url === '/')
      return res
        .writeHead(200, { 'Content-Type': 'text/html' })
        .end(
          '<title>Club page</title><link rel="icon" href="' +
            inline('#2277dd') +
            '"><a href="' +
            secondAddress +
            '">Open study</a>',
        )
    return res.writeHead(404).end()
  })
  const second = createServer((req, res) => {
    if (req.url === '/')
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Study area</title>')
    return res.writeHead(404).end()
  })
  const listen = async (server: typeof first) => {
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    return 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
  }
  const secondAddress = await listen(second)
  try {
    const initial = await listen(first)
    await d.open(initial)
    await d.ready('Club page')
    await expect.poll(() => pixels(d, initial)).toEqual([48, 48, 34, 119, 221, 255])
    await d.guest("document.querySelector('a').click()")
    await d.ready('Study area')
    const profileId = (await d.snapshot()).profiles[0].id
    const history = () =>
      d.page.evaluate(
        async (profileId) =>
          (await window.arc.request('history', { profileId, query: 'Study area' }))[0],
        profileId,
      )
    await expect.poll(async () => (await history())?.url).toBe(secondAddress)
    expect(await saved(d, secondAddress)).toBeUndefined()
    expect((await history()).favicon).toBeFalsy()
    await expect(d.page.locator('.side-row.current img.favicon')).toHaveCount(0)
    await d.guest('history.back()')
    await d.ready('Club page')
    await expect.poll(() => pixels(d, initial)).toEqual([48, 48, 34, 119, 221, 255])
  } finally {
    for (const server of [first, second]) {
      server.close()
      server.closeAllConnections()
    }
  }
})
