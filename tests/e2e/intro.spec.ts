import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile } from 'node:fs/promises'
import { test, expect } from './browser'

const run = promisify(execFile)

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
    [4920, 'mark', [0, 1, 1, 0, 0]],
  ] as const) {
    const states = await freeze(time)
    expect(states).toEqual(values)
    await d.snap(info.outputPath('launch-' + key + '.png'))
  }
  // The title rises on a wave. The spaces count as beats and punctuation
  // trails the last word. The button has a separate, slower entrance.
  await freeze(7120)
  const letters = await p.locator('.meet-title h1 path').evaluateAll((paths) =>
    paths.map((path) => {
      const style = getComputedStyle(path)
      return {
        rise: new DOMMatrixReadOnly(style.transform).m42,
        opacity: Number(style.opacity),
        blur: parseFloat(style.filter.slice(5)),
      }
    }),
  )
  expect(letters).toHaveLength(15)
  expect(letters[0].rise).toBeCloseTo(7, 0)
  expect(letters[1].rise).toBeGreaterThan(9)
  expect(Math.abs(letters[8].rise - 32.5)).toBeLessThan(1)
  expect(letters[11].rise).toBeGreaterThan(52)
  expect(letters[14].rise).toBeGreaterThan(114)
  for (const { rise, opacity, blur } of letters) {
    expect(blur).toBeCloseTo(rise / 5, 2)
    expect(opacity).toBeCloseTo(1 - rise / 140, 3)
  }
  await expect(p.locator('.welcome-next')).toHaveCSS('opacity', '0')
  await d.snap(info.outputPath('launch-wave.png'))
  const arrow = await freeze(8400)
  expect(arrow[4]).toBeCloseTo(0.66, 2)
  await d.snap(info.outputPath('launch-arrow.png'))
  expect(await freeze(9320)).toEqual([0, 1, 0, 1, 1])
  await d.snap(info.outputPath('launch-title.png'))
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
  await expect(p.locator('.intro.settled')).toBeVisible()
  // On a high-density display the window server can still have the glow
  // frame after the renderer has switched to reduced motion. Verify the
  // captured pixels, including the new backing size after a resize.
  async function captureSetup(name: string) {
    const file = info.outputPath(name + '.png')
    const [width, height] = await win.evaluate((w) => w.getContentSize())
    await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
    const scale = await p.evaluate(() => devicePixelRatio)
    const gallery = name === 'setup-gallery'
    if (!gallery) {
      const canvas = p.locator('.meet-title h1 canvas')
      const atRest = await p.evaluate(
        () => matchMedia('(resolution: 1dppx) and (min-width: 600px) and (forced-colors: none)').matches,
      )
      await expect(canvas).toBeVisible({ visible: atRest })
      await expect(p.locator('.meet-title h1 svg')).toBeVisible({ visible: !atRest })
    }
    // Other display scales and desktops that cap the size of the window
    // still run the layout checks below.
    if (![1, 2].includes(scale) || (gallery && (width !== 1280 || height !== 800))) {
      await d.snap(file)
      return
    }
    await expect(async () => {
      await d.snap(file)
      const args = gallery
        ? ['scripts/verify-setup.mjs', file]
        : ['scripts/verify-welcome.mjs', file, '', String(width), String(height)]
      await run(process.execPath, args)
    }).toPass({ timeout: 8500, intervals: [70, 180] })
  }
  await captureSetup('welcome-settled')
  await win.evaluate((w) => w.setContentSize(952, 696))
  await captureSetup('welcome-compact')
  await win.evaluate((w) => w.setContentSize(1280, 800))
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
  await captureSetup('setup-gallery')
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

test('clicking the welcome canvas before the arrow appears only skips the entrance', async ({
  desktop: d,
}) => {
  const page = d.page
  if (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload()
  }
  const arrow = page.getByLabel('Continue', { exact: true })
  const point = await arrow.evaluate((button) => {
    const animation = button
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'arrow-in')!
    animation.pause()
    animation.currentTime = 1200
    const box = button.getBoundingClientRect()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  })
  await expect(arrow).toHaveCSS('opacity', '0')
  await page.mouse.click(point.x, point.y)
  await expect(page.locator('.intro')).toHaveClass('intro settled')
  await expect(arrow).toHaveCSS('opacity', '1')
  await arrow.click()
  await expect(page.getByRole('button', { name: 'Switch from Arc…' })).toBeVisible()
})
