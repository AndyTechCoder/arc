import { test, expect } from './browser'
import { pick } from './nativeMenu'
test('the pad centers its controls, commits on dismissal and opens empty after removing the final swatch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  async function show() {
    await p.locator('.space-heading').hover()
    await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
    await expect(p.locator('.theme-editor')).toBeVisible()
  }
  await show()
  await p.getByLabel('Previous colors').click()
  await p.getByLabel('Preset 7').click()
  await expect(p.getByLabel('Add color')).toBeDisabled()
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  await d.snap(info.outputPath('theme-dark.png'))
  const pad = (await p.locator('.pad').boundingBox())!
  const light = (await p.getByRole('button', { name: 'Light', exact: true }).boundingBox())!
  const plus = (await p.getByLabel('Add color').boundingBox())!
  expect([pad.width, pad.height]).toEqual([340, 340])
  expect([light.x - pad.x + 16, light.y - pad.y + 16]).toEqual([170, 40])
  expect([plus.x - pad.x + 16, plus.y - pad.y + 16]).toEqual([190, 308])
  await expect(p.locator('.grain-dial i')).toHaveCount(20)
  await p.getByLabel('Remove color').click()
  await expect(p.locator('.dot-sheet')).toContainText('Tap to pick a color for this space')
  expect((await d.snapshot()).spaces[0].theme.colors).toHaveLength(3)
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme.colors).toEqual([])
  await d.restart()
  await d.page.locator('.space-heading').hover()
  await pick(d, d.page.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await expect(d.page.locator('.dot-sheet')).toContainText('Tap to pick a color for this space')
  await d.page.getByLabel('Next colors').click()
  await d.page.getByLabel('Preset 8').click()
  await expect(d.page.locator('.pad-knob')).toHaveCount(3)
  await d.snap(info.outputPath('theme-gradient.png'))
  await d.page.getByLabel('Remove color').click()
  await d.page.getByLabel('Add color').click()
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject({
    colors: ['#6cbad9', '#7f7edc', '#5cd8b8'],
    wheel: 'analogous',
  })
})
