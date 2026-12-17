import type { Locator } from 'playwright'
import { test, expect, primary } from './browser'

async function frame(button: Locator, ms: number) {
  const glyph = button.locator('.copy-feedback')
  await expect.poll(() => glyph.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(2)
  return glyph.evaluate((el, time) => {
    for (const animation of el.getAnimations({ subtree: true })) {
      animation.pause()
      animation.currentTime = time
    }
    const tick = getComputedStyle(el.querySelector('.check-stroke')!)
    const link = getComputedStyle(el.querySelector('svg')!)
    return {
      mark: Number(tick.opacity),
      path: parseFloat(tick.strokeDashoffset),
      link: Number(link.opacity),
      size: new DOMMatrix(link.transform).a,
    }
  }, ms)
}
test('copy feedback follows the clicked glyph while the shortcut and developer controls show the toast alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const note = p.locator('.toast')
  const side = p.getByRole('button', { name: 'Copy URL', exact: true })
  await d.guestKey('C', [primary, 'shift'])
  await expect(note).toHaveText('Copied Current URL')
  const motions = () =>
    p
      .locator('.copy-feedback')
      .evaluateAll((nodes) => nodes.flatMap((n) => n.getAnimations({ subtree: true })).length)
  expect(await motions()).toBe(0)
  const developer = p.getByRole('button', { name: 'Copy Link', exact: true })
  await developer.click()
  expect(await motions()).toBe(0)
  await p.locator('.address').hover()
  await side.click()
  expect(await side.boundingBox()).toMatchObject({ width: 30, height: 30 })
  expect(await frame(side, 130)).toMatchObject({ mark: 0, path: 1, link: 0 })
  const starting = await frame(side, 225)
  expect(starting.path).toBeGreaterThan(0)
  expect(starting.path).toBeLessThan(1)
  expect(await frame(side, 385)).toMatchObject({ mark: 1, path: 0, link: 0 })
  expect((await frame(side, 1210)).path).toBeGreaterThan(0)
  expect((await frame(side, 1390)).size).toBeCloseTo(1.14, 2)
  await side.click()
  expect(await frame(side, 580)).toMatchObject({ mark: 1, link: 0 })
  await p.evaluate(() => window.arc.request('command', { id: 'devMode' }))
  await expect(p.locator('.dev-toolbar')).toHaveCount(0)
  await p.evaluate(() => window.arc.request('command', { id: 'toolbar' }))
  const top = p.getByRole('button', { name: 'Copy Current URL', exact: true })
  await top.click()
  expect(await top.boundingBox()).toMatchObject({ width: 24, height: 24 })
  expect((await frame(top, 1390)).size).toBeCloseTo(1.17, 2)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await top.click()
  expect(await frame(top, 20)).toMatchObject({ size: 1, mark: 1, link: 0 })
  expect(await p.evaluate(() => window.arc.request('clipboard', {}))).toBe(d.url)
})
