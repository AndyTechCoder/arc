import { test, expect, mod, primary, type Desktop } from './browser'
import type { Events } from '../../src/shared/bridge'

// Send an ordinary Chromium wheel event to the page. Only the OS phase is
// simulated. A script-created WheelEvent must not operate browser controls.
async function webGesture(d: Desktop, value: Events['scrollPhase'] | number, deltaY = 0) {
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.app.evaluate(
    async ({ webContents }, { id, value, deltaY }) => {
      const guest = webContents.fromId(id)!
      guest.focus()
      if (typeof value === 'number') {
        // Chromium delivers wheel input and the Mac phase channel through
        // different queues. Keep distinct physical gestures distinct even
        // when this test can send two complete swipes in a single frame.
        await guest.executeJavaScript(`
          window.wheelReceived = new Promise(resolve => addEventListener('wheel', event => {
            if (event.isTrusted) resolve(true)
          }, { passive: true, capture: true, once: true }))
          void 0
        `)
        guest.sendInputEvent({
          type: 'mouseWheel',
          x: 140,
          y: 185,
          deltaX: value,
          deltaY,
          canScroll: true,
          hasPreciseScrollingDeltas: true,
        })
        await guest.executeJavaScript('window.wheelReceived')
      } else guest.send('history-phase', value)
    },
    { id, value, deltaY },
  )
}

test('trackpad history waits for release, can retreat or cancel, and ignores a second impulse during momentum', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('history.pushState({}, "", "#one"); history.pushState({}, "", "#two")')
  await expect(d.page.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  const arrow = d.page.locator('.page-frame.visible .history-swipe')
  const hash = () => d.guest<string>('location.hash')
  const send = (v: Events['scrollPhase'] | number) => webGesture(d, v)
  const shape = () =>
    arrow.evaluate((node) => {
      const clip = node.getBoundingClientRect()
      const shade = node.querySelector('span')!
      const body = shade.getBoundingClientRect()
      const art = node.querySelector('svg')!.getBoundingClientRect()
      const back = !node.classList.contains('reverse')
      return {
        diameter: body.width,
        height: body.height,
        exposed: Math.round(back ? body.right - clip.left : clip.right - body.left),
        offset: Math.round((body.top + body.bottom - clip.top - clip.bottom) / 2),
        arrow: [art.width, Math.round(back ? body.right - art.right : art.left - body.left)],
        color: getComputedStyle(shade).backgroundColor,
      }
    })
  const ready = {
    diameter: 140,
    height: 150,
    exposed: 70,
    offset: 0,
    arrow: [50, 10],
    color: 'rgba(0, 0, 0, 0.75)',
  }
  await send('begin')
  await send(86)
  await expect(arrow).toContainClass('shown ready')
  // Longer than both the 86 ms release and 180 ms grouping heuristics.
  await d.page.waitForTimeout(285)
  await expect(arrow).toContainClass('shown ready')
  expect(await hash()).toBe('#two')
  expect(await shape()).toEqual(ready)
  await send(-54)
  await expect(arrow).toHaveClass('history-swipe shown')
  expect(await shape()).toEqual({ ...ready, height: 140, exposed: 35, color: 'rgba(0, 0, 0, 0.5)' })
  await send('end')
  await expect(arrow).not.toHaveClass(/shown/)
  expect(await hash()).toBe('#two')
  await send('begin')
  await send(90)
  await expect(arrow).toContainClass('shown ready')
  await send('cancel')
  await expect(arrow).not.toHaveClass(/shown/)
  expect(await hash()).toBe('#two')
  await send('begin')
  await send(33)
  await expect(arrow).toHaveClass('history-swipe shown')
  await d.page.waitForTimeout(225)
  await send(44)
  await expect(arrow).toContainClass('shown ready')
  await d.snap(info.outputPath('history-gesture.png'))
  await send('end')
  await send('momentum')
  await expect.poll(hash).toBe('#one')
  await d.page.waitForTimeout(280)
  await send(130)
  await d.page.waitForTimeout(220)
  expect(await hash()).toBe('#one')
  await expect(arrow).not.toHaveClass(/shown/)
  await send('stop')
  await send('begin')
  await send(-90)
  await expect(arrow).toHaveClass(/reverse/)
  await expect(arrow).toHaveClass(/ready/)
  expect(await shape()).toEqual(ready)
  await d.snap(info.outputPath('history-forward.png'))
  await send('end')
  await expect.poll(hash).toBe('#two')
  await expect(arrow).not.toHaveClass(/fading|shown/)
  await expect(arrow).toHaveCSS('opacity', '0')
})

test('native trackpad progress refines only a trusted wheel and cannot reverse direction in flight', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('history.pushState({}, "", "#first");history.pushState({}, "", "#next");history.back()')
  const hash = () => d.guest<string>('location.hash')
  await expect.poll(hash).toBe('#first')
  const arrow = d.page.locator('.page-frame.visible .history-swipe')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  const travel = (amount: number | null) =>
    d.app.evaluate(
      ({ webContents }, { id, amount }) => webContents.fromId(id)!.send('history-phase', amount),
      { id, amount },
    )
  const send = (v: Events['scrollPhase'] | number) => webGesture(d, v)
  // The Mac has “Swipe between pages” off. An ordinary horizontal
  // wheel remains usable on the page but cannot start history navigation.
  await send('begin')
  await travel(null)
  await send(300)
  await send('end')
  await d.guest('1')
  expect(await hash()).toBe('#first')
  await expect(arrow).not.toHaveClass(/shown/)
  await send('begin')
  await travel(0)
  await send(299)
  await travel(-199 / 200)
  await expect(arrow).toHaveClass('history-swipe shown')
  await send('end')
  expect(await hash()).toBe('#first')
  await send('begin')
  await travel(-1)
  await send('end')
  await d.guest('1')
  expect(await hash()).toBe('#first')
  await expect(arrow).not.toHaveClass(/shown/)
  await send('begin')
  await travel(-0.5)
  await send(106)
  await expect(arrow).toHaveClass('history-swipe shown')
  await expect(arrow).toHaveCSS('--distance', '35px')
  await travel(-1)
  await expect(arrow).toContainClass('shown ready')
  await travel(1)
  await send(-200)
  await expect(arrow).not.toHaveClass(/shown/)
  await send('end')
  expect(await hash()).toBe('#first')
  await send('begin')
  await send(80)
  await expect(arrow).toContainClass('shown ready')
  await travel(null)
  await expect(arrow).not.toHaveClass(/shown/)
  await send('end')
  expect(await hash()).toBe('#first')
  await send('begin')
  await send(-16)
  await expect(arrow).toHaveClass(/shown/)
  await travel(1)
  await expect(arrow).toHaveClass(/ready/)
  await send('end')
  await expect.poll(hash).toBe('#next')
})

test('a late first wheel after a Mac phase ends cannot revive a disabled gesture', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('history.pushState({}, "", "#detail")')
  await expect(d.page.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await webGesture(d, 'begin')
  await d.app.evaluate(({ webContents }, id) => {
    const page = webContents.fromId(id)!
    page.send('history-phase', null)
    page.send('history-phase', 'end')
  }, id)
  // The disabled swipe has already ended when its only wheel reaches Blink.
  await webGesture(d, 113)
  await d.page.waitForTimeout(245)
  expect(await d.guest('location.hash')).toBe('#detail')
  // An independent wheel without Mac phase information must still work.
  await webGesture(d, 113)
  await expect.poll(() => d.guest('location.hash')).toBe('')
})

test('a script, a vertical start and a mid-gesture URL change cannot navigate on release', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('history.pushState({}, "", "#one")')
  await expect(d.page.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  const arrow = d.page.locator('.page-frame.visible .history-swipe')
  const send = (v: Events['scrollPhase'] | number) => webGesture(d, v)
  await send('begin')
  await d.guest('window.dispatchEvent(new WheelEvent("wheel", {deltaX:-400, bubbles:true}))')
  await send('end')
  expect(await d.guest('location.hash')).toBe('#one')
  await send('begin')
  await webGesture(d, 2, 36)
  await d.page.waitForTimeout(220)
  await send(91)
  await d.page.waitForTimeout(115)
  await expect(arrow).not.toHaveClass(/shown/)
  await send('end')
  expect(await d.guest('location.hash')).toBe('#one')
  await expect(arrow).not.toHaveClass(/shown/)
  await send('begin')
  await send(97)
  await expect(arrow).toContainClass('shown ready')
  await d.guest('history.pushState({}, "", "#two")')
  await send('end')
  await expect(arrow).not.toHaveClass(/shown/)
  expect(await d.guest('location.hash')).toBe('#two')
})

test('a later window wheel listener can keep a gesture inside its page', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`history.pushState({}, "", "#detail")
    window.kept = 0
    window.addEventListener("wheel", event => {
      event.preventDefault()
      if (event.defaultPrevented) window.kept++
    }, {passive:false})
    new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`)
  await webGesture(d, 'begin')
  await webGesture(d, 185)
  await expect.poll(() => d.guest('kept')).toBe(1)
  await expect(d.page.locator('.page-frame.visible .history-swipe')).not.toHaveClass(/shown/)
  await webGesture(d, 'end')
  await d.page.waitForTimeout(300)
  expect(await d.guest('location.hash')).toBe('#detail')
  await webGesture(d, 195)
  await expect.poll(() => d.guest('kept')).toBe(2)
  await d.page.waitForTimeout(185)
  expect(await d.guest('location.hash')).toBe('#detail')
})

test('settings history accepts trackpad gestures over the scrollable content and holds the route through cancellation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/privacy')
  const p = d.page
  const settings = p.locator('.web-settings')
  await settings.getByRole('button', { name: 'Security', exact: true }).click()
  await expect(settings).toHaveAttribute('data-route', 'security')
  const arrow = settings.locator('.history-swipe')
  await settings.locator('main').hover()
  await d.scrollPhase('begin')
  await p.mouse.wheel(-90, 0)
  await expect(arrow).toHaveClass(/ready/)
  await d.scrollPhase('cancel')
  await expect(arrow).not.toHaveClass(/shown/)
  await expect(settings).toHaveAttribute('data-route', 'security')
  await d.scrollPhase('begin')
  await p.mouse.wheel(-90, 0)
  await expect(arrow).toContainClass('shown ready')
  await p.waitForTimeout(195)
  await expect(settings).toHaveAttribute('data-route', 'security')
  await d.scrollPhase('end')
  await expect(settings).toHaveAttribute('data-route', 'privacy')
  await d.scrollPhase('momentum')
  await p.waitForTimeout(275)
  await p.mouse.wheel(96, 0)
  await p.waitForTimeout(160)
  await expect(settings).toHaveAttribute('data-route', 'privacy')
  await d.scrollPhase('stop')
  await d.scrollPhase('begin')
  await p.mouse.wheel(90, 0)
  await expect(arrow).toHaveClass(/reverse/)
  await d.scrollPhase('end')
  await expect(settings).toHaveAttribute('data-route', 'security')
})

test('Little Arc keeps the toolbar swipe pending until release and cancellation cannot close its last page', async ({
  desktop: d,
}) => {
  await d.skip()
  const browser = d.page
  const opened = d.app.waitForEvent('window')
  await browser.keyboard.press(mod + '+Alt+n')
  d.page = await opened
  const little = d.page
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const arrow = little.locator('.history-swipe')
  const pull = async () => {
    await little.locator('.little-toolbar').hover()
    await d.scrollPhase('begin')
    await little.mouse.wheel(-105, 0)
    await expect(arrow).toContainClass('shown ready')
    await little.waitForTimeout(275)
    await expect(arrow).toContainClass('shown ready')
  }
  await pull()
  await d.ready('Italian Gardens')
  await d.scrollPhase('end')
  await d.ready('Hotel de Russie')
  await pull()
  await d.scrollPhase('cancel')
  await expect(arrow).not.toHaveClass(/shown/)
  await d.ready('Hotel de Russie')
  await pull()
  const closed = little.waitForEvent('close')
  const win = await d.app.browserWindow(little)
  await win.evaluate((w) => w.webContents.send('arc:notice:scrollPhase', 'end'))
  await closed
  await win.dispose()
  d.page = browser
  await expect(browser.locator('.side-row.current')).toContainText('Getting Started')
})

test('holding a floating sidebar swipe past the repeat delay never sends the same gesture to page history', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('history.pushState({}, "", "#before");history.pushState({}, "", "#after")')
  const hash = () => d.guest<string>('location.hash')
  const arrow = p.locator('.page-frame.visible .history-swipe')
  await expect(p.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  await d.guestKey('s', [primary])
  await expect(p.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
  await p.mouse.move(2, 450)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, width: 228 })
  await p.mouse.move(90, 490)
  await d.scrollPhase('begin')
  await webGesture(d, 'begin')
  await p.mouse.wheel(190, 0)
  const app = p.locator('.app')
  await expect(app).toHaveClass(/space-sliding/)
  // An AppKit phase is shared by the shell and page. Model the page
  // receiving a late trusted delta after the user holds the Space still.
  await p.waitForTimeout(300)
  const win = await d.app.browserWindow(p)
  try {
    await win.evaluate((w) =>
      w.webContents.send('arc:notice:swipe', { x: 625, y: 292, direction: 'right' }),
    )
  } finally {
    await win.dispose()
  }
  expect(await hash()).toBe('#after')
  await webGesture(d, 150)
  await webGesture(d, 'end')
  await d.guest('1')
  await expect(app).toHaveClass(/space-sliding/)
  await d.scrollPhase('cancel')
  await expect(app).not.toHaveClass(/space-sliding/)
  await p.waitForTimeout(300)
  expect(await hash()).toBe('#after')
  await expect(arrow).not.toHaveClass(/shown/)
  // The next gesture begins over the page. A late wheel in the other
  // direction over the floating list must leave the Space alone.
  await p.mouse.move(2, 450)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, width: 228 })
  await p.mouse.move(90, 490)
  await d.scrollPhase('begin')
  await webGesture(d, 'begin')
  await webGesture(d, 150)
  await expect(arrow).toContainClass('shown ready')
  const accepted = await p
    .locator('.sidebar')
    .evaluate((el) =>
      el.dispatchEvent(new WheelEvent('wheel', { deltaX: 370, bubbles: true, cancelable: true })),
    )
  expect(accepted).toBe(false)
  await expect(app).not.toHaveClass(/space-sliding/)
  await webGesture(d, 'end')
  await d.scrollPhase('end')
  await expect.poll(hash).toBe('#before')
  await expect(p.locator('.space-name')).toHaveText('Personal')
})
