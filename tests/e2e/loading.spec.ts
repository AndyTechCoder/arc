import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, primary } from './browser'
import { pick } from './nativeMenu'

// Hand the response back to the test so timings describe the UI, independent
// of network speed and Mac runner load.
async function controlled() {
  const replies = new Map<string, ServerResponse>()
  const server = createServer((req, res) => {
    if (req.url === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    replies.set(req.url!, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    response: async (path: string) => {
      await expect.poll(() => replies.has(path)).toBe(true)
      const reply = replies.get(path)!
      replies.delete(path)
      return reply
    },
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}

test('the first document can be stopped before response headers and a slow load widens above its card', async ({
  desktop: d,
}, info) => {
  const server = await controlled()
  try {
    await d.skip()
    const p = d.page
    // The guest can take more than one pulse to make its first request
    // on a cold Mac. Observe the actual bar from the start of navigation.
    const pulse = await p.evaluateHandle(() => {
      const sample: { peak?: DOMRect; low?: DOMRect } = {}
      const until = performance.now() + 15000
      function measure() {
        const node = document.querySelector('.load-track[data-phase="waiting"]:not([hidden])')
        if (node) {
          const frame = node.getBoundingClientRect()
          if (frame.width >= 47.6) sample.peak = frame
          if (frame.width < 43) sample.low = frame
        }
        if ((!sample.peak || !sample.low) && performance.now() < until) requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
      return sample
    })
    await d.open(server.url + '/pending')
    const reply = await server.response('/pending')
    const bar = p.getByRole('progressbar', { name: 'Loading page' })
    await expect
      .poll(() =>
        pulse.evaluate(({ peak, low }) =>
          [peak, low].map(
            (r) => r && [Math.round(r.x + r.width / 2), r.y, Math.round(r.width), r.height],
          ),
        ),
      )
      .toEqual([
        [621, 3, 48, 4],
        [621, 3, expect.any(Number), 4],
      ])
    const low = await pulse.evaluate((s) => s.low!.width)
    expect(low).toBeGreaterThanOrEqual(42.35)
    expect(low).toBeLessThan(43)
    await pulse.dispose()
    await expect(p.locator('.side-row.tab.current .row-title')).toHaveAttribute('data-tip', 'Untitled')
    await expect(p.locator('.address-body')).toHaveText('about:blank')
    await expect(p.getByLabel('Stop Loading', { exact: true })).toBeVisible()
    await expect(bar).toHaveAttribute('data-phase', 'sweeping')
    await expect.poll(() => bar.boundingBox()).toMatchObject({ x: 557, y: 3, width: 128, height: 4 })
    await d.snap(info.outputPath('load-track.png'))
    await p.getByLabel('Hide Sidebar', { exact: true }).click()
    await expect.poll(() => bar.boundingBox()).toMatchObject({ x: 448, y: 3, width: 128, height: 4 })
    await p.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+s')
    await p.getByLabel('Stop Loading', { exact: true }).click()
    await expect.poll(() => reply.destroyed).toBe(true)
    await expect(bar).toHaveCount(0)
    await p.getByLabel('Reload', { exact: true }).click()
    const retry = await server.response('/pending')
    retry.writeHead(200, { 'Content-Type': 'text/html' })
    retry.end('<!doctype html><title>Second attempt</title><body>Ready')
    await d.ready('Second attempt')
    await expect(p.getByLabel('Reload', { exact: true })).toBeVisible()
  } finally {
    server.close()
  }
})

test('a late child frame never restores Stop once the main document has finished', async ({
  desktop: d,
}) => {
  const server = await controlled()
  try {
    await d.skip()
    await d.open(server.url + '/parent')
    const page = await server.response('/parent')
    page.writeHead(200, { 'Content-Type': 'text/html' })
    page.end(
      '<!doctype html><title>The Colosseum</title><body>Early morning<script>window.addEventListener("load",()=>setTimeout(()=>{const f=document.createElement("iframe");f.src="/slow";document.body.append(f)},50))</script>',
    )
    await d.ready('The Colosseum')
    const delay = await server.response('/slow')
    await expect(d.page.getByLabel('Reload', { exact: true })).toBeVisible()
    await expect(d.page.getByRole('progressbar', { name: 'Loading page' })).toHaveCount(0)
    expect(delay.destroyed).toBe(false)
    delay.end('Done')
    await expect(d.page.getByLabel('Stop Loading', { exact: true })).toHaveCount(0)
  } finally {
    server.close()
  }
})

test('a failed reload labels the row with the host but keeps its last good title on disk', async ({
  desktop: d,
}) => {
  const server = await controlled()
  try {
    await d.skip()
    await d.open(server.url + '/index')
    const page = await server.response('/index')
    page.writeHead(200, { 'Content-Type': 'text/html' })
    page.end('<!doctype html><title>Roman Holiday</title><body>Hello')
    await d.ready('Roman Holiday')
    const row = d.page.locator('.side-row.current.tab')
    await expect(row).toContainText('Roman Holiday')
    const id = (await row.getAttribute('data-item'))!
    server.close()
    await d.guestKey('R', [primary])
    await expect(d.page.locator('.load-failed')).toBeVisible()
    await expect(row.locator('.row-title')).toHaveAttribute('data-tip', '127.0.0.1')
    await expect(d.page.getByLabel('Reload', { exact: true })).toBeVisible()
    const saved = (await d.snapshot()).items[id]
    if (saved.kind !== 'tab') throw Error('The page disappeared')
    expect(saved.pages[0].title).toBe('Roman Holiday')
  } finally {
    server.close()
  }
})

test('fullscreen keeps the loading indicator three points below the top over its toolbar', async ({
  desktop: d,
}, info) => {
  const server = await controlled()
  const p = d.page
  try {
    await d.skip()
    await d.open(server.url + '/dark')
    const first = await server.response('/dark')
    first.writeHead(200, { 'Content-Type': 'text/html' })
    first.end('<!doctype html><title>Night train</title><style>body{background:#151515}</style>')
    await d.ready('Night train')
    await p.locator('.page-frame.active .dev-toolbar').getByLabel('Site Settings').click()
    await p.getByRole('switch', { name: 'Developer Mode' }).click()
    await p.keyboard.press('Escape')
    await expect(p.locator('.page-frame.active .page-toolbar')).toHaveCount(0)
    await expect
      .poll(async () => {
        const item = Object.values((await d.snapshot()).items).find(
          (t) => t.kind === 'tab' && t.pages.some((page) => page.title === 'Night train'),
        )
        return item?.kind === 'tab' && item.pages[0].toolbarColor
      })
      .toBe('#151515')
    await d.setWindowFullScreen(true)
    await expect(p.locator('.app')).toHaveClass(/fullscreen/)
    await p.getByRole('button', { name: 'Hide Sidebar', exact: true }).first().click()
    const toolbar = p.locator('.page-frame.active .normal-toolbar')
    await expect(toolbar).toBeVisible()
    await toolbar.getByRole('button', { name: 'Reload', exact: true }).click()
    const second = await server.response('/dark')
    const bar = p.getByRole('progressbar', { name: 'Loading page' })
    await expect
      .poll(() =>
        bar.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return [
            r.top,
            r.height,
            Math.round(r.left + r.width / 2 - innerWidth / 2),
            getComputedStyle(el).getPropertyValue('--rgb').trim(),
          ]
        }),
      )
      .toEqual([3, 4, 0, '255 255 255'])
    await expect(bar).toHaveAttribute('data-phase', 'sweeping')
    await d.snap(info.outputPath('fullscreen-load-track.png'))
    second.writeHead(200, { 'Content-Type': 'text/html' })
    second.end('<!doctype html><title>Arrived</title>')
    await d.ready('Arrived')
    await expect(bar).toHaveCount(0)
    await d.setWindowFullScreen(false)
    await expect(p.locator('.app')).not.toHaveClass(/fullscreen/)
    await expect(toolbar).toHaveCount(0)
  } finally {
    server.close()
    await d.setWindowFullScreen(false)
  }
})

test('Developer Mode follows a same-tab link at commit, before the document finishes, in both directions', async ({
  desktop: d,
}) => {
  const server = await controlled()
  const p = d.page
  const local = server.url.replace('127.0.0.1', 'localhost')
  const developer = p.locator('.page-frame.active .dev-toolbar')
  const headers = { 'Content-Type': 'text/html' }
  try {
    await d.skip()
    await d.open(server.url + '/published')
    const start = await server.response('/published')
    start.writeHead(200, headers)
    start.end('<!doctype html><title>Published</title><a href="' + local + '/draft">Edit</a>')
    await d.ready('Published')
    const frame = p.locator('.page-frame.active')
    const pageId = await frame.getAttribute('data-page')
    await developer.getByLabel('Site Settings').click()
    await p.getByRole('switch', { name: 'Developer Mode' }).click()
    await p.keyboard.press('Escape')
    await expect(developer).toHaveCount(0)

    await d.guestClick('a')
    const draft = await server.response('/draft')
    // While the new site is pending the old site still owns the document.
    await expect(developer).toHaveCount(0)
    draft.writeHead(200, headers)
    draft.write('<!doctype html><title>Draft</title><a href="/publish">Publish</a>')
    await expect(developer.getByRole('combobox')).toHaveValue(local + '/draft')
    await expect(p.getByRole('progressbar', { name: 'Loading page' })).toBeVisible()
    await expect(frame).toHaveAttribute('data-page', pageId!)
    draft.end()
    await d.ready('Draft')

    await d.guestClick('a')
    const redirect = await server.response('/publish')
    redirect.writeHead(302, { Location: server.url + '/result' })
    redirect.end()
    const result = await server.response('/result')
    await expect(developer).toBeVisible()
    result.writeHead(200, headers)
    result.write('<!doctype html><title>New edition</title><body>Online')
    await expect(developer).toHaveCount(0)
    await expect(p.getByRole('progressbar', { name: 'Loading page' })).toBeVisible()
    await expect(frame).toHaveAttribute('data-page', pageId!)
    result.end()
    await d.ready('New edition')
  } finally {
    server.close()
  }
})

test('Reload stops immediately but draws the cross only after half a second on an ordinary page', async ({
  desktop: d,
}) => {
  const server = await controlled()
  const p = d.page
  try {
    await d.skip()
    await d.open(server.url + '/rotate')
    const first = await server.response('/rotate')
    first.end('<!doctype html><title>Quarter Turn</title><body>First')
    await d.ready('Quarter Turn')
    const button = p.locator('.window-header .refresh-button')
    const mark = button.locator('.reload-glyph')
    const command = (id: string) => p.evaluate((id) => window.arc.request('command', { id }), id)
    await command('devMode')
    await expect(p.getByLabel('Reload Options')).toHaveCount(0)
    await expect(mark).toHaveAttribute('data-icon', 'reload')
    const trace = await button.evaluateHandle((button) => {
      const events: { time: number; icon?: string; action: string | null }[] = []
      new MutationObserver(() => {
        const icon = button.querySelector<HTMLElement>('.reload-glyph')?.dataset.icon
        events.push({ time: performance.now(), icon, action: button.getAttribute('aria-label') })
      }).observe(button, {
        attributes: true,
        subtree: true,
        attributeFilter: ['aria-label', 'data-icon'],
      })
      return events
    })
    await command('reload')
    const pending = await server.response('/rotate')
    await expect(button).toHaveAccessibleName('Stop Loading')
    await expect(mark).toHaveAttribute('data-icon', 'stop')
    const [active, cross] = await trace.jsonValue()
    expect(active).toMatchObject({ action: 'Stop Loading', icon: 'reload' })
    expect(cross).toMatchObject({ action: 'Stop Loading', icon: 'stop' })
    expect(cross.time - active.time).toBeGreaterThanOrEqual(450)
    pending.end('<!doctype html><title>Quarter Turn</title><body>Second')
    await expect(button).toHaveAccessibleName('Reload')
    await expect(mark).toHaveAttribute('data-icon', 'reload')
    await command('reload')
    const next = await server.response('/rotate')
    await expect(button).toHaveAccessibleName('Stop Loading')
    await button.click()
    await expect.poll(() => next.destroyed).toBe(true)
    await expect(mark).toHaveAttribute('data-icon', 'reload')
    await trace.dispose()
  } finally {
    server.close()
  }
})

test('Developer Mode keeps its arrow during a request and turns twice when ignoring cache', async ({
  desktop: d,
}, info) => {
  const server = await controlled()
  const p = d.page
  try {
    await d.skip()
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await d.open(server.url + '/turn')
    const ready = await server.response('/turn')
    ready.end('<!doctype html><title>Clockwise</title><body>Ready')
    await d.ready('Clockwise')
    const rail = p.locator('.window-header')
    const button = rail.locator('.refresh-button')
    const mark = button.locator('.reload-glyph')
    await button.click()
    const ordinary = await server.response('/turn')
    await expect(button).toHaveAccessibleName('Stop Loading')
    await p.waitForTimeout(650)
    await expect(mark).toHaveAttribute('data-icon', 'reload')
    await expect(mark.locator('.reload-cross')).toHaveCount(0)
    ordinary.end('<!doctype html><title>Clockwise</title><body>One')
    await expect(button).toHaveAccessibleName('Reload')
    const trace = await rail.evaluateHandle((rail) => {
      const turns: { from: string; to: string; easing: string; duration: number }[] = []
      rail.addEventListener('transitionrun', (evt) => {
        const e = evt as TransitionEvent
        if (e.propertyName !== 'rotate' || !(e.target instanceof Element)) return
        const turning = e.target
          .getAnimations()
          .find((a) => a instanceof CSSTransition && a.transitionProperty === 'rotate')
        if (!(turning?.effect instanceof KeyframeEffect)) return
        const frames = turning.effect.getKeyframes()
        const timing = turning.effect.getComputedTiming()
        turns.push({
          from: String(frames[0].rotate),
          to: String(frames.at(-1)?.rotate),
          easing: timing.easing ?? '',
          duration: Number(timing.duration),
        })
      })
      return turns
    })
    await pick(d, button, ['Refresh (Ignore Cache)'])
    const held = await server.response('/turn')
    await expect(button).toHaveAccessibleName('Stop Loading')
    await expect(mark).toHaveAttribute('data-icon', 'double')
    const arrow = mark.locator('.reload-arrow')
    await expect(arrow).toHaveCSS('rotate', '360deg')
    await d.snap(info.outputPath('ignore-cache.png'))
    await button.click()
    await expect.poll(() => held.destroyed).toBe(true)
    await expect(arrow).toHaveCSS('rotate', '0deg')
    const turns = await trace.jsonValue()
    expect(turns).toHaveLength(2)
    expect(turns[0]).toMatchObject({ from: '0deg', to: '360deg', duration: 650 })
    expect(turns[1]).toMatchObject({ from: '360deg', to: '0deg', duration: 650 })
    const samples = turns[0].easing
      .slice(7, -1)
      .split(',')
      .map((x) => parseFloat(x))
    expect(360 * Math.max(...samples)).toBeCloseTo(392, 0)
    expect(turns[1].easing).toBe(turns[0].easing)
    await trace.dispose()
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await button.click()
    const reduced = await server.response('/turn')
    await expect(arrow).toHaveCSS('transition-duration', '0s')
    await button.click()
    await expect.poll(() => reduced.destroyed).toBe(true)
  } finally {
    server.close()
  }
})
