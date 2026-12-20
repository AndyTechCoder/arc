import { test, expect, mod } from './browser'

test('Site Search dips on Tab and Backspace and sends a short splash of the site color above the bar', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/dark/)
  // An empty Space is one compositor surface. Reading the top-level
  // window with an active native guest can lag the paused frame at 2×.
  await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  await expect(p.locator('.empty-page')).toBeVisible()
  await expect(p.locator('.theme-transition')).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  const bar = p.getByRole('dialog', { name: 'Command Bar' })
  const field = bar.locator('input')
  await p.mouse.move(973, 93)
  await field.fill('youtube')
  await expect(bar.locator('.site-hint')).toContainText('YouTube')
  const freeze = async (key: string) => {
    await p.locator('.command-position').evaluate((el, scoping) => {
      const observer = new MutationObserver(() => {
        if (!!el.querySelector('.scope') !== scoping) return
        observer.disconnect()
        for (const a of el.getAnimations({ subtree: true })) {
          a.pause()
          a.currentTime = 0
        }
      })
      observer.observe(el, { subtree: true, childList: true })
    }, key === 'Tab')
    await field.press(key)
  }
  await freeze('Tab')
  await expect(bar.locator('.scope')).toHaveText('YouTube')
  const sample = async (ms: number, capture = false) => {
    const reading = await p.locator('.command-position').evaluate((el, t) => {
      const anims = el.getAnimations({ subtree: true })
      for (const anim of anims) anim.currentTime = t
      const r = el.querySelector('.command')!.getBoundingClientRect()
      const haze = el.querySelector('.site-haze')
      return {
        width: r.width,
        x: r.x,
        opacity: haze ? getComputedStyle(haze).opacity : undefined,
        filter: haze ? getComputedStyle(haze).filter : undefined,
      }
    }, ms)
    if (capture) {
      await p.screenshot({
        path: info.outputPath('scope-' + ms + '.png'),
        animations: 'allow',
        scale: 'device',
      })
    }
    return reading
  }
  expect((await sample(0, true)).width).toBe(766)
  const halfway = await sample(50)
  expect(halfway.width).toBeCloseTo(763.05, 1)
  const dip = await sample(100)
  expect(dip.width).toBeCloseTo(756.93, 1)
  expect(dip.x + dip.width / 2).toBeCloseTo(512, 1)
  expect((await sample(150)).width).toBeCloseTo(halfway.width, 1)
  await sample(170, true)
  expect((await sample(200)).width).toBe(766)
  const outside = await sample(450, true)
  expect(Number(outside.opacity)).toBeCloseTo(0.46, 2)
  expect(outside.filter).toMatch(/^blur\(81\./)
  expect((await sample(1200, true)).opacity).toBe('0')

  // Measure the rendered tint while the splash is visible under the bar
  // and as it spreads into the area from 60 to 140 pt above the field.
  const [start, hold, peak, end] = await d.app.evaluate(
    ({ nativeImage }, files) =>
      files.map((file) => {
        const shot = nativeImage.createFromPath(file)
        const { width } = shot.getSize()
        const pixels = shot.toBitmap()
        const scale = width / 1024
        const value = (x: number, y: number, c: number) =>
          pixels[4 * (Math.floor(y * scale) * width + Math.floor(x * scale)) + c]
        let red = 0,
          count = 0
        for (let x = 420; x < 680; x += 5)
          for (let y = 11; y < 91; y++) {
            red += value(x, y, 2) - value(x, y, 1)
            count++
          }
        return { red: red / count, center: value(540, 184, 2) }
      }),
    [0, 170, 450, 1200].map((ms) => info.outputPath('scope-' + ms + '.png')),
  )
  for (const frame of [start, hold]) {
    expect(frame.center).toBeGreaterThan(39)
    expect(frame.center).toBeLessThan(57)
  }
  expect(peak.red - end.red).toBeGreaterThan(5)
  expect(peak.red - end.red).toBeLessThan(17)
  expect(peak.center).toBeLessThan(hold.center)
  expect(end.center).toBeLessThan(peak.center)
  await freeze('Backspace')
  await expect(bar.locator('.scope')).toHaveCount(0)
  await expect(field).toHaveValue('youtube')
  const back = await sample(100)
  expect(back.width).toBeCloseTo(dip.width, 1)
  expect(back.filter).toBeUndefined()
  expect((await sample(200)).width).toBe(766)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await field.press('Tab')
  await expect(bar.locator('.scope')).toHaveText('YouTube')
  expect(await bar.evaluate((el) => el.getAnimations().length)).toBe(0)
})
