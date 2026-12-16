import { test, expect, mod } from './browser'
import { pick } from './nativeMenu'

test('the Space header changes symbols without shifting rows and renames in place', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const heading = p.locator('.space-heading')
  const name = heading.locator('.space-name')
  const more = heading.locator('.space-edit')
  const icon = heading.locator('.space-icon')
  const pins = p.locator('.pinned .side-row')
  await expect(pins).toHaveCount(2)
  await p.mouse.move(705, 430)
  await expect(heading).toHaveCSS('height', '36px')
  await expect(heading).toHaveCSS('width', '212px')
  await expect(more).toHaveCSS('width', '2px')
  await expect(icon).toHaveCSS('opacity', '1')
  await name.hover()
  await expect(more).toHaveCSS('width', '26px')
  await expect(icon).toHaveCSS('opacity', '0')
  await name.click()
  await p.mouse.move(705, 430)
  await expect(icon).toHaveCSS('opacity', '0')
  await expect(pins).toHaveCount(1)
  await name.click()
  await expect(pins).toHaveCount(2)
  await d.snap(info.outputPath('space-heading.png'))
  await pick(d, more, ['Rename Space…'], false, 'left')
  const input = p.getByLabel('Space name', { exact: true })
  await expect(input).toBeFocused()
  await input.fill('Holidays')
  await p.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(name).toHaveText('Holidays')
  await pick(d, heading, ['Rename Space…'])
  await input.fill('Discard me')
  await input.press('Escape')
  await expect(name).toHaveText('Holidays')
  await d.restart()
  await expect(d.page.locator('.space-name')).toHaveText('Holidays')
})

test('the dock renames the correct inactive Space and its destructive sheet can cancel', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const work = p.getByLabel('Switch to Work', { exact: true })
  await pick(d, work, ['Rename Space…'])
  const sheet = p.getByRole('dialog', { name: 'Rename “Work”' })
  await expect(sheet).toBeVisible()
  const field = sheet.locator('input')
  await expect(field).toBeFocused()
  expect(await field.evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([
    0, 4,
  ])
  await d.snap(info.outputPath('rename-space.png'))
  expect(await sheet.boundingBox()).toMatchObject({ width: 450, height: 221 })
  expect(await field.boundingBox()).toMatchObject({ width: 375, height: 36.5 })
  await field.fill('Studio')
  await field.press('Enter')
  await expect(sheet).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const updated = p.getByLabel('Switch to Studio', { exact: true })
  await pick(d, updated, ['Delete Space'])
  const del = p.getByRole('dialog', { name: 'Delete your “Studio” Space?' })
  await expect(del).toBeVisible()
  await d.snap(info.outputPath('delete-space.png'))
  await del.getByText('Cancel').click()
  await expect(updated).toHaveCount(1)
  await pick(d, updated, ['Delete Space'])
  await del.getByRole('button', { name: /Delete/ }).click()
  await expect(updated).toHaveCount(0)
  expect((await d.snapshot()).spaces.map((s) => s.name)).toEqual(['Personal'])
})

test('Space export preserves live fields, moves nested items and can be undone', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="Keep me"')
  const [current, dest] = (await d.snapshot()).spaces
  await pick(d, p.locator('.space-heading'), ['Export “Personal” into Folder', 'Work'])
  const exportDialog = p.getByRole('dialog', { name: 'Turn “Personal” into a Folder?' })
  await exportDialog.getByRole('button', { name: /Export/ }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect(p.locator('.side-row.folder').filter({ hasText: 'Personal' })).toHaveCount(1)
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.id)).toEqual([dest.id])
  expect(data.archive).toHaveLength(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep me')
  await p.locator('.space-heading').hover()
  await p.keyboard.press(mod + '+z')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const restored = await d.snapshot()
  expect(restored.spaces[0].today).toEqual(current.today)
  expect(restored.spaces[0].pinned).toEqual(current.pinned)
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep me')
})
