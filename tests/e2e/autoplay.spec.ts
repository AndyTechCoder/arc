import { createServer } from 'node:http'
import { once } from 'node:events'
import { test, expect } from './browser'
import { movieFixture } from './movieFixture'
import { sound } from './sound'

test('muted video can autoplay while sound and Web Audio wait for a real interaction', async ({
  desktop: d,
}) => {
  const film = await movieFixture('long')
  const server = createServer((req, res) => {
    if (req.url === '/ding.wav') return sound(req, res)
    if (req.url === '/film.webm') return res.writeHead(200, { 'Content-Type': 'video/webm' }).end(film)
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html><title>Listening room</title>
<style>body{margin:0}button{width:200px;height:60px}</style>
<button id="listen">Listen</button>
<audio id="sound" src="/ding.wav" loop></audio>
<video id="film" autoplay muted playsinline loop src="/film.webm"></video>
<script>
  window.prompted=navigator.userActivation.hasBeenActive
  window.context=new AudioContext()
  window.starting=sound.play().then(()=>'playing',e=>e.name)
  listen.addEventListener('click',()=>{context.resume(); sound.play()})
</script>`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await d.skip()
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing fixture address')
    const room = 'http://127.0.0.1:' + address.port + '/room'
    await d.open(room)
    // Desktop.ready() grants user activation when querying the title.
    const read = (script: string) =>
      d.page
        .locator('.page-frame.active webview')
        .evaluate((node, js) => (node as Electron.WebviewTag).executeJavaScript(js, false), script)
        .catch(() => undefined)
    await expect.poll(() => read('document.title')).toBe('Listening room')
    await expect.poll(() => read('film.currentTime')).toBeGreaterThan(0)
    expect(await read('window.starting')).toBe('NotAllowedError')
    // A stale Resume click without a matching blocked handoff cannot
    // grant activation, even if the new document has the same URL.
    await d.page.locator('.page-frame.active webview').evaluate(async (node, expectedURL) => {
      const id = (node as Electron.WebviewTag).getWebContentsId()
      await window.arc.request('guest', { id, op: 'playAfterHandoff', expectedURL })
    }, room)
    expect(
      await read('[window.prompted,navigator.userActivation.hasBeenActive,sound.paused,context.state]'),
    ).toEqual([false, false, true, 'suspended'])
    await d.guestClick('#listen')
    await expect.poll(() => read('sound.currentTime')).toBeGreaterThan(0)
    await expect.poll(() => read('context.state')).toBe('running')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
