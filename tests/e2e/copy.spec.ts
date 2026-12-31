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

test('Copy URL and Site Control Center press a 28 pt wash without changing their hit regions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const field = p.locator('.sidebar .address')
  await field.hover()
  for (const target of ['.confirm-url', '.site-trigger']) {
    const item = field.locator(target)
    await item.hover()
    const resting = (await item.boundingBox())!
    expect(resting).toMatchObject({ width: 30, height: 30 })
    // The address and both highlights ease out together. The slower
    // start of the Back and Reload buttons doesn't apply to this row.
    const transition = () =>
      item.evaluate((el) => {
        const css = getComputedStyle(el, '::before')
        return [css.transitionProperty, css.transitionDuration, css.transitionTimingFunction].map(
          (list) => list.split(',')[0],
        )
      })
    expect(await transition()).toEqual(['background-color', '0.15s', 'ease-out'])
    const sample = () =>
      item.evaluate((el) => {
        const wash = getComputedStyle(el, '::before')
        const glyph = getComputedStyle(el.firstElementChild!)
        return [
          parseFloat(wash.width),
          parseFloat(wash.height),
          parseFloat(wash.scale) || 1,
          parseFloat(glyph.scale) || 1,
        ]
      })
    expect(await sample()).toEqual([28, 28, 1, 1])
    await p.mouse.down()
    await expect.poll(async () => Math.round(28 * (await sample())[2])).toBe(26)
    await d.snap(info.outputPath(target.slice(1) + '-pressed.png'))
    expect((await sample())[3]).toBeCloseTo(13 / 14, 4)
    expect(await item.boundingBox()).toEqual(resting)
    await p.mouse.move(20, 38)
    await p.mouse.up()
    await expect.poll(async () => (await sample())[2]).toBe(1)
    expect(await transition()).toEqual(['background-color', '0.15s', 'ease-out'])
  }
})

test('a right or upward swipe dismisses a notice without activating Share or passing scroll to the page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const note = p.locator('.toast')
  const copy = async () => {
    await d.guestKey('C', [primary, 'shift'])
    await expect(note).toHaveText('Copied Current URL')
    await expect(note).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
    await note.hover()
  }
  await d.guest("document.body.style.height='300vh';scrollTo(0,200);true")
  await copy()
  await note.evaluate((el) => el.dispatchEvent(new WheelEvent('wheel', { deltaX: -250, bubbles: true })))
  await p.mouse.wheel(115, 0)
  await p.mouse.wheel(0, -95)
  await p.waitForTimeout(205)
  await expect(note).toBeVisible()
  await p.mouse.wheel(-6, 0)
  await expect(note).not.toContainClass('swiped')
  await p.mouse.wheel(-13, 0)
  await expect(note).toHaveCount(0)
  await copy()
  await p.mouse.wheel(0, 70)
  await expect(note).toHaveCount(0)
  expect(await d.guest('scrollY')).toBe(200)
  await copy()
  const share = note.getByLabel('Share')
  await share.hover()
  await share.evaluate((button) =>
    button.addEventListener(
      'click',
      (e) => {
        e.preventDefault()
        e.stopPropagation()
        document.body.dataset.activatedShare = 'yes'
      },
      true,
    ),
  )
  const box = (await share.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2, box.y - 18, { steps: 4 })
  await p.mouse.up()
  await expect(note).toHaveCount(0)
  expect(await p.locator('body').getAttribute('data-activated-share')).toBeNull()
  await d.ready('Hotel de Russie')
})

test('a new copy notification survives the previous dismissal and inertial scrolling', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const note = p.locator('.toast')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // Give the first outgoing frame a late start, as on a busy compositor.
  // The notice must still reach its swipe before the old timer can hide it.
  const slowStart = await p.addStyleTag({
    content: '.toast.leaving.swiped { animation-delay: 235ms !important; }',
  })
  await d.guestKey('C', [primary, 'shift'])
  await expect(note).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await note.hover()
  await note.evaluate((el) => {
    // Another animation (including the incoming notification or one
    // of its children) can start before the outgoing swipe.
    function recopy(event: Event) {
      if (event.target !== el || (event as AnimationEvent).animationName !== 'toast-swipe') return
      el.removeEventListener('animationstart', recopy)
      document.body.dataset.recopied = 'yes'
      void window.arc.request('command', { id: 'copy' })
    }
    el.addEventListener('animationstart', recopy)
  })
  await p.mouse.wheel(-72, 0)
  await expect(p.locator('body')).toHaveAttribute('data-recopied', 'yes')
  await expect(note).not.toContainClass('leaving')
  await slowStart.evaluate((el) => (el as HTMLStyleElement).remove())
  await d.scrollPhase('momentum')
  await note.hover()
  await p.mouse.wheel(-70, 0)
  await p.waitForTimeout(210)
  await expect(note).toBeVisible()
  await d.scrollPhase('stop')
  await d.scrollPhase('begin')
  await p.mouse.wheel(-70, 0)
  await expect(note).toHaveCount(0)
  await d.scrollPhase('end')
})

test('a repeated copy pulses on the current spring without jumping to full size', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.guestKey('C', [primary, 'shift'])
  const note = p.locator('.toast.copied')
  await expect(note).toBeVisible()
  const samples = await note.evaluate((el) => {
    const entrance = el
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'toast-in')!
    entrance.pause()
    const sample = (ms: number) => {
      entrance.currentTime = ms
      return new DOMMatrix(getComputedStyle(el).transform).a
    }
    // Hold the pulse at its first frame, even on a busy compositor.
    const animate = el.animate
    el.animate = function (keyframes, options) {
      const a = animate.call(this, keyframes, options)
      a.pause()
      a.currentTime = 0
      return a
    }
    const sizes = [0, 50, 60, 70, 120, 200, 400].map(sample)
    sample(60)
    return sizes
  })
  const [start, before, rising, after, approach, peak, rest] = samples
  expect(start).toBeCloseTo(0.41, 2)
  expect(rising).toBeCloseTo(0.72, 1)
  expect(approach).toBeCloseTo(0.965, 1)
  expect(peak).toBeCloseTo(1.04, 2)
  expect(rest).toBe(1)
  expect(rising - before).toBeGreaterThan(0.04)
  expect(after - rising).toBeGreaterThan(0.04)
  await p.evaluate(() => window.arc.request('command', { id: 'copy' }))
  await expect
    .poll(() => note.evaluate((el) => el.getAnimations().some((a) => !(a instanceof CSSAnimation))))
    .toBe(true)
  const [first, crest, settle] = await note.evaluate((el) => {
    const animations = el.getAnimations()
    const pulse = animations.find((a) => !(a instanceof CSSAnimation))!
    const scale = () => new DOMMatrix(getComputedStyle(el).transform).a
    const first = scale()
    for (const animation of animations) if (animation instanceof CSSAnimation) animation.finish()
    pulse.currentTime = 40
    const crest = scale()
    pulse.finish()
    return [first, crest, scale()]
  })
  expect(first).toBeCloseTo(rising, 3)
  expect(crest).toBeCloseTo(1.044, 3)
  expect(settle).toBe(1)
})
