import { test, expect } from './browser'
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
