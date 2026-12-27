import { test, expect, primary, type Desktop } from './browser'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { applicationAction } from './nativeMenu'
import { windowPixel } from './windowCapture'

async function fixtures(
  d: Desktop,
  work: (base: string, release: () => Promise<void>, reveal: () => Promise<void>) => Promise<void>,
) {
  let held: ServerResponse | undefined, sheet: ServerResponse | undefined
  const server = createServer((req, res) => {
    if (req.url === '/wait') {
      held = res
      return
    }
    if (req.url === '/fade-in') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      res.end(`<!doctype html><title>Dawn</title>
        <style>
          body { opacity:0; margin:0; transition:opacity .1s ease-in }
          main { min-height:100vh; background:#183059; color:white }
          .awake { opacity:1 }
        </style>
        <body><main>Welcome back</main><img src="/wait">
        <script>
          const root = document.body
          const initial = getComputedStyle(root).opacity
          setTimeout(() => {
            const start = performance.now()
            root.addEventListener('transitionend', () => {
              window.fade = { initial, state:document.readyState, elapsed:performance.now() - start }
            }, { once:true })
            root.classList.add('awake')
          }, 100)
        </script>`)
      return
    }
    if (req.url === '/opt-in') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      res.end(
        '<!doctype html><meta name="color-scheme" content="light dark"><title>Opt in</title><main>Theme by the browser</main><img src="/wait">',
      )
      return
    }
    const hold = req.url === '/held'
    if (req.url === '/early' || req.url === '/early-dark') {
      const background =
        req.url === '/early-dark' ? '<style>body{background:#181818;color:white}</style>' : ''
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      res.write(
        '<!doctype html><title>Starting</title>' +
          background +
          '<link href="/blocking.css" rel="stylesheet"><main>Read me</main><img src="/wait">',
      )
      res.end()
      return
    }
    if (req.url === '/blocking.css') {
      sheet = res
      return
    }
    const dark = req.url === '/dark'
    const fill = dark ? '#222' : '#f6f8fa'
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    res.end(`<!doctype html><title>${hold ? 'Waiting' : dark ? 'Night' : 'Day'}</title>
      <meta name="theme-color" content="#602040">
      <style>body {margin:0;background:#f5e7d5;color:#361908;font:18px system-ui;min-height:1750px}
        header {height:64px;background:linear-gradient(90deg,#e3916b 90%,${fill} 90%)}
        main{max-width:540px;margin:70px auto}a{color:inherit;display:block;margin:24px 0}</style>
      <header></header><main><h1>Along the coast</h1>
      <a id="night" href="/dark">Night</a>
      <a id="day" href="/day">Day</a>
      <a id="held" href="/held">Waiting</a>
      <a id="early-dark" href="/early-dark">Read after dark</a>${hold ? '<img src="/wait">' : ''}</main>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  try {
    await d.skip()
    await work(
      base,
      async () => {
        await expect.poll(() => !!held).toBe(true)
        held!.writeHead(204)
        held!.end()
        held = undefined
      },
      async () => {
        await expect.poll(() => !!sheet).toBe(true)
        sheet!.writeHead(200, { 'Content-Type': 'text/css' })
        sheet!.end('main { font: 28px system-ui; padding:100px }')
        sheet = undefined
      },
    )
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
const canvasPixel = (d: Desktop) => windowPixel(d, 720, 380)
async function showBar(d: Desktop) {
  const p = d.page
  await p.locator('.page-frame.active .dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await d.guestKey('D', [primary, 'shift'])
  await expect(p.locator('.page-frame.active .normal-toolbar')).toBeVisible()
}

test('the bar waits for load, samples the upper right and keeps the color through scrolling and page changes', async ({
  desktop: d,
}, info) => {
  await fixtures(d, async (base, release) => {
    const p = d.page
    await d.open(base + '/held')
    // A webview's executeJavaScript waits for load. Observe the title in
    // the shell so the image request stays open through this assertion.
    await expect(p.locator('.side-row.current')).toContainText('Waiting')
    await showBar(d)
    const bar = p.locator('.page-frame.active .normal-toolbar')
    const day = 'rgb(246, 248, 250)'
    const night = 'rgb(34, 34, 34)'
    await expect(bar).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await d.snap(info.outputPath('bar-loading.png'))
    await release()
    await expect(bar).toHaveCSS('background-color', day)
    expect(await bar.evaluate((e) => getComputedStyle(e).getPropertyValue('--rgb'))).toBe('0 0 0')
    await p.mouse.move(820, 426)
    await d.snap(info.outputPath('bar-day.png'))
    await expect
      .poll(() =>
        bar.evaluate((e) => {
          const { x } = e.getBoundingClientRect()
          return Array.from(e.querySelectorAll('.toolbar-left .icon-btn'), (b) => {
            const r = b.getBoundingClientRect()
            return r.x - x + r.width / 2
          })
        }),
      )
      .toEqual([21, 58, 95])
    await d.guestClick('#night')
    await d.ready('Night')
    await expect(bar).toHaveCSS('background-color', night)
    expect(await bar.evaluate((e) => getComputedStyle(e).getPropertyValue('--rgb'))).toBe('255 255 255')
    await d.snap(info.outputPath('bar-night.png'))
    await bar.getByLabel('Site Control Center').click()
    await p.getByRole('button', { name: 'New Boost' }).click()
    const boost = p.getByRole('dialog', { name: 'Boost Editor' })
    await boost.getByRole('button', { name: 'Zap', exact: true }).click()
    await expect(p.locator('.zap-shelf')).toHaveCSS('background-color', night)
    await expect(p.locator('.zap-shelf')).toHaveCSS('color', 'rgb(247, 247, 249)')
    await d.snap(info.outputPath('bar-zap.png'))
    await p.locator('.zap-shelf').getByRole('button', { name: 'Done' }).click()
    await boost.getByLabel('Done').click()
    await d.guest(
      'document.querySelector("header").style.background="yellow"; window.scrollTo(0,320);history.replaceState(null,"","/dark#postcard");true',
    )
    await expect.poll(() => d.guest('scrollY')).toBeGreaterThan(250)
    await p.getByRole('button', { name: 'Getting Started', exact: true }).click()
    await p.locator('.side-row').filter({ hasText: 'Night' }).click()
    await d.ready('Night')
    await d.snap(info.outputPath('bar-kept.png'))
    await expect(bar).toHaveCSS('background-color', night)
    const state = await d.snapshot()
    const item = Object.values(state.items).find(
      (x) => x.kind === 'tab' && x.pages.some((pg) => pg.url === base + '/dark#postcard'),
    )
    expect(item?.kind === 'tab' && item.pages[0].toolbarColor).toBe('#222222')
  })
})

test('a tab remembers its bar across a cold launch, including while its image is loading', async ({
  desktop: d,
}, info) => {
  await fixtures(d, async (base, release) => {
    await d.open(base + '/held')
    await expect(d.page.locator('.side-row.current')).toContainText('Waiting')
    await showBar(d)
    await release()
    const day = 'rgb(246, 248, 250)'
    await expect(d.page.locator('.page-frame.active .normal-toolbar')).toHaveCSS('background-color', day)
    await d.restart()
    const p = d.page
    await expect(p.locator('.page-frame.active .page-canvas')).toHaveCount(0)
    await expect(p.locator('.side-row.current')).toContainText('Waiting')
    const bar = p.locator('.page-frame.active .normal-toolbar')
    await expect(bar.getByLabel('Stop Loading')).toBeVisible()
    await expect(bar).toHaveCSS('background-color', day)
    await d.snap(info.outputPath('bar-resumed.png'))
    await release()
    await expect(bar.getByLabel('Reload', { exact: true })).toBeVisible()
  })
})

test('website appearance supplies the first canvas and an unstyled body paints before load', async ({
  desktop: d,
}, info) => {
  await fixtures(d, async (base, release, reveal) => {
    const p = d.page
    await applicationAction(d, 'dark')
    await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
    await d.open(base + '/early')
    await expect(p.locator('.side-row.current')).toContainText('Starting')
    const canvas = p.locator('.page-frame.active .page-canvas')
    await expect(canvas).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await expect.poll(() => canvasPixel(d)).toEqual([0, 0, 0])
    await d.snap(info.outputPath('dark-before-paint.png'))
    await applicationAction(d, 'light')
    await expect(canvas).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await applicationAction(d, 'dark')
    await expect(canvas).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await reveal()
    await expect(canvas).toHaveCount(0)
    await expect(p.locator('.sidebar').getByLabel('Stop Loading')).toBeVisible()
    await d.snap(info.outputPath('dark-after-paint.png'))
    await expect.poll(() => canvasPixel(d)).toEqual([255, 255, 255])
    await release()
    await d.ready('Starting')
    await expect(canvas).toHaveCount(0)
    await expect.poll(() => canvasPixel(d)).toEqual([255, 255, 255])
    await d.open(base + '/opt-in')
    await expect(p.locator('.side-row.current')).toContainText('Opt in')
    await expect(canvas).toHaveCount(0)
    await d.snap(info.outputPath('dark-opt-in.png'))
    await expect.poll(async () => Math.max(...(await canvasPixel(d)))).toBeLessThan(48)
    await applicationAction(d, 'light')
    await expect.poll(() => canvasPixel(d)).toEqual([255, 255, 255])
    await applicationAction(d, 'dark')
    await expect.poll(async () => Math.max(...(await canvasPixel(d)))).toBeLessThan(48)
    await release()
    await d.ready('Opt in')
    await showBar(d)
    await expect(p.locator('.page-frame.active .normal-toolbar')).toHaveCSS(
      'background-color',
      'rgb(18, 18, 18)',
    )
    await expect.poll(async () => Math.max(...(await canvasPixel(d)))).toBeLessThan(48)
  })
})

test('a slow replacement in the same tab covers the stale page until the new document paints', async ({
  desktop: d,
}, info) => {
  await fixtures(d, async (base, release, reveal) => {
    const p = d.page
    await applicationAction(d, 'dark')
    await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
    await d.open(base + '/day')
    await d.ready('Day')
    await expect.poll(() => canvasPixel(d)).toEqual([245, 231, 213])
    await d.guestClick('#early-dark')
    await expect(p.locator('.side-row.current')).toContainText('Starting')
    const canvas = p.locator('.page-frame.active .page-canvas')
    await expect(canvas).toBeVisible()
    await expect.poll(() => canvasPixel(d)).toEqual([0, 0, 0])
    await d.snap(info.outputPath('replacement-before-paint.png'))
    await reveal()
    await expect(canvas).toHaveCount(0)
    await expect.poll(() => canvasPixel(d)).toEqual([24, 24, 24])
    await expect(p.getByRole('progressbar', { name: 'Loading page' })).toBeVisible()
    await release()
    await d.ready('Starting')
    await expect(canvas).toHaveCount(0)
  })
})

test('a transparent document body finishes its CSS fade before a slow image loads', async ({
  desktop: d,
}, info) => {
  await fixtures(d, async (base, release) => {
    await d.open(base + '/fade-in')
    // Read the displayed pixels first. Executing script through WebContents
    // can block until the pending resource finishes.
    await expect(d.page.locator('.side-row.current')).toContainText('Dawn')
    await expect(d.page.locator('.page-frame.active .page-canvas')).toHaveCount(0)
    // The Mac window server can read this blue back as (25,48,89).
    // Compare its exact displayed value before and after the image loads,
    // and separately check the exact sRGB value in the document.
    await expect.poll(async () => (await canvasPixel(d))[2]).toBe(89)
    const shown = await canvasPixel(d)
    await d.snap(info.outputPath('page-fade-in.png'))
    await release()
    await d.ready('Dawn')
    expect(await canvasPixel(d)).toEqual(shown)
    expect(await d.guest('getComputedStyle(document.querySelector("main")).backgroundColor')).toBe(
      'rgb(24, 48, 89)',
    )
    expect(await d.guest('getComputedStyle(document.body).opacity')).toBe('1')
    const fade = await d.guest<{ initial: string; state: string; elapsed: number }>('window.fade')
    expect(fade).toMatchObject({ initial: '0', state: 'interactive' })
    expect(fade.elapsed).toBeLessThan(2500)
  })
})
