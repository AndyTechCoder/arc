import { writeFile } from 'node:fs/promises'
import { test, expect } from './browser'

test('launch motion has separate glow, mark, title and reduced-motion states', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const initial = await p.evaluate(() => ({
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    phase: document.querySelector('.intro')?.className,
    time: Math.round(performance.now()),
  }))
  console.log('Launch preferences', initial)
  if (initial.reduced) {
    await expect(p.locator('.intro.settled')).toBeVisible()
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.reload()
  }
  await expect(p.locator('.intro.starting')).toBeVisible()
  // Freeze keyframes using the browser animation timeline. No test-only
  // timing constants, selectors or animation switches in the application.
  const freeze = async (time: number) => {
    return p.evaluate(async (ms) => {
      const intro = document.querySelector<HTMLElement>('.intro.starting')!
      for (const animation of intro.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSAnimation)) continue
        animation.pause()
        animation.currentTime = ms
      }
      await new Promise<void>((release) =>
        requestAnimationFrame(() => requestAnimationFrame(() => release())),
      )
      return ['.opening-glow', '.intro-mesh', '.welcome-mark', '.meet-title path', '.welcome-next'].map(
        (selector) => Number(getComputedStyle(intro.querySelector(selector)!).opacity),
      )
    }, time)
  }
  // Capture paused states directly through the composed Electron window.
  for (const [time, key, values] of [
    [1200, 'glow', [1, 0, 0, 0, 0]],
    [4150, 'mark', [0, 1, 1, 0, 0]],
    [6850, 'title', [0, 1, 0, 1, 1]],
  ] as const) {
    const states = await freeze(time)
    expect(states).toEqual(values)
    await d.snap(info.outputPath('launch-' + key + '.png'))
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(p.locator('.intro.settled')).toBeVisible()
  await expect(p.locator('.welcome-mark')).toBeHidden()
  await expect(p.getByLabel('Continue', { exact: true })).toBeVisible()
})

test('the local setup keeps Arc’s two-column frame, supports reduced motion and remembers choices', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(1280, 800))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.getByLabel('Continue', { exact: true }).click()
  const title = p.getByRole('heading', { name: 'Arc is no longer accepting new signups' })
  await expect(title).toBeVisible()
  const gallery = p.locator('.browser-demo canvas')
  const pixel = () =>
    gallery.evaluate((c: HTMLCanvasElement) => {
      const ctx = c.getContext('2d')!
      return [...ctx.getImageData(Math.round(0.1 * c.height), Math.round(0.15 * c.height), 1, 1).data]
    })
  await expect.poll(async () => (await pixel()).slice(0, 3).every((v) => v > 0)).toBe(true)
  const { width, height } = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const center = width / 4 - 1
  const top = Math.min(height * 0.1375, 110)
  const mark = await p.locator('.setup-mark').boundingBox()
  const heading = await title.boundingBox()
  const start = await p.getByRole('button', { name: 'Start Browsing' }).boundingBox()
  const demo = await gallery.boundingBox()
  expect(Math.round(mark!.x)).toBe(Math.round(center - 18))
  expect(Math.abs(mark!.y - top)).toBeLessThan(0.5)
  expect(heading!.x).toBeCloseTo(center - 182, 1)
  expect(heading!.y).toBeCloseTo(top + 56, 1)
  expect(heading!.height).toEqual(62)
  expect(start!.y).toBeCloseTo(top + 229, 1)
  expect(start!.height).toEqual(40)
  expect(start!.width).toEqual(151)
  expect(demo!.x).toBeCloseTo(width * 0.5755, 1)
  expect(demo!.height).toBeCloseTo(height * 0.794, 1)
  const still = await pixel()
  await d.snap(info.outputPath('setup-gallery.png'))
  await p.getByRole('button', { name: 'Pick a theme and Favorites' }).click()
  await p.locator('.setup-swatches button').nth(2).click()
  await p.locator('.setup-favorites button').first().click()
  await p.keyboard.press('Escape')
  await expect(title).toBeVisible()
  expect(await pixel()).toEqual(still)
  await win.evaluate((w) => w.setContentSize(952, 696))
  await win.dispose()
  await p.getByRole('button', { name: 'Pick a theme and Favorites' }).click()
  await expect(p.locator('.setup-swatches button').nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.setup-favorites button').first()).toHaveAttribute('aria-pressed', 'false')
  await d.snap(info.outputPath('setup-choices.png'))
  await p.getByText('Start Browsing').click()
  await expect(p.locator('.favorite')).toHaveCount(1)
  await expect(p.locator('.browser-demo')).toHaveCount(0)
})

test('the setup loop changes Spaces and returns to the gallery without loading any sites', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const visits: string[] = []
  p.on('request', (request) => {
    if (/^https?:/i.test(request.url())) visits.push(request.url())
  })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // Finish the initial reveal and let the OS clock keep running separately
  // from the demo. No clock injection is needed in the app.
  await p.keyboard.press('Escape')
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 3000)
  await p.getByLabel('Continue', { exact: true }).click()
  const scene = p.locator('.browser-demo canvas')
  const sample = () =>
    scene.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!
      const scale = canvas.height / 464
      const [r, g, b] = ctx.getImageData(Math.round(70 * scale), Math.round(11 * scale), 1, 1).data
      return [r, g, b]
    })
  await expect.poll(sample).toEqual([237, 237, 237])
  let elapsed = 0
  for (const [frame, name, color] of [
    [12, 'photos', [237, 237, 237]],
    [198, 'ceramics', [239, 185, 57]],
    [248, 'conference', [197, 198, 253]],
    [313, 'home', [239, 185, 57]],
    [374, 'easel', [247, 149, 154]],
    [571, 'return', [237, 237, 237]],
  ] as const) {
    const to = Math.round((frame * 1000) / 30)
    await p.clock.fastForward(to - elapsed - 60)
    await p.clock.runFor(60)
    elapsed = to
    const pixel = await sample()
    for (let i = 0; i < 3; i++) expect(Math.abs(pixel[i] - color[i]), name).toBeLessThan(9)
    const png = await scene.evaluate(
      (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1],
    )
    await writeFile(info.outputPath('setup-' + name + '.png'), Buffer.from(png, 'base64'))
  }
  await p.clock.resume()
  expect(visits).toEqual([])
})
