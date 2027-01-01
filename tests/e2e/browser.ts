import { sound } from './sound'
import { captureNative, captureViews, hostedMac } from './windowCapture'
import { test as base, expect } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Locator, type Page } from 'playwright'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Workspace } from '../../src/shared/types'

// The same loopback-only launch policy applies to Playwright and to
// independent Chromium timing probes on the hosted Linux runner.
export function fixtureArgs(entry: string) {
  // Never use a physical camera or microphone. Keep CSS-to-canvas
  // sampling independent of the test host's display profile.
  return [entry, '--force-color-profile=srgb', '--use-fake-device-for-media-stream']
}

export function sidebarFill(target: Locator) {
  return expect.poll(() =>
    target.evaluate((element) => getComputedStyle(element, '::before').backgroundColor),
  )
}

export const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const webpage = (title: string) =>
  '<!doctype html><meta charset="utf-8"><title>' +
  title +
  '</title>' +
  (title === 'A postcard from Rome' ? '<style>body{min-height:3000px}</style>' : '') +
  '<style>body{background:#f5f1e6;color:#302411;max-width:690px;margin:8% auto;font:19px Georgia;padding:0 8%}header{color:#71563f;font:12px Arial;letter-spacing:3px;border-bottom:1px solid #4322;padding-bottom:12px}h1{font-size:46px;font-weight:400}a{color:inherit;font-size:17px;display:block;margin:15px 0}input{padding:12px;background:#ffffff77;border-radius:6px;border:1px solid #0002;font-size:17px}</style>' +
  '<header>TRAVEL JOURNAL</header><h1>' +
  title +
  '</h1><p>Rome, Italy</p><a id="link" href="/next">Explore the gardens</a><a id="new" href="/elsewhere" target="_blank">Around the city</a><a id="file" href="/download">Download guide</a><input name="notes" aria-label="Notes" value="Testing"/>' +
  (title === 'A postcard from Rome'
    ? '<p id="long-quote" style="margin-top:1550px">Postcard from Villa Borghese</p>'
    : '')

export class Desktop {
  app!: ElectronApplication
  private child?: ReturnType<ElectronApplication['process']>
  private firstTabAfterSetup = false
  page!: Page
  errors: string[] = []
  constructor(
    readonly profile: string,
    readonly url: string,
    private readonly mapSecureFixture = false,
    private readonly firstLaunchDefaults = false,
    private readonly boostWindow = false,
  ) {}
  async launch(
    entry = '.',
    notificationBus?: string,
    { scrollers, titleZoom }: { scrollers?: 'Always' | 'WhenScrolling'; titleZoom?: boolean } = {},
  ) {
    this.app = await electron.launch({
      // Playwright otherwise silently disables Chromium's sandbox on every Linux launch.
      chromiumSandbox: true,
      args: [
        ...fixtureArgs(entry),
        // Starting Chromium at 2× also scales its layout rounding. A late
        // device-metrics override alone can retain a one-point paint grid.
        ...(process.env.ARC_TEST_RETINA === '1' ? ['--force-device-scale-factor=2'] : []),
        ...(scrollers && process.platform === 'darwin' ? ['-AppleShowScrollBars', scrollers] : []),
        ...(titleZoom && process.platform === 'darwin' ? ['-AppleActionOnDoubleClick', 'Maximize'] : []),
        ...(this.mapSecureFixture
          ? [
              '--host-resolver-rules=MAP timetable.test 127.0.0.1, MAP openwrt 127.0.0.1, MAP xn--bcher-kva 127.0.0.1',
            ]
          : []),
      ],
      // Let Electron change live sites’ color scheme with the Appearance menu.
      colorScheme: null,
      env: {
        ...process.env,
        ...(notificationBus && { DBUS_SESSION_BUS_ADDRESS: notificationBus }),
        ARC_TEST_PROFILE: this.profile,
        // Single-window pixel tests compare the in-window fallback on every platform.
        // The panel suite uses the normal Mac path and the same window on Linux.
        ARC_BOOST_PANEL: this.boostWindow ? (process.platform === 'darwin' ? '' : '1') : '0',
        ARC_TEST_FIRST_LAUNCH: this.firstLaunchDefaults ? '1' : '0',
      },
      timeout: 20_000,
    })
    this.child = this.app.process()
    this.child.stderr?.on('data', (data) => {
      const message = String(data)
      if (/Failed to save the sidebar|Uncaught exception/.test(message))
        this.errors.push(message.slice(0, 800))
      if (/Uncaught|Error:|TypeError|ReferenceError|Cannot|Exception/.test(message))
        console.log(message.slice(0, 1200))
    })
    this.app.on('window', (page) =>
      page.on('pageerror', (error) => this.errors.push(error.stack ?? error.message)),
    )
    this.page = await this.app.firstWindow()
    // A test's simulated answer also applies during an icon provider
    // outage. Keep the actual panel when no mock is installed.
    if (process.platform === 'darwin')
      await this.app.evaluate(({ BaseWindow, dialog }) => {
        const local = process
          .getBuiltinModule('node:module')!
          .createRequire(process.cwd() + '/question.cjs')
        const binding = Object.values(local.cache).find((m) => m?.filename?.endsWith('/window.node'))
          ?.exports as
          | {
              browserMessage?: (handle: Buffer | undefined, options: string, sync: boolean) => unknown
            }
          | undefined
        const message = binding?.browserMessage
        if (!binding || !message) return
        const { showMessageBox, showMessageBoxSync } = dialog
        binding.browserMessage = (handle, options, sync) => {
          const method = sync ? dialog.showMessageBoxSync : dialog.showMessageBox
          if (method === (sync ? showMessageBoxSync : showMessageBox))
            return message(handle, options, sync)
          const win =
            handle &&
            BaseWindow.getAllWindows().find(
              (w) => !w.isDestroyed() && w.getNativeWindowHandle().equals(handle),
            )
          const payload = JSON.parse(options)
          return win ? method(win, payload) : method(payload)
        }
      })
    // Chromium announces restored renderers as they attach. The first one
    // Playwright sees can be a background window. WindowSession creates the
    // foreground browser first, so select by native ID before changing its frame.
    const nativeIds = await this.app.evaluate(({ BaseWindow }) =>
      BaseWindow.getAllWindows()
        .filter((win) => 'webContents' in win)
        .map((win) => win.id)
        .sort((a, b) => a - b),
    )
    if (nativeIds.length > 1) {
      await expect.poll(() => this.app.windows().length).toBeGreaterThanOrEqual(nativeIds.length)
      for (const page of this.app.windows()) {
        const handle = await this.app.browserWindow(page)
        const id = await handle.evaluate((win) => win.id)
        await handle.dispose()
        if (id === nativeIds[0]) {
          this.page = page
          break
        }
      }
    }
    this.page.setDefaultTimeout(7000)
    // The first window on a cold hosted Mac may be attached while its
    // renderer is still starting. Give just the initial document the
    // same budget as Electron startup, keeping interaction checks short.
    await this.page.locator('.app').waitFor({ timeout: 20_000 })
    const browser = await this.app.browserWindow(this.page)
    // Cocoa can restore the original welcome frame as it orders the
    // window on screen. Resize only after the browser is visible, then
    // confirm that the renderer has presented the fixture dimensions.
    try {
      await expect.poll(() => browser.evaluate((win) => win.isVisible())).toBe(true)
      await expect
        .poll(async () => {
          await browser.evaluate(async (win) => {
            // Resizing fires move/resize and refreshes the window session's
            // save timer synchronously. An inspector evaluation can arrive
            // between Node selecting that timer and invoking its callback.
            await new Promise<void>((done) => setImmediate(done))
            const [w, h] = win.getContentSize()
            if (w !== 1024 || h !== 640) win.setContentSize(1024, 640)
          })
          return this.page.evaluate(
            () =>
              new Promise<number[]>((resolve) =>
                requestAnimationFrame(() => resolve([innerWidth, innerHeight])),
              ),
          )
        })
        .toEqual([1024, 640])
    } finally {
      await browser.dispose()
    }
  }
  get running() {
    return this.child?.exitCode === null && this.child.signalCode === null
  }
  async shutdown() {
    const child = this.child
    if (!child || !this.running) return
    // Report which acknowledgement was missing on a timeout. Record no
    // window titles, URLs or content from the application under test.
    const pending = new Set(['quit request', 'close event', 'process exit'])
    const exited = new Promise<void>((resolve) =>
      child.once('exit', () => {
        pending.delete('process exit')
        resolve()
      }),
    )
    // An unhandled exception during quit can leave the Electron inspector
    // waiting forever. Fail this test with the original diagnostic and reap
    // only its temporary app before Playwright times out the entire worker.
    let timeout: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        const detail = this.errors.at(-1) ?? 'no exception reported'
        reject(
          new Error(
            'Electron test application did not quit within 12s (waiting for ' +
              [...pending].join(', ') +
              '): ' +
              detail,
          ),
        )
      }, 12_000)
    })
    try {
      // ElectronApplication.close() invokes app.quit() from a V8 inspector
      // interrupt. That can dismantle the focused view in its own callback
      // or clear a timer between Node checking and calling _onTimeout.
      // Deliver the normal quit request as an event-loop task, and still
      // require the child process to exit successfully within the deadline.
      const close = this.app.waitForEvent('close').then(() => pending.delete('close event'))
      const quit = this.app
        .evaluate(({ app }) => {
          setImmediate(() => app.quit())
        })
        .catch((error) => {
          // A fast Mac exit can destroy the inspector context before it
          // delivers the acknowledgment. Still require the close event
          // and an actual zero exit code from this exact child below.
          if (!String(error).includes('Execution context was destroyed')) throw error
        })
        .then(() => pending.delete('quit request'))
      await Promise.race([Promise.all([quit, close, exited]), deadline])
      if (child.exitCode !== 0)
        throw new Error(
          'Electron exited with ' +
            (child.signalCode ?? child.exitCode) +
            ': ' +
            (this.errors.at(-1) ?? 'no exception reported'),
        )
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      await exited
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }
  async restart(notificationBus?: string) {
    await this.shutdown()
    await this.launch('.', notificationBus)
  }
  // A protected dialog must have native focus too. Chromium can report
  // DOM focus while AppKit is still showing its initially hidden window.
  async waitForWindowFocus(page: Page) {
    const owner = await this.app.browserWindow(page)
    try {
      await expect.poll(() => owner.evaluate((w) => w.isVisible() && w.isFocused())).toBe(true)
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true)
    } finally {
      await owner.dispose()
    }
  }
  async beginSetup() {
    // Let Escape finish the entrance before aiming at the visible arrow.
    const intro = this.page.locator('.intro')
    if (await intro.evaluate((el) => el.classList.contains('starting')))
      await this.page.keyboard.press('Escape')
    await expect(intro).toHaveClass(/settled/)
    await this.page.getByLabel('Continue', { exact: true }).click()
    await expect(intro).toHaveClass(/intro-options/)
  }
  async skip() {
    await this.page.getByRole('button', { name: 'Skip Setup' }).click()
    await expect(this.page.locator('.side-row.current')).toContainText('Getting Started')
    this.firstTabAfterSetup = hostedMac
  }
  async snap(file: string, page = this.page) {
    // Capture the settled state. Keep production motion on for these runs.
    const mark = await page.evaluate(async () => {
      await document.fonts.ready
      const finite = document
        .getAnimations()
        .filter(
          (a) => a.playState !== 'paused' && Number.isFinite(a.effect?.getComputedTiming().endTime),
        )
      await Promise.allSettled(finite.map((a) => a.finished))
      return document.hidden ? null : Number(document.timeline.currentTime)
    })
    // A changed DOM can precede the compositor by a frame. Follow its timeline
    // even for animations sampled while the page's JS clock is paused.
    if (mark !== null)
      await expect
        .poll(
          () =>
            page.evaluate(() => (document.hidden ? Infinity : Number(document.timeline.currentTime))),
          { intervals: [16] },
        )
        .toBeGreaterThan(mark + 33)
    // CDP Page.captureScreenshot transiently stretches every webview to the
    // outer window size. Capture the composed window without changing layout.
    const main = await this.app.browserWindow(page)
    try {
      await mkdir(dirname(file), { recursive: true })
      if (await captureNative(main, file)) return
      const data = await captureViews(page, main)
      await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
    } finally {
      await main.dispose()
    }
  }
  async snapshot(): Promise<Workspace> {
    return this.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).data)
  }
  // A window restored from the previous launch keeps its own width.
  async resizeSidebar(target: number) {
    const p = this.page
    const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
    const width = Number(await grip.getAttribute('aria-valuenow'))
    if (width !== target) {
      const rect = (await grip.boundingBox())!
      const x = rect.x + rect.width / 2
      await p.mouse.move(x, 190)
      await p.mouse.down()
      await p.mouse.move(x + target - width, 190, { steps: 4 })
      await p.mouse.up()
    }
    await expect(grip).toHaveAttribute('aria-valuenow', String(target))
  }
  async open(url = this.url) {
    // Opening the Command Bar doesn't navigate the test window. A
    // startup navigation can still be pending in a guest. Wait for the
    // actual combobox in enter() instead of that unrelated document.
    // On a cold hosted Mac the first Playwright click after setup can
    // spend over 7 s in dispatch before the renderer receives pointermove.
    // Give that one dispatch the startup budget. Keep enter() independent.
    const timeout = this.firstTabAfterSetup ? 20_000 : undefined
    this.firstTabAfterSetup = false
    await this.page
      .locator('button.new-tab,.side-row.new-tab')
      .first()
      .click({ noWaitAfter: true, timeout })
    await this.enter(url)
  }
  async enter(value: string) {
    const bar = this.page.getByRole('combobox', { name: /Search or Enter URL/ })
    await bar.fill(value)
    await bar.press('Enter')
    await expect(bar).toHaveCount(0)
  }
  async dragSidebarClosed() {
    const p = this.page
    const divider = p.getByRole('separator', { name: 'Resize Sidebar' })
    // Wait for the settled hit area if a keyboard shortcut just revealed it.
    await expect(p.locator('.app')).not.toHaveClass(/sidebar-toggling/)
    await divider.hover()
    const box = (await divider.boundingBox())!
    await p.mouse.down()
    await p.mouse.move(42, box.y + box.height / 2, { steps: 10 })
    await p.mouse.up()
    await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  }
  async scrollPhase(name: import('../../src/shared/bridge').Events['scrollPhase']) {
    const win = await this.app.browserWindow(this.page)
    try {
      await win.evaluate((window, name) => window.webContents.send('arc:notice:scrollPhase', name), name)
      await this.page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
    } finally {
      await win.dispose()
    }
  }
  async setWindowFullScreen(on: boolean, page = this.page) {
    const handle = await this.app.browserWindow(page)
    try {
      const full = () =>
        handle.evaluate(
          (win) =>
            win.isFullScreen() ||
            (typeof win.isSimpleFullScreen === 'function' && win.isSimpleFullScreen()),
        )
      if ((await full()) !== on) await page.evaluate(() => window.arc.request('window', 'fullscreen'))
      await expect.poll(full).toBe(on)
      if (process.platform === 'darwin' && process.env.ARC_IN_PLACE_FULLSCREEN === '1')
        expect(await handle.evaluate((win) => win.isSimpleFullScreen())).toBe(on)
    } finally {
      await handle.dispose()
    }
  }
  // CDP's page.keyboard skips Electron's before-input-event when a guest
  // owns focus. Send native key events to the actual guest in these tests.
  async guestKey(
    keyCode: string,
    modifiers: Electron.KeyboardInputEvent['modifiers'] = [],
    locator = '.page-frame.active webview',
  ) {
    const id = await this.page
      .locator(locator)
      .first()
      .evaluate((element) => (element as Electron.WebviewTag).getWebContentsId())
    await this.app.evaluate(
      async ({ webContents }, { id, keyCode, modifiers }) => {
        // The inspector can interrupt a running main-process timer. Native
        // focus and input can synchronously tear down that timer, so send
        // the complete sequence together on a fresh event-loop turn.
        await new Promise<void>((done) => setImmediate(done))
        const wc = webContents.fromId(id)!
        wc.focus()
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
      },
      { id, keyCode, modifiers },
    )
  }
  async guestPinch(factor: number, x = 260, y = 180, locator = '.page-frame.active webview') {
    const id = await this.page
      .locator(locator)
      .first()
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    await this.app.evaluate(
      async ({ webContents }, { id, factor, x, y }) => {
        const guest = webContents.fromId(id)!
        guest.debugger.attach()
        try {
          await guest.debugger.sendCommand('Input.synthesizePinchGesture', {
            x,
            y,
            scaleFactor: factor,
            relativeSpeed: 650,
            gestureSourceType: 'mouse',
          })
        } finally {
          guest.debugger.detach()
        }
      },
      { id, factor, x, y },
    )
  }
  async guestClick(
    selector: string,
    modifiers: Electron.MouseInputEvent['modifiers'] = [],
    locator = '.page-frame.active webview',
    button: 'left' | 'right' | 'middle' = 'left',
  ) {
    const { id, x, y } = await this.page
      .locator(locator)
      .first()
      .evaluate(async (node, selector) => {
        const view = node as Electron.WebviewTag
        const { x, y, width, height, left, top, scale } = await view.executeJavaScript(
          '({...document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect().toJSON(),' +
            'left:visualViewport.offsetLeft,top:visualViewport.offsetTop,scale:visualViewport.scale})',
        )
        const zoom = scale * view.getZoomFactor()
        return {
          id: view.getWebContentsId(),
          x: Math.round((x + width / 2 - left) * zoom),
          y: Math.round((y + height / 2 - top) * zoom),
        }
      }, selector)
    await this.app.evaluate(
      async ({ webContents }, { id, x, y, modifiers, button }) => {
        await new Promise<void>((done) => setImmediate(done))
        const wc = webContents.fromId(id)!
        wc.focus()
        wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers })
        wc.sendInputEvent({ type: 'mouseDown', button, clickCount: 1, x, y, modifiers })
        wc.sendInputEvent({ type: 'mouseUp', button, clickCount: 1, x, y, modifiers })
      },
      { id, x, y, modifiers, button },
    )
  }
  async guest<T = unknown>(script: string, locator = '.page-frame.active webview'): Promise<T> {
    return this.page
      .locator(locator)
      .first()
      .evaluate((node, js) => (node as Electron.WebviewTag).executeJavaScript(js, true), script)
  }
  async ready(title: string) {
    await expect
      .poll(() => this.guest<string>('document.title').catch(() => ''), {
        message: 'Waiting for web page ' + title,
      })
      .toBe(title)
    await this.readyForPageInput()
  }
  async readyForPageInput() {
    // A script or the parser can set the title while a new document is
    // still behind the first-paint curtain. Wait for its viewport before
    // sending physical keys and clicks. Do not wait for network idle.
    if (process.env.ARC_NATIVE_PAGES !== '0') {
      await this.page.waitForFunction(
        () => {
          const node = document.querySelector<HTMLElement>('.page-frame.active webview')
          if (!node?.hasAttribute('data-native-page')) return true
          return (
            node.dataset.guestId &&
            !node.parentElement?.querySelector('.page-canvas,.elsewhere.restoring')
          )
        },
        undefined,
        { timeout: 7000 },
      )
      await this.page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      )
    }
  }
}
// A native probe starts its own Electron process without an inspector.
// Give it the same disposable profile and loopback documents as Desktop
// without launching a second app or creating any first-run state.
export interface FixtureHost {
  profile: string
  url: string
  executable: string
}
type Fixtures = {
  host: FixtureHost
  boostWindow: boolean
  desktop: Desktop
  mapSecureFixture: boolean
  firstLaunchDefaults: boolean
}
// The first Electron launch on a fresh hosted Mac can take 35–45 seconds.
// Charge that setup separately, keeping all action and assertion limits.
let firstMacLaunch = process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true'
export const test = base.extend<Fixtures>({
  mapSecureFixture: [false, { option: true }],
  firstLaunchDefaults: [false, { option: true }],
  boostWindow: [false, { option: true }],
  host: async ({}, use) => {
    const profile = await mkdtemp(join(tmpdir(), 'arc-e2e-'))
    let hits = 0
    const server = createServer((req, res) => {
      const uri = req.url ?? '/'
      if (uri === '/passive-cast') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><title>Passive sender</title><script>
          new PresentationRequest("/cast-receiver").start().catch(e=>window.refusal=e.name)
        </script>`)
      } else if (uri === '/cast-receiver') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><title>Independent presentation</title>
        <style>body{background:#ce0319}</style>
        <script>
          navigator.presentation.receiver.connectionList.then(list=>{
            const link=list.connections[0]
            link.onmessage=e=>{
              if(typeof e.data==='string'){
                link.send(e.data+'|'+document.cookie+'|'+link.state)
                document.body.style.background='#121cc9'
              }else link.send(e.data)
            }
          })
        </script>`)
      } else if (uri === '/submitted-form') {
        req.resume()
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(webpage('Received ' + req.method))
      } else if (uri === '/little-redirect') {
        const port = (server.address() as AddressInfo).port
        res.writeHead(302, { Location: 'http://localhost:' + port + '/next' })
        res.end()
      } else if (uri === '/redirect') {
        res.writeHead(302, { Location: '/next' })
        res.end()
      } else if (uri === '/content-sample') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "style-src 'none'",
          'Cache-Control': 'no-store',
        })
        res.end(`<!doctype html><title>Document rules</title>
          <style>body{color:rgb(244,55,66)}</style>
          <script>window.loads=['inline']</script><script src="/ordinary.js"></script>
          <img id="picture" src="/content-pixel" alt="Pixel">
          <img id="embedded" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E" alt="Inline">
          <p>Content sample</p>`)
      } else if (uri === '/content-pixel') {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' })
        res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')
      } else if (uri === '/filters' || uri === '/filters-peek') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "style-src 'none'",
        })
        res.end(`<!doctype html><title>Filter test</title>
              <script>window.loads=[]</script>
              <script src="/ads/cbr.js"></script>
              <script src="/_lib/ga.js"></script>
              <script src="/cookie-notice-demo.js"></script>
              <script src="/ordinary.js"></script>
              <main id="article">Ordinary page content</main>
              <div class="ad--300x250">An ad</div>
              <div id="onetrust-banner-sdk"><button onclick="window.consent=true">Accept</button></div>
              <div class="coksima-consent-wrapper">Second notice</div>
              <input id="draft" value="draft">
              <a href="/filters-peek" id="link">Another story</a>`)
      } else if (
        ['/ads/cbr.js', '/_lib/ga.js', '/cookie-notice-demo.js', '/ordinary.js'].includes(uri)
      ) {
        res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' })
        res.end('window.loads.push(' + JSON.stringify(uri) + ')')
      } else if (uri === '/palette') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "style-src 'none'",
        })
        res.end(`<!doctype html><script>
          window.initial = getComputedStyle(document.documentElement).getPropertyValue('--arc-palette-background').trim()
        </script><title>Color sample</title><input value="draft"><a id="link" href="/next">Explore</a>`)
      } else if (uri === '/no-presentation') {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Permissions-Policy': 'display-capture=()' })
        res.end(webpage('Restricted page'))
      } else if (uri === '/fr') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><html lang="fr-FR"><title>Jardin de Paris</title>
        <style>body{max-width:600px;margin:10vh auto;background:#f2ede4;color:#154739;font:21px Georgia}h1{font:48px Georgia;margin:0 0 20px}small{letter-spacing:2px;text-transform:uppercase;display:block;font:12px system-ui;margin-bottom:48px}a{color:inherit}</style>
        <body><small>Paris, France</small><h1>La vie est belle.</h1>
        <p>Je voudrais réserver une chambre pour deux personnes.</p>
        <a href="/next" translate="no">Jardin de Paris</a>
        <input type="hidden" value="La vie est belle."><div contenteditable="true" hidden>Bonjour le monde !</div></body></html>`)
      } else if (uri.startsWith('/long.wav') || uri === '/ding.wav') {
        sound(req, res)
      } else if (uri === '/music' || uri === '/radio' || uri === '/podcast' || uri === '/ding') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        const title =
          uri === '/music'
            ? 'Night Train'
            : uri === '/radio'
              ? 'The Radio Club'
              : uri === '/podcast'
                ? 'Library Hours'
                : 'Notification'
        res.end(
          webpage(title) +
            '<audio id="track" controls src="' +
            (uri === '/ding' ? '/ding.wav' : '/long.wav?' + uri.slice(1)) +
            '"></audio>',
        )
      } else if (uri === '/feed' || uri === '/manual-feed' || uri === '/fixed-feed') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><title>Reading list</title><body><input value="Testing">
        <script>
        if(location.pathname === '/manual-feed') history.scrollRestoration='manual'
        const article = document.body.appendChild(document.createElement('article'))
        const fixed = location.pathname === '/fixed-feed'
        if (fixed) {
          document.body.style.margin = '0'
          document.documentElement.style.overflowY = 'scroll'
          document.documentElement.style.height = document.body.style.height = '100%'
        }
        window.expandList = () => (fixed ? article : document.body).style.height = '3000px'
        </script>`)
      } else if (uri === '/cached') {
        res.writeHead(200, { 'Cache-Control': 'max-age=7200, immutable', 'Content-Type': 'text/plain' })
        res.end(String(++hits))
      } else if (uri === '/sample-bytes') {
        res.writeHead(200, {
          'Content-Type': 'text/plain',
          'Content-Length': '65536',
          'Cache-Control': 'no-store',
        })
        res.end('a'.repeat(65536))
      } else if (uri === '/download-tidy') {
        res.writeHead(200, {
          'Content-Type': 'text/plain',
          'Content-Disposition': 'attachment; filename=rome_travel_guide.txt',
        })
        res.end('Travel guide')
      } else if (uri === '/download') {
        res.writeHead(200, {
          'Content-Type': 'text/plain',
          'Content-Disposition': 'attachment; filename=Rome.txt',
        })
        res.end('Travel journal')
      } else if (uri === '/split-title') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(webpage('Cra - Free, open-source'))
      } else if (uri === '/favicon.ico') {
        res.writeHead(204)
        res.end()
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(
          webpage(
            uri === '/'
              ? 'Hotel de Russie'
              : uri === '/next'
                ? 'Italian Gardens'
                : uri === '/elsewhere'
                  ? 'Around Rome'
                  : 'A postcard from Rome',
          ),
        )
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      await use({
        profile,
        url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/',
        executable: createRequire(import.meta.url)('electron') as string,
      })
    } finally {
      server.close()
      server.closeAllConnections()
      await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })
    }
  },
  desktop: async ({ host, mapSecureFixture, firstLaunchDefaults, boostWindow }, use, testInfo) => {
    const desktop = new Desktop(
      host.profile,
      host.url,
      mapSecureFixture,
      firstLaunchDefaults,
      boostWindow,
    )
    try {
      const cold = firstMacLaunch && testInfo.workerIndex === 0 && testInfo.timeout > 0
      firstMacLaunch = false
      const original = testInfo.timeout
      const started = Date.now()
      if (cold) testInfo.setTimeout(original + 45_000)
      await desktop.launch()
      if (cold) testInfo.setTimeout(original + Math.min(Date.now() - started, 45_000))
      await use(desktop)
    } finally {
      if (desktop.running) {
        if (testInfo.status !== testInfo.expectedStatus && desktop.page && !desktop.page.isClosed()) {
          const screenshot = await desktop.page.screenshot({ timeout: 2500 }).catch(() => undefined)
          if (screenshot)
            await testInfo.attach('Window at failure', { body: screenshot, contentType: 'image/png' })
        }
        await desktop.shutdown()
      }
    }
    expect(desktop.errors).toEqual([])
  },
})
export { expect }
export const primary = process.platform === 'darwin' ? 'meta' : 'control'
