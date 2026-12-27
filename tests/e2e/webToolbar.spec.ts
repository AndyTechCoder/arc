import { test, expect, mod } from './browser'
import { applicationAction } from './nativeMenu'

test('the built-in pages share a monochrome toolbar mark with a stable title in both appearances', async ({
  desktop: d,
}, info) => {
  await d.skip()
  for (const title of ['Settings', 'History', 'Bookmarks', 'Extensions']) {
    await d.open('arc://' + title.toLowerCase())
    const web = d.page.locator('.page-frame.visible .web-settings')
    await expect(web).toBeVisible()
    // The runner's available screen may be narrower than the breakpoint.
    await web.evaluate((el) => {
      el.style.width = '1140px'
      el.style.flexShrink = '0'
    })
    await expect(web).toHaveAttribute('data-compact', 'false')
    const brand = web.locator('.ws-header .ws-brand')
    const label = brand.getByRole('heading', { name: title, exact: true })
    const mark = brand.locator('svg')
    const box = (await web.boundingBox())!
    for (const appearance of ['light', 'dark']) {
      await applicationAction(d, appearance)
      await expect(web).toHaveAttribute('data-dark', String(appearance === 'dark'))
      await expect(mark).toHaveCSS(
        'stroke',
        appearance === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
      )
      await expect(mark).toHaveCSS('fill', 'none')
      expect(await mark.boundingBox()).toMatchObject({
        x: box.x + 21,
        y: box.y + 16,
        width: 24,
        height: 24,
      })
      expect((await label.boundingBox())?.x).toBe(box.x + 67)
      if (process.env.ARC_DETAIL_SAMPLES)
        await d.page.screenshot({
          path: info.outputPath(title.toLowerCase() + '-' + appearance + '-brand.png'),
          clip: { x: box.x, y: box.y, width: 210, height: 56 },
        })
    }
  }
})

test('the compact Settings drawer owns keyboard focus, slides both ways and yields to Find', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.open('arc://settings/security')
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-compact', 'true')
  const menu = web.getByRole('button', { name: 'Main menu' })
  const panel = web.locator('.ws-drawer')
  const heading = panel.getByRole('heading', { name: 'Settings' })
  const box = (await web.boundingBox())!
  expect(await menu.boundingBox()).toMatchObject({ width: 32, height: 32, x: box.x + 18, y: box.y + 12 })
  expect((await web.locator('.ws-header h1').boundingBox())?.x).toBe(box.x + 56)
  await web.evaluate((root) => {
    const events: string[] = []
    root.addEventListener('transitionrun', (event) => {
      const target = event.target as HTMLElement
      if (!target.classList.contains('ws-drawer') && !target.classList.contains('ws-backdrop')) return
      const style = getComputedStyle(target)
      events.push(
        [
          target.className,
          target.inert ? 'close' : 'open',
          style.transitionProperty,
          style.transitionDuration,
          style.transitionTimingFunction,
        ].join(' '),
      )
      root.dataset.animations = JSON.stringify(events)
    })
  })
  await menu.click()
  await expect(heading).toBeFocused()
  await expect
    .poll(() => panel.boundingBox())
    .toMatchObject({ x: box.x, y: box.y, width: 256, height: box.height })
  expect(await panel.locator('.ws-mark').boundingBox()).toMatchObject({
    x: box.x + 24,
    y: box.y + 16,
    width: 24,
    height: 24,
  })
  await expect(heading).toHaveCSS('font-size', '16px')
  expect((await heading.boundingBox())?.x).toBe(box.x + 64)
  await expect(web.locator('.ws-backdrop')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.5)')
  await expect(web.locator('.ws-body')).toHaveAttribute('inert', '')
  await expect(web.locator('.ws-header')).toHaveAttribute('inert', '')
  const buttons = panel.getByRole('button')
  await p.keyboard.press('Tab')
  await expect(buttons.first()).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(buttons.last()).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(buttons.first()).toBeFocused()
  await d.snap(info.outputPath('settings-drawer.png'))
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(web.locator('.ws-body')).toBeFocused()
  await expect(web).toHaveAttribute('data-route', 'security')
  expect(JSON.parse((await web.getAttribute('data-animations'))!).sort()).toEqual([
    'ws-backdrop close opacity 0.2s ease',
    'ws-backdrop open opacity 0.2s ease',
    'ws-drawer close transform 0.2s ease',
    'ws-drawer open transform 0.2s ease',
  ])
  await menu.click()
  await expect(heading).toBeFocused()
  await p.keyboard.press(mod + '+f')
  await expect(web.getByRole('textbox', { name: 'Search settings' })).toBeFocused()
  await expect(panel).toHaveCount(0)
  await expect(web.getByRole('textbox', { name: 'Search settings' })).toBeFocused()
  await p.keyboard.press('Escape')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await menu.click()
  await expect(heading).toBeFocused()
  await expect(panel).toHaveCSS('transition-duration', '0s')
  await p.mouse.click(box.x + 310, box.y + 259)
  await expect(panel).toHaveCount(0)
  await expect(web.locator('.ws-body')).toBeFocused()
})

test('History, Bookmarks and Extensions restore the compact menu button on cancellation', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  for (const title of ['History', 'Bookmarks', 'Extensions']) {
    await d.open('arc://' + title.toLowerCase())
    const web = p.locator('.page-frame.visible .web-settings')
    await web.evaluate((el) => {
      el.style.width = '560px'
    })
    await expect(web).toHaveAttribute('data-compact', 'true')
    const menu = web.getByRole('button', { name: 'Main menu' })
    const panel = web.getByRole('dialog', { name: title + ' menu' })
    await menu.click()
    await expect(panel.getByRole('heading', { name: title })).toBeFocused()
    await expect(panel).toHaveCSS('width', '256px')
    await expect(panel.getByRole('heading', { name: title })).toHaveCSS('font-size', '16px')
    expect((await panel.locator('.ws-drawer-title').boundingBox())?.height).toBe(57)
    await p.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(menu).toBeFocused()
  }
})
