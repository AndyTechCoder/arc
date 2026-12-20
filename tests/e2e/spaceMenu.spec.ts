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

test('iconless Space names move only for a pin disclosure or picker, and one double-click folds once', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const heading = p.locator('.space-heading')
  const name = heading.locator('.space-name')
  const icon = heading.locator('.space-icon')
  const tabs = p.locator('.pinned .side-row')
  const empty = async () => {
    await pick(d, heading, ['Change Space Icon…'])
    await p.getByRole('button', { name: 'Remove Icon' }).click()
    await p.mouse.move(720, 400)
    await expect(heading).toHaveClass(/no-icon/)
  }
  const titleX = () =>
    name.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      return r.getBoundingClientRect().left
    })
  await empty()
  await expect.poll(titleX).toBe(16.5)
  await name.hover()
  await expect.poll(titleX).toBe(44.5)
  await name.dblclick()
  await expect(tabs).toHaveCount(1)
  await expect(heading.locator('input')).toHaveCount(0)
  await p.mouse.move(720, 400)
  await expect.poll(titleX).toBe(44.5)
  await name.click()
  await expect(tabs).toHaveCount(2)
  await pick(d, heading, ['Change Space Icon…'])
  await expect(icon.locator('.icon-slot')).toBeVisible()
  await expect.poll(titleX).toBe(44.5)
  await d.snap(info.outputPath('empty-icon.png'))
  await p.keyboard.press('Escape')
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await expect(name).toHaveText('Work')
  await empty()
  await name.hover()
  await expect.poll(titleX).toBe(16.5)
  await expect(heading).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(heading.locator('.collapse-space > svg')).toHaveCount(0)
  await expect(heading.locator('.space-edit')).toHaveCSS('width', '26px')
  await d.snap(info.outputPath('space-empty-header.png'))
  await name.click()
  const input = heading.getByRole('textbox')
  await expect(input).toBeFocused()
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0, 4,
  ])
  await input.fill('Research')
  await heading.getByRole('button', { name: 'Done' }).click()
  await expect(name).toHaveText('Research')
  await d.open()
  await d.ready('Hotel de Russie')
  const divider = p.locator('.rule i')
  const top = (await heading.boundingBox())!
  const first = (await divider.boundingBox())!.y
  expect(first - top.y).toBe(46.5)
  await p.keyboard.press(mod + '+d')
  await expect.poll(async () => (await tabs.first().boundingBox())?.y).toBe(top.y + 41)
  // Pinning the only Today tab hides the divider. Opening another
  // makes the one-row difference observable at the same scroll offset.
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect.poll(async () => (await divider.boundingBox())?.y).toBe(first + 41)
})

test('Library edits the Space name in place with a single click and marks the icon under the pointer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = p.locator('.manager-card').first()
  const icon = card.locator('.manager-emoji')
  await icon.hover()
  await expect(icon).toHaveAttribute('data-tip', 'Edit Space icon')
  expect(await icon.evaluate((el) => getComputedStyle(el, '::after').borderStyle)).toBe('dashed')
  await d.snap(info.outputPath('library-space-icon.png'))
  await card.locator('.manager-name').click()
  const name = card.getByRole('textbox', { name: 'Space name' })
  await expect(name).toBeFocused()
  await name.fill('Expeditions')
  await name.press('Enter')
  await expect(card.locator('.manager-name')).toHaveText('Expeditions')
  await card.locator('.manager-name').click()
  await name.fill('Trial')
  await name.press('Escape')
  await expect(card.locator('.manager-name')).toHaveText('Expeditions')
  await expect(p.locator('.library')).toBeVisible()
})
