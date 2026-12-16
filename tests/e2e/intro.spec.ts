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
