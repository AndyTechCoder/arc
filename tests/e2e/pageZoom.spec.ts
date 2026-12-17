import { test, expect, mod, primary } from './browser'
import { applicationAction } from './nativeMenu'

test('a zoom change shows only the percentage at the page corner and a click dismisses it without resetting the page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const ratio = await d.guest<number>('devicePixelRatio')
  const p = d.page
  const note = p.locator('.toast')
  await d.guestKey('=', [primary])
  await expect(note).toHaveText('110%')
  await note.evaluate((el) => el.setAttribute('data-test-original', 'true'))
  await d.guestKey('=', [primary])
  await expect(note).toHaveText('125%')
  await expect(note).toHaveAttribute('data-test-original', 'true')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 1.25, 3)
  await d.snap(info.outputPath('page-zoom.png'))
  const bounds = (await note.boundingBox())!
  expect(bounds.height).toBe(42)
  expect(bounds.x + bounds.width).toBeCloseTo(1005, 0)
  expect(bounds.y).toBeCloseTo(58, 0)
  await note.click({ position: { x: 8, y: 14 } })
  await expect(note).toHaveCount(0)
  expect(await d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 1.25, 3)
  await d.guestKey('0', [primary])
  await expect(note).toHaveText('100%')
  await applicationAction(d, 'zoomOut')
  await expect(note).toHaveText('90%')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 0.9, 3)
  await applicationAction(d, 'resetZoom')
  await expect(note).toHaveText('100%')
  await expect(note).toHaveCount(0)
})

test('Little Arc uses the same steps and notification in its own content corner', async ({
  desktop: d,
}) => {
  await d.skip()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Alt+n')
  const p = (d.page = await wait)
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill(d.url)
  await p.keyboard.press('Enter')
  await d.ready('Hotel de Russie')
  const ratio = await d.guest<number>('devicePixelRatio')
  await d.guestKey('-', [primary])
  const note = p.locator('.toast')
  await expect(note).toHaveText('90%')
  await expect(note).toHaveCSS('right', '8px')
  await expect(note).toHaveCSS('top', '8px')
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(ratio * 0.9, 3)
  await note.click()
  await expect(note).toHaveCount(0)
})
