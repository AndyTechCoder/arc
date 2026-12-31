import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test, primary, type Desktop } from './browser'
import { pick } from './nativeMenu'

const rightClickFrame = (d: Desktop) => d.guestClick('#garden', [], undefined, 'right')

for (const scaled of [false, true, 'pinch', 'padded'] as const)
  test(
    'a frame menu acts on the clicked field and captures a nested image' +
      (scaled ? ' at 110% zoom and 125% CSS scale' : '') +
      (scaled === 'pinch' ? ' with pinch magnification' : '') +
      (scaled === 'padded' ? ' with asymmetric padding' : ''),
    async ({ desktop: d }, info) => {
      test.skip(
        scaled === 'pinch' && process.env.ARC_NATIVE_PAGES === '0',
        'Requires an independent page viewport.',
      )
      const server = createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        if (req.url === '/player') {
          res.end(`<!doctype html><style>html,body,video{width:100%;height:100%;margin:0}video{background:#183a45}</style>
            <video></video><script>
              const video=document.querySelector('video')
              new MutationObserver(()=>parent.postMessage('controls:'+video.controls,'*')).observe(video,{attributes:true,attributeFilter:['controls']})
              const canvas=document.createElement('canvas')
              const ctx=canvas.getContext('2d')
              video.muted=true
              video.srcObject=canvas.captureStream(10)
              ctx.fillStyle='#187a63'
              ctx.fillRect(0,0,canvas.width,canvas.height)
              video.play().then(()=>parent.postMessage('video-ready','*'))
            </script>`)
          return
        }
        if (req.url === '/photo') {
          res.end(`<!doctype html><style>html,body{height:100%;margin:0}iframe{border:2px solid;padding:0;width:100%;height:100%;display:block;box-sizing:border-box}</style>
        <iframe srcdoc="<style>body{margin:0;height:100%;display:grid;place-items:center}</style><img width='154' height='42' src='/picture.svg'>" onload="parent.postMessage('photo-ready','*')"></iframe>`)
          return
        }
        if (req.url === '/picture.svg') {
          res.setHeader('Content-Type', 'image/svg+xml')
          res.end(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 308 84"><rect width="308" height="84" fill="#173d51" /></svg>',
          )
          return
        }
        res.end(`<style>*{box-sizing:border-box}body{margin:0}input{display:block;width:100%;height:100%;background:#c8dcd4;font-size:18px}</style>
      <input type="text" value="A garden in Rome">
      <script>
      function report(){parent.postMessage('field:'+document.querySelector('input').dir,'*')}
      new MutationObserver(report).observe(document.querySelector('input'),{attributes:true,attributeFilter:['dir']})
      document.addEventListener('contextmenu',e=>parent.postMessage('hit:'+e.clientX+','+e.clientY,'*'))
      report()
      </script>`)
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const address = server.address()
        if (!address || typeof address === 'string') throw Error('Local frame failed to start')
        await d.skip()
        await d.open()
        await d.ready('Hotel de Russie')
        await d.guest(`(()=>{
      const frame=document.createElement('iframe')
      window.events=[]
      addEventListener('message',e=>{if(e.source===frame.contentWindow) events.push(e.data)})
      frame.id='garden'
      frame.style.cssText='position:absolute;right:32px;top:42px;width:228px;height:72px;border:4px solid #487669'
      frame.src='http://127.0.0.1:${address.port}/input'
      document.body.append(frame)
    })()`)
        await expect.poll(() => d.guest('window.events')).toEqual(['field:'])
        const topDir = () => d.guest("document.querySelector('input').dir")
        await pick(d, () => d.guestClick('input', [], undefined, 'right'), [
          'Writing direction',
          'Left to right',
        ])
        await expect.poll(topDir).toBe('ltr')
        if (scaled) {
          const initial = await d.guest<number>('devicePixelRatio')
          if (scaled === 'padded')
            await d.guest("document.querySelector('#garden').style.padding='3.7px 5.2px 6px 9.5px'")
          await d.guest("document.querySelector('#garden').style.transform='scale(1.25)'")
          await d.guestKey('=', [primary])
          await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(initial * 1.1, 3)
        }
        await pick(d, () => rightClickFrame(d), ['Writing direction', 'Right to left'])
        await d.snap(info.outputPath('menu-subframe.png'))
        await expect.poll(() => d.guest('window.events')).toContain('field:rtl')
        expect(await topDir()).toBe('ltr')
        // An open native menu must expire with the document that opened it.
        const pending = await d.app.evaluateHandle(({ Menu }) => {
          const slot: { choose?: () => unknown } = {}
          const original = Menu.prototype.popup
          Menu.prototype.popup = function (options) {
            Menu.prototype.popup = original
            const entry = this.items
              .find((row) => row.label === 'Writing direction')
              ?.submenu?.items.find((row) => row.label === 'Left to right')
            if (entry) slot.choose = () => Reflect.apply(entry.click, entry, [{}, options?.window])
          }
          return slot
        })
        await rightClickFrame(d)
        await expect.poll(() => pending.evaluate((slot) => !!slot.choose)).toBe(true)
        // The native menu and the child frame's postMessage arrive on
        // different queues. Drain both clicks before resetting the log.
        await expect.poll(() => d.guest("events.filter(e => e.startsWith('hit:')).length")).toBe(2)
        const navigate = (path: string) =>
          d.guest(`(()=>{
          const frame=document.querySelector('#garden')
          window.events=[]
          frame.src=new URL('${path}',frame.src).href
        })()`)
        await navigate('/again')
        await expect.poll(() => d.guest('window.events')).toEqual(['field:'])
        await pending.evaluate(async (slot) => {
          await slot.choose?.()
        })
        await pending.dispose()
        expect(
          await d.guest(
            'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(window.events))))',
          ),
        ).toEqual(['field:'])
        await navigate('/player')
        await expect.poll(() => d.guest('window.events')).toContain('video-ready')
        await pick(d, () => rightClickFrame(d), ['Show all controls'])
        await expect.poll(() => d.guest('window.events')).toContain('controls:true')
        await navigate('/photo')
        await expect.poll(() => d.guest('window.events')).toContain('photo-ready')
        let pinch = 1
        if (scaled === 'pinch') {
          await d.guestPinch(1.38, 640, 120)
          await expect.poll(() => d.guest<number>('visualViewport.scale')).toBeGreaterThan(1.25)
          pinch = await d.guest<number>('visualViewport.scale')
        }
        await pick(d, () => rightClickFrame(d), ['Capture Image…'])
        await expect(d.page.locator('.capture-menu')).toBeVisible()
        await d.snap(info.outputPath('nested-image.png'))
        const box = (await d.page.locator('.cap-lens').boundingBox())!
        const scale = scaled ? 1.1 * 1.25 * pinch : 1
        expect(Math.abs(box.width - 154 * scale)).toBeLessThan(scaled ? 1 : 0.05)
        expect(Math.abs(box.height - 42 * scale)).toBeLessThan(scaled ? 1 : 0.05)
        const pixel = await d.page.getByAltText('Selected area').evaluate((image: HTMLImageElement) => {
          const ctx = document.createElement('canvas').getContext('2d')!
          ctx.drawImage(image, 0, 0, 20, 20)
          return Array.from(ctx.getImageData(10, 10, 1, 1).data)
        })
        expect(pixel).toEqual([23, 61, 81, 255])
      } finally {
        server.close()
        server.closeAllConnections()
      }
    },
  )
