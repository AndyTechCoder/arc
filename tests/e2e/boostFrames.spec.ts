import { createServer } from 'node:http'
import { windowPixel } from './windowCapture'
import { once } from 'node:events'
import { test, expect } from './browser'

for (const picking of [false, true]) {
  test(
    (picking ? 'the selector picker' : 'Zap') + ' owns clicks even over a link in a cross-origin frame',
    async ({ desktop: d }, info) => {
      const server = createServer((_req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(`<style>body{margin:0}a{font:22px system-ui;background:#afcebe;color:#183b30;display:grid;place-items:center;height:100%}</style>
       <a href="/outside" target="_blank">Visit our garden</a>
       <script>
        for(const event of ['pointerdown','click']) addEventListener(event,e=>{
          e.preventDefault()
          parent.postMessage(event,'*')
        },true)
        parent.postMessage('ready','*')
       </script>`)
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const address = server.address()
        if (!address || typeof address === 'string') throw Error('Local frame failed to start')
        const p = d.page
        await d.skip()
        await d.open()
        await d.ready('Hotel de Russie')
        await d.guest(`(()=>{
       window.hits=[]
       const frame=document.createElement('iframe')
       frame.id='feature'
       frame.style.cssText='position:absolute;top:120px;left:54px;width:320px;height:100px;border:none'
       frame.src='http://127.0.0.1:${address.port}/'
       window.addEventListener('message', e=>{
         if(e.source===frame.contentWindow) hits.push(e.data)
       })
       document.body.append(frame)
     })()`)
        await expect.poll(() => d.guest('window.hits')).toEqual(['ready'])
        await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
        await p.getByRole('button', { name: 'New Boost' }).click()
        const editor = p.locator('.boost-editor')
        if (picking) {
          await editor.getByRole('button', { name: 'Code', exact: true }).click()
          await editor.getByLabel('Show / Hide Selector Picker').click()
        } else await editor.getByRole('button', { name: 'Zap', exact: true }).click()
        const veil = p.locator('.zap-veil')
        await expect(veil).toBeVisible()
        const rect = (await veil.boundingBox())!
        await p.mouse.move(rect.x + 132, rect.y + 172)
        await expect
          .poll(async () => {
            const r = await veil.locator('i').first().boundingBox()
            return r && [r.x - rect.x, r.y - rect.y, r.width, r.height].map(Math.round)
          })
          .toEqual([50, 116, 328, 108])
        const id = await p
          .locator('.page-frame.active webview')
          .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
        // Emulate a late click hit-tested against the previous compositor
        // frame. The browser inspector still owns that event.
        const nativeClick = async () => {
          await d.app.evaluate(({ webContents }, id) => {
            const doc = webContents.fromId(id)!
            for (const type of ['mouseDown', 'mouseUp'] as const)
              doc.sendInputEvent({ type, button: 'left', x: 155, y: 159, clickCount: 1 })
          }, id)
          return d.guest(
            'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(window.hits))))',
          )
        }
        expect(await nativeClick()).toEqual(['ready'])
        await expect
          .poll(async () => {
            const rgb = await windowPixel(d, rect.x + 69, rect.y + 165)
            return Math.max(...[170, 166, 52].map((v, i) => Math.abs(v - rgb[i])))
          })
          .toBeLessThan(10)
        await d.snap(info.outputPath(picking ? 'frame-picker.png' : 'frame-zap.png'))
        await p.mouse.click(rect.x + 132, rect.y + 172)
        if (picking) {
          await expect(editor.locator('.selector-prompt code')).toHaveText('#feature')
        } else {
          const prompt = p.getByRole('dialog', { name: 'Zap elements' })
          await expect(prompt.locator('footer')).toHaveText('1#feature')
          await prompt.getByRole('button', { name: 'Zap this' }).click()
          const display = () => d.guest("getComputedStyle(document.getElementById('feature')).display")
          await expect.poll(display).toBe('none')
          await p.locator('.zap-shelf').getByLabel('Restore #feature').click()
          await expect.poll(display).not.toBe('none')
          await p.locator('.zap-done').click()
        }
        await expect(veil).toHaveCount(0)
        expect(await d.guest('window.hits')).toEqual(['ready'])
        await expect(p.locator('.today .tab')).toHaveCount(1)
        await nativeClick()
        await expect.poll(() => d.guest('window.hits')).toEqual(['ready', 'pointerdown', 'click'])
      } finally {
        server.close()
        server.closeAllConnections()
      }
    },
  )
}
