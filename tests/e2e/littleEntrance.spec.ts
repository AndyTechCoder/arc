import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'
import { buildFixture } from './macFixture'

test.skip(process.platform !== 'darwin', 'Core Animation on the Little Arc panel')
for (const animated of [true, false]) {
  test(
    'Little Arc opens with the page at its final size ' +
      (animated ? 'during the native spring' : 'without motion'),
    async ({ desktop: d }) => {
      if (animated) await d.skip()
      else {
        await d.shutdown()
        const data = createWorkspace()
        data.onboarded = true
        data.settings.animations = false
        await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
        await d.launch()
      }
      const motion = await d.app.evaluate(
        ({ systemPreferences }) => !systemPreferences.getAnimationSettings().prefersReducedMotion,
      )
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
      const opened = d.app.waitForEvent('window')
      await d.page.evaluate(
        (url) => window.arc.request('openWindow', { mode: 'little', url }),
        d.url + 'next',
      )
      d.page = await opened
      await d.ready('Italian Gardens')
      const observed = await observation.evaluate((read) => read())
      await observation.dispose()
      expect(observed).toBeTruthy()
      const frame = JSON.parse(observed!)
      const size = await d.page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      expect(frame).toMatchObject({ ...size, alpha: 1, opacity: 1 })
      if (!motion || !animated) {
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
    },
  )
}
