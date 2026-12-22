import { test, expect, type Desktop } from './browser'
import { addStudioProfile } from './studio'

const family = process.platform === 'darwin' ? 'Georgia' : 'DejaVu Sans Mono'

// Use a fresh browsing context with no page styles. This checks Blink defaults,
// not a font injected into the top document or a simulated settings preview.
function sizes(d: Desktop) {
  return d.guest(`(() => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    const doc = frame.contentDocument
    const read = (tag, css) => {
      const probe = doc.body.appendChild(doc.createElement(tag))
      probe.textContent = 'Wellington 671 iii www'
      probe.style.cssText = 'display:inline-block;white-space:nowrap;'+css
      return [doc.defaultView.getComputedStyle(probe).fontSize,probe.getBoundingClientRect().width]
    }
    const [regular,width] = read('span','')
    const result = {
      regular, fixed:read('pre','')[0], tiny:read('span','font-size:4px')[0],
      matches:width===read('span','font-family:"${family}"')[1],
    }
    frame.remove()
    return result
  })()`)
}

test('font preferences apply to Blink and frames by Profile without disturbing a loaded page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const baseline = await sizes(d)
  expect(baseline).toMatchObject({ regular: '16px', fixed: '13px', tiny: '4px' })
  await d.guest('document.body.dataset.unsaved = "draft"')
  await d.open('arc://settings/appearance')
  const web = p.locator('.web-settings')
  const menu = web.getByRole('combobox', { name: 'Font size' })
  await expect(menu).toHaveValue('16')
  await menu.selectOption('20')
  await web.getByRole('button', { name: 'Customize fonts' }).click()
  await expect(web).toHaveAttribute('data-route', 'fonts')
  const fixed = web.locator('.ws-font').filter({ hasText: 'Fixed-width font' })
  await expect(fixed.locator('.ws-font-sample')).toContainText('17:')
  const standard = web.getByRole('combobox', { name: 'Standard font' })
  await expect(standard.locator('option').filter({ hasText: family }).first()).toBeAttached()
  await standard.selectOption(family)
  const min = web.getByRole('slider', { name: 'Minimum font size' })
  await min.press('End')
  // 24, 22, 20, 18, 17, 16.
  for (let i = 0; i < 5; i++) await min.press('ArrowLeft')
  await expect(min).toHaveAttribute('aria-valuetext', '16 px')
  const size = web.getByRole('slider', { name: 'Font size', exact: true })
  await size.press('ArrowRight')
  await expect(size).toHaveAttribute('aria-valuetext', '22 px')
  expect(await web.locator('.ws-font-sample math').evaluate((node) => node.namespaceURI)).toContain(
    'MathML',
  )
  await d.snap(info.outputPath('fonts.png'))
  await web.getByRole('button', { name: 'Back to Appearance' }).click()
  await expect(menu.locator('option:checked')).toHaveText('Custom (22)')
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.body.dataset.unsaved')).toBe('draft')
  expect(await sizes(d)).toEqual(baseline)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const changed = { regular: '22px', fixed: '19px', tiny: '16px', matches: true }
  expect(await sizes(d)).toEqual(changed)
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await sizes(d)).toEqual(baseline)
  expect((await d.snapshot()).profiles[1].pageFonts).toBeUndefined()
  await d.restart()
  expect((await d.snapshot()).profiles[0].pageFonts).toEqual({
    size: 22,
    fixed: 19,
    minimum: 16,
    families: { standard: family },
  })
})

test('the font slider previews while dragging and saves once on release even in narrow Settings', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open('chrome://settings/fonts')
  const web = d.page.locator('.web-settings')
  await expect(web).toHaveAttribute('data-route', 'fonts')
  const w = await d.app.browserWindow(d.page)
  await w.evaluate((win) => win.setContentSize(728, 690))
  await w.dispose()
  await expect.poll(() => web.evaluate((el) => el.clientWidth)).toBeLessThan(560)
  const range = web.getByRole('slider', { name: 'Font size', exact: true })
  const box = (await range.boundingBox())!
  const y = box.y + box.height / 2
  await d.page.mouse.move(box.x + box.width * 0.3, y)
  await d.page.mouse.down()
  await d.page.mouse.move(box.x + box.width + 6, y, { steps: 10 })
  await expect(range).toHaveAttribute('aria-valuetext', '72 px')
  await expect(web.locator('.ws-font-sample').first()).toContainText('72:')
  expect((await d.snapshot()).profiles[0].pageFonts).toBeUndefined()
  await d.page.mouse.up()
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].pageFonts)
    .toEqual({ size: 72, fixed: 69 })
  await d.snap(info.outputPath('fonts-large.png'))
  const card = web.locator('.ws-subpage')
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await range.press('Home')
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].pageFonts)
    .toEqual({ size: 9, fixed: 6 })
})
