import { test, expect } from './browser'
import { pick } from './nativeMenu'

test('the folder picker has three fixed rows and the selected emblem folds with the folder', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const folder = p.locator('.side-row.folder')
  await pick(d, folder, ['Change Icon…'])
  const card = p.getByRole('dialog', { name: 'Change Icon' })
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('folder-icons.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 272, height: 144 })
  const grid = card.locator('.symbol-grid button')
  await expect(grid).toHaveCount(24)
  await expect(card.locator('input')).toHaveCount(0)
  const coords = await grid.evaluateAll((nodes) =>
    nodes.map((el) => el.getBoundingClientRect().toJSON()),
  )
  expect(coords[7].x - coords[0].x).toBe(217)
  expect(coords[23].y - coords[7].y).toBe(62)
  await expect(grid.nth(0)).toHaveAttribute('aria-label', 'Star')
  await expect(grid.nth(23)).toHaveAttribute('aria-label', 'Skull')
  await card.getByRole('button', { name: 'Heart', exact: true }).click()
  await expect(card).toHaveCount(0)
  await expect(folder.locator('.folder-glyph .folder-symbol')).toBeVisible()
  await folder.click()
  await expect(folder.locator('.folder-glyph')).toHaveClass(/expanded/)
  await pick(d, folder, ['Change Icon…'])
  await expect(card.getByRole('button', { name: 'Heart', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.snap(info.outputPath('folder-symbol.png'))
  await card.getByRole('button', { name: 'Remove Icon' }).click()
  await expect(folder.locator('.folder-symbol')).toHaveCount(0)
})

test('tab and Space pickers preserve a symbol across restart, scroll to selected emoji and clear search before Escape closes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.side-row.tab.current')
  const picker = p.getByRole('dialog', { name: 'Change Icon' })
  await pick(d, row, ['Change Icon…'])
  await expect(picker.getByLabel('Search emoji')).toBeFocused()
  const field = picker.getByLabel('Search emoji')
  await field.fill('cactus')
  await field.press('Escape')
  await expect(field).toHaveValue('')
  await d.snap(info.outputPath('emoji-picker.png'))
  expect(await picker.boundingBox()).toMatchObject({ width: 272, height: 272 })
  expect(await picker.locator('[role=tablist]').boundingBox()).toMatchObject({ width: 105, height: 23 })
  expect(await picker.locator('.symbol-search').boundingBox()).toMatchObject({ width: 254, height: 27 })
  await expect(picker.locator('.emoji-categories button')).toHaveCount(8)
  await field.press('Escape')
  await expect(picker).toHaveCount(0)
  await pick(d, row, ['Change Icon…'])
  await field.fill('cactus')
  await field.press('Enter')
  await expect(row.locator('.item-emoji')).toHaveText('🌵')
  await pick(d, row, ['Change Icon…'])
  const current = picker.getByRole('button', { name: 'cactus', exact: true })
  await expect(current).toHaveAttribute('aria-pressed', 'true')
  await expect(current).toBeInViewport()
  await picker.getByRole('tab', { name: 'Icon', exact: true }).click()
  await expect(picker.locator('.symbol-grid button')).toHaveCount(56)
  await expect(field).toHaveCount(0)
  await d.snap(info.outputPath('tab-icons.png'))
  await picker.getByRole('button', { name: 'Planet', exact: true }).click()
  await expect(row.locator('[data-symbol=planet]')).toHaveCount(1)
  await p.locator('.space-heading').hover()
  await p.getByLabel('Edit Space', { exact: true }).click()
  await p.getByRole('button', { name: 'Change Icon…', exact: true }).click()
  await picker.getByRole('tab', { name: 'Icon', exact: true }).click()
  await picker.getByRole('button', { name: 'Airplane', exact: true }).click()
  await expect(p.locator('.space-icon [data-symbol=airplane]')).toBeVisible()
  await d.restart()
  await expect(d.page.locator('.space-icon [data-symbol=airplane]')).toBeVisible()
  await expect(d.page.locator('.side-row.current [data-symbol=planet]')).toBeVisible()
})
