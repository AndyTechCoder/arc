import { expect, test } from './browser'

test('the four offline lessons pause, resume from the same frame and offer replay', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.clock.install()
  await d.skip()
  const tour = p.locator('.arc-tour')
  const controls = tour.locator('.lesson-preview')
  const active = tour.locator('.lesson[aria-pressed=true]')
  const frame = () =>
    tour
      .locator('.lesson circle')
      .evaluate((e) => Number((e as SVGCircleElement).style.strokeDashoffset))
  await expect(active).toContainText('Pin tabs to save for later')
  await p.mouse.move(132, 500)
  await expect.poll(frame).toBeLessThan(0.99)
  await d.snap(info.outputPath('tour.png'))
  await expect(controls).toHaveAccessibleName(/^Pause/)
  await controls.click()
  await expect(controls).toHaveAccessibleName(/^Play/)
  const frozen = await frame()
  await p.clock.fastForward(12000)
  expect(await frame()).toBe(frozen)
  await controls.click()
  await expect.poll(frame).toBeLessThan(frozen)
  await p.clock.fastForward(8500)
  await expect(active).toContainText('Spaces for work and life')
  await expect.poll(frame).toBeLessThan(0.99)
  await p.clock.fastForward(8500)
  await expect(active).toContainText('Multitask with Split View')
  await expect.poll(frame).toBeLessThan(0.99)
  await p.mouse.move(122, 455)
  await p.clock.fastForward(3960)
  await d.snap(info.outputPath('tour-split.png'))
  await p.clock.fastForward(5000)
  await expect(active).toContainText('Open your first tab')
  await expect.poll(frame).toBeLessThan(0.99)
  await p.clock.fastForward(8500)
  await expect(controls).toHaveAccessibleName(/^Restart Playlist/)
  await controls.click()
  await expect(active).toContainText('Pin tabs to save for later')
  await expect(controls).toHaveAccessibleName(/^Pause/)
  await expect(p.locator('webview')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
  const popup = d.app.waitForEvent('window')
  await tour.getByRole('button', { name: 'Learn Essential Shortcuts' }).click()
  const guide = await popup
  await expect(guide.getByRole('heading', { name: 'Essential Keyboard Shortcuts' })).toBeVisible()
  await expect(guide.locator('dd')).toHaveCount(5)
  await expect(p.getByRole('dialog')).toHaveCount(0)
})

test('the tour honors reduced motion, preserves readable labels and fits the smallest sidebar layout', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.skip()
  const tour = p.locator('.arc-tour')
  const controls = tour.locator('.lesson-preview')
  await expect(controls).toHaveAccessibleName(/^Play/)
  await tour.getByRole('button', { name: 'Spaces for work and life' }).click()
  await p.keyboard.press('ArrowDown')
  await expect(controls).toHaveAccessibleName('Play — Multitask with Split View')
  await expect(tour.locator('.lesson[aria-pressed=true]')).toBeFocused()
  const handle = await d.app.browserWindow(p)
  for (const [w, h] of [
    [1280, 800],
    [952, 696],
    [682, 550],
    [590, 420],
  ]) {
    if (w > (await p.evaluate(() => screen.width))) continue
    await handle.evaluate((win, [w, h]) => win.setContentSize(w, h), [w, h])
    await expect.poll(() => p.evaluate(() => innerWidth)).toBe(w)
    await expect
      .poll(() =>
        tour.evaluate((el) => {
          const labels = [...el.querySelectorAll('.lesson,.lesson-copy,.lesson-copy>span')]
          return [el, ...labels].every((label) => label.scrollWidth <= label.clientWidth + 1)
        }),
      )
      .toBe(true)
    if (w >= 952)
      expect(await tour.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1)
    if (w === 1280 || w === 590) await d.snap(info.outputPath('tour-' + w + '.png'))
  }
  await handle.dispose()
  await controls.click()
  await expect(controls).toHaveAccessibleName(/^Pause/)
  await expect
    .poll(() =>
      tour
        .locator('.lesson circle')
        .evaluate((e) => Number((e as SVGCircleElement).style.strokeDashoffset)),
    )
    .toBeLessThan(0.99)
  await controls.click()
  await expect(controls).toHaveAccessibleName(/^Play/)
})

test('going to another tab suspends the lesson, and Learn Arc still opens the original guide', async ({
  desktop: d,
}) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.clock.install()
  await d.skip()
  const tour = p.locator('.arc-tour')
  const progress = () =>
    tour
      .locator('.lesson circle')
      .evaluate((e) => Number((e as SVGCircleElement).style.strokeDashoffset))
  await expect.poll(progress).toBeLessThan(0.95)
  await tour.locator('.lesson-preview').click()
  const frozen = await progress()
  await p.getByRole('button', { name: 'Arc Basics', exact: true }).click()
  await p.getByRole('button', { name: 'Learn Arc in Minutes', exact: true }).click()
  await expect(p.getByRole('heading', { name: 'Glad to see you here.' })).toBeVisible()
  await expect(tour).toBeHidden()
  await p.clock.fastForward(50000)
  await p.locator('.side-row').filter({ hasText: 'Getting Started' }).click()
  await expect.poll(progress).toBe(frozen)
  await expect(tour.locator('.lesson-preview')).toHaveAccessibleName(/^Play/)
  await tour.locator('.lesson-preview').click()
  await expect.poll(progress).toBeLessThan(frozen)
  await expect(tour.locator('.lesson[aria-pressed=true]')).toContainText('Pin tabs to save')
})
test('the narrow tutorial pane still exposes every lesson and its controls in a split', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.skip()
  await p.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  const handle = await d.app.browserWindow(p)
  await handle.evaluate((win) => win.setContentSize(590, 480))
  await handle.dispose()
  const tour = p.locator('.arc-tour')
  await expect.poll(() => tour.evaluate((e) => e.clientWidth)).toBeLessThan(220)
  const last = tour.getByRole('button', { name: 'Open your first tab', exact: true })
  await last.click()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect
    .poll(() =>
      tour.evaluate((el) =>
        [el, ...el.querySelectorAll('button,.lesson-copy,footer,h1')].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
    )
    .toBe(true)
  await d.snap(info.outputPath('tour-narrow-split.png'))
  const popup = d.app.waitForEvent('window')
  await tour.getByRole('button', { name: 'Learn Essential Shortcuts' }).click()
  const guide = await popup
  await expect(guide.getByRole('heading', { name: 'Essential Keyboard Shortcuts' })).toBeVisible()
  await expect(guide.locator('dd')).toHaveCount(5)
  await expect(p.getByRole('dialog')).toHaveCount(0)
})
