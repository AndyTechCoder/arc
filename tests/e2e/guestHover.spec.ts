import { createServer } from 'node:http'
import { test, expect, mod } from './browser'
import { addStudioProfile } from './studio'

test('direct events warm a reusable connection after a deliberate hover in one Profile', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const sockets: number[] = []
  const hits: { path?: string; port?: number }[] = []
  const server = createServer((req, res) => {
    hits.push({ path: req.url, port: req.socket.remotePort })
    res.setHeader('content-type', 'text/html')
    res.end('<title>After click</title>')
  })
  server.on('connection', (socket) => sockets.push(socket.remotePort!))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected a loopback port')
    const local = 'http://127.0.0.1:' + address.port
    await d.skip()
    await addStudioProfile(d)
    const p = d.page
    const id = (await d.snapshot()).profiles[0].id
    const fixture = await d.app.evaluateHandle(
      ({ session }, { id, local }) => {
        const ses = session.fromPartition('persist:arc-' + id)
        const hints: Electron.PreconnectOptions[] = []
        const lookups: string[] = []
        const visits: string[] = []
        ses.protocol.handle('https', (req) => {
          visits.push(req.url)
          return new Response(
            `<!doctype html><title>Hover fixture</title><script>
    window.events=[]; for(const key of ['mousemove','mouseover','mouseout','wheel','pointerenter'])window.addEventListener(key, e=>events.push(key+'='+e.clientX+'/'+e.clientY+'@'+Math.round(performance.now())),true)
    </script><style>
          body {margin:0} a{display:block;width:380px;height:60px}</style>
          <a href="https://off.example.org/path">Off</a>
          <a href="https://away.example.com/elsewhere">External</a>
          <a href="https://brief.example.org/brief">Brief</a>
          <a href="https://docs.example.org/read?a=3#chap">Docs</a>
          <a href="https://local.example.org/private">Private DNS</a>`,
            { headers: { 'content-type': 'text/html' } },
          )
        })
        // Keep public names inside the fixture. The real network service
        // still has to open a socket that the next navigation can reuse.
        ses.resolveProxy = async () => 'DIRECT'
        ses.resolveHost = async (host) => {
          lookups.push(host)
          return {
            endpoints: [
              { family: 'ipv4', address: host.startsWith('local.') ? '127.0.0.1' : '93.184.216.34' },
            ],
          }
        }
        const connect = ses.preconnect.bind(ses)
        ses.preconnect = (hint) => {
          hints.push(hint)
          connect({ ...hint, url: local })
        }
        return () => ({ hints, lookups, visits })
      },
      { id, local },
    )
    const trace = () => fixture.evaluate((read) => read())
    const source = 'https://news.example.org/'
    const hover = async (row: number) => {
      const key = await p.locator('.page-frame.active webview').evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
      await d.app.evaluate(({webContents},{key, row}) => {
        webContents.fromId(key)!.sendInputEvent({type:'mouseMove', x:70, y:30+60*row})
      },{key,row})
    }
    await d.open(source)
    await d.ready('Hover fixture')
    await hover(0)
    await expect(p.locator('.status-pill')).toContainText('off.example.org')
    await p.waitForTimeout(360)
    expect((await trace()).lookups).toEqual([])
    await d.open('arc://settings/performance')
    const web = p.locator('.web-settings')
    const toggle = web.getByRole('switch', { name: 'Preload pages' })
    const standard = web.getByRole('radio', { name: 'Standard preloading' })
    const extended = web.getByRole('radio', { name: 'Extended preloading' })
    const more = web.getByRole('button', { name: 'More info about turning on extended preloading' })
    await expect(toggle).not.toBeChecked()
    await expect(standard).toHaveCount(0)
    await toggle.click()
    await expect(standard).toBeChecked()
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await more.click()
    await expect(standard).toBeChecked()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await more.click()
    await standard.evaluate(async (el) => {
      const card = el.closest('.ws-card')!
      await Promise.allSettled(card.getAnimations({ subtree: true }).map((a) => a.finished))
      card.scrollIntoView({ block: 'end' })
    })
    await p.mouse.move(90, 60)
    await d.snap(info.outputPath('preload-pages.png'))
    await p.keyboard.press(mod + '+w')
    await d.ready('Hover fixture')
    await hover(1)
    await expect(p.locator('.status-pill')).toContainText('away.example.com')
    await p.waitForTimeout(350)
    // Cross the link without a round trip through layout between moves.
    const guest = await p
      .locator('.page-frame.active webview')
      .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
    await d.app.evaluate(({ webContents }, id) => {
      const page = webContents.fromId(id)!
      for (const y of [150, 330]) page.sendInputEvent({ type: 'mouseMove', x: 70, y })
    }, guest)
    await p.waitForTimeout(320)
    expect((await trace()).lookups).toEqual([])
    await hover(4)
    for (let x=71;x<=75;x++){
      await p.waitForTimeout(70)
      await d.app.evaluate(({ webContents },{guest,x})=>webContents.fromId(guest)!.sendInputEvent({type:'mouseMove',x,y:270}),{guest,x})
    }
    await expect.poll(async () => (await trace()).lookups).toEqual(['local.example.org'])
    await hover(3)
    await expect.poll(() => sockets.length).toBe(1)
    await hover(5)
    await hover(3)
    await p.waitForTimeout(350)
    const log = await trace()
    expect(log.hints).toEqual([{ url: 'https://docs.example.org', numSockets: 1 }])
    expect(log.lookups).toEqual(['local.example.org', 'docs.example.org'])
    expect(log.visits.every((url) => url.startsWith(source))).toBe(true)
    expect(hits).toEqual([])
    // The Mac compositor can report a target before its native move.
    // Reproduce that ordering on all platforms, including a stale target.
    const replay = async (host: string, x: number) => {
      await d.app.evaluate(
        ({ webContents }, { guest, host, x }) => {
          const contents = webContents.fromId(guest)!
          contents.emit('update-target-url', {}, 'https://' + host + '/article')
          contents.sendInputEvent({ type: 'mouseMove', x, y: 210 })
        },
        { guest, host, x },
      )
    }
    await replay('stale.example.org', 71)
    await p.waitForTimeout(340)
    expect((await trace()).lookups).toEqual(['local.example.org', 'docs.example.org'])
    await d.guest("document.links[3].href='https://local.second.example.org/article'")
    // Relinking under a stationary pointer must not cause a lookup.
    await p.waitForTimeout(340)
    expect((await trace()).lookups).toEqual(['local.example.org', 'docs.example.org'])
    await replay('local.second.example.org', 72)
    await expect
      .poll(async () => (await trace()).lookups)
      .toEqual(['local.example.org', 'docs.example.org', 'local.second.example.org'])
    expect((await trace()).hints).toEqual(log.hints)
    await p.evaluate(() => window.arc.request('command', { id: 'close' }))
    await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(0)
    await d.open(local + '/next')
    await d.ready('After click')
    expect(hits[0]).toEqual({ path: '/next', port: sockets[0] })

    await d.open('arc://settings/performance')
    await extended.check()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await p.keyboard.press(mod + '+w')
    await d.open(source)
    await d.ready('Hover fixture')
    await hover(1)
    await expect.poll(async () => (await trace()).hints.at(-1)?.url).toBe('https://away.example.com')
    await p.evaluate(() => window.arc.request('command', { id: 'close' }))
    await d.ready('After click')
    await fixture.dispose()
    await d.restart()
    const saved = (await d.snapshot()).profiles
    expect(saved[0].preloadPages).toBe('extended')
    expect(saved[1].preloadPages).toBeUndefined()
    await d.open('arc://settings/performance')
    const restored = d.page.locator('.web-settings')
    await expect(restored.getByRole('radio', { name: 'Extended preloading' })).toBeChecked()
    await expect(
      restored.getByRole('button', { name: 'More info about turning on extended preloading' }),
    ).toHaveAttribute('aria-expanded', 'false')
    const switchBack = restored.getByRole('switch', { name: 'Preload pages' })
    await switchBack.click()
    await switchBack.click()
    await expect(restored.getByRole('radio', { name: 'Standard preloading' })).toBeChecked()
  } finally {
    console.log("TRACEGUEST",await d.app.evaluate(()=>(globalThis as {linkSample?:string[]}).linkSample?.join('|')).catch(()=>null))
    server.close()
    server.closeAllConnections()
  }
})
