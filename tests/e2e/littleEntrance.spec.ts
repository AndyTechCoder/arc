import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, type Desktop } from './browser'
import { buildFixture } from './macFixture'

test.skip(process.platform !== 'darwin', 'Core Animation on the Little Arc panel')

async function observeEntrance(d: Desktop) {
  const b = buildFixture(d)
  const observation = await d.app.evaluateHandle(({ BaseWindow }, path) => {
    const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
    const show = BaseWindow.prototype.show
    let record: string | null = null
    BaseWindow.prototype.show = function () {
      record ??= fixture.littleMotion(this.getNativeWindowHandle())
      return show.call(this)
    }
    return () => {
      BaseWindow.prototype.show = show
      return record as string | null
    }
  }, b)
  return async () => {
    // React can autofocus the search field in a hidden renderer. The
    // native show waits for two paint frames. Reading the trace sooner
    // would remove the observer before AppKit receives the animation.
    const panel = await d.app.browserWindow(d.page)
    try {
      await expect.poll(() => panel.evaluate((win) => win.isVisible())).toBe(true)
      const observed = await observation.evaluate((read) => read())
      expect(observed).toBeTruthy()
      return JSON.parse(observed!)
    } finally {
      await observation.dispose()
      await panel.dispose()
    }
  }
}

test('the shortcut card settles near its full size without changing opacity', async ({ desktop: d }) => {
  await d.skip()
  await d.app.evaluate(({ systemPreferences }) => {
    const settings = systemPreferences.getAnimationSettings()
    systemPreferences.getAnimationSettings = () => ({ ...settings, prefersReducedMotion: false })
  })
  const readEntrance = await observeEntrance(d)
  const opened = d.app.waitForEvent('window')
  await d.page.keyboard.press('Meta+Alt+n')
  d.page = await opened
  await expect(d.page.getByRole('combobox')).toBeFocused()
  const frame = await readEntrance()
  expect(frame).toMatchObject({ width: 490, height: 329, alpha: 1, opacity: 1 })
  expect(frame.duration).toBeCloseTo(0.1, 4)
  const widths: number[] = frame.scales
  expect(widths[0]).toBeCloseTo(0.98, 4)
  expect(widths.at(-1)).toBeCloseTo(1, 5)
  expect(widths).toEqual([...widths].sort((a, b) => a - b))

  // Probe the native window itself. Fading the DOM alone leaves a
  // rectangular title bar and shadow in front of the previous app.
  const panel = await d.app.browserWindow(d.page)
  const opacity = await panel.evaluateHandle((win) => {
    const set = win.setOpacity.bind(win)
    const trace: number[] = []
    let start = 0
    let elapsed = 0
    win.setOpacity = (alpha: number) => {
      if (!start) start = performance.now()
      set(alpha)
      trace.push(win.getOpacity())
    }
    win.once('close', () => {
      elapsed = performance.now() - start
    })
    return () => ({ trace, elapsed })
  })
  await d.page.keyboard.press('Meta+w').catch((error) => {
    if (!d.page.isClosed()) throw error
  })
  await expect.poll(() => d.page.isClosed()).toBe(true)
  const { trace, elapsed } = await opacity.evaluate((read) => read())
  await opacity.dispose()
  await panel.dispose()
  expect(elapsed).toBeGreaterThanOrEqual(185)
  expect(trace[0]).toBeGreaterThan(0.9)
  expect(trace.at(-1)).toBeLessThan(0.45)
  expect(trace).toEqual([...trace].sort((a, b) => b - a))
})

for (const [mode, animated, reduced] of [
  ['during the native spring', true, false],
  ['with app animation disabled', false, false],
  ['with Reduce Motion', true, true],
] as const) {
  test('Little Arc opens with the page at its final size ' + mode, async ({ desktop: d }) => {
    if (animated) await d.skip()
    else {
      await d.shutdown()
      const data = createWorkspace()
      data.onboarded = true
      data.settings.animations = false
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
    }
    // Hosted Macs often have Reduce Motion enabled. Model both choices
    // in this disposable process without changing the user’s preferences.
    await d.app.evaluate(({ systemPreferences }, reduced) => {
      const settings = systemPreferences.getAnimationSettings()
      systemPreferences.getAnimationSettings = () => ({ ...settings, prefersReducedMotion: reduced })
    }, reduced)
    const readEntrance = await observeEntrance(d)
    const opened = d.app.waitForEvent('window')
    await d.page.evaluate(
      (url) => window.arc.request('openWindow', { mode: 'little', url }),
      d.url + 'next',
    )
    d.page = await opened
    await d.ready('Italian Gardens')
    const frame = await readEntrance()
    const size = await d.page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(frame).toMatchObject({ ...size, alpha: 1, opacity: 1 })
    if (reduced || !animated) {
      expect(frame.scales).toEqual([])
      return
    }
    expect(frame).toMatchObject({ shadow: false, opaque: false })
    expect(frame.duration).toBeCloseTo(17 / 120, 4)
    // Fit the measured widths allowing a 1/120 s offset to the first
    // visible frame and the missing frame between 65% and 89%.
    const widths: number[] = frame.scales
    expect(widths[0]).toBeCloseTo(0.2, 4)
    expect(widths.at(-1)).toBeCloseTo(1, 5)
    const times = [1, 3, 5, 9, 11, 13, 15, 17]
    for (const [i, target] of [0.24, 0.46, 0.65, 0.89, 0.94, 0.98, 0.99, 1].entries())
      expect(Math.abs(widths[times[i]] - target)).toBeLessThan(0.011)
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    expect(await d.guest('innerWidth')).toBe(size.width)
  })
}
