import { test, expect } from './browser'

test('the dock has continuous 34pt targets and themed tips with Profile and keycaps', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const work = p.getByRole('button', { name: 'Switch to Work', exact: true })
  const personal = p.getByRole('button', { name: 'Switch to Personal', exact: true })
  const library = p.getByRole('button', { name: 'Library', exact: true })
  const tip = p.getByRole('tooltip')
  expect(await personal.boundingBox()).toMatchObject({ width: 34, height: 32, x: 80, y: 599 })
  expect(await work.boundingBox()).toMatchObject({ width: 34, height: 32, x: 114, y: 599 })
  expect(await library.boundingBox()).toMatchObject({ width: 32, height: 32, x: 8, y: 599 })
  await personal.hover()
  await expect(tip).toHaveCount(0)
  await expect(tip).toContainText('PersonalDefault')
  await expect(tip.locator('kbd')).toHaveCount(2)
  await expect(tip.locator('kbd').last()).toHaveText('1')
  const personalBackground = await tip.evaluate((el) => getComputedStyle(el).backgroundColor)
  const rect = (await tip.boundingBox())!
  expect(rect.height).toBe(28)
  expect(rect.y).toBeCloseTo(567.25, 1)
  await d.snap(info.outputPath('dock-profile.png'))
  await work.hover()
  await expect(tip).toContainText('WorkDefault', { timeout: 450 })
  expect(await tip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(personalBackground)
  await expect(tip.locator('kbd').last()).toHaveText('2')
  await library.hover()
  await expect(tip).toContainText('View Library', { timeout: 450 })
  await expect(tip.locator('kbd')).toHaveCount(3)
  expect(await tip.boundingBox()).toMatchObject({ x: 43.5, y: 601, height: 28 })
  await d.snap(info.outputPath('library-icon.png'))
  await work.click()
  await expect(tip).toHaveCount(0)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await personal.hover()
  await expect(tip).toContainText('PersonalDefault')
  expect(await tip.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(personalBackground)
})

test('dragging a Space moves the gap, can cancel away from the dock, and persists without changing selection', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const names = async () => (await d.snapshot()).spaces.map((s) => s.name)
  const personal = p.getByLabel('Switch to Personal', { exact: true })
  const work = p.getByLabel('Switch to Work', { exact: true })
  await personal.hover()
  await p.mouse.down()
  await p.mouse.move(130, 527, { steps: 4 })
  await expect(p.locator('.floating-space')).toBeVisible()
  await p.mouse.up()
  await expect(p.locator('.floating-space')).toHaveCount(0)
  expect(await names()).toEqual(['Personal', 'Work'])
  await work.hover()
  await p.mouse.down()
  await p.mouse.move(97, 605, { steps: 5 })
  await expect(p.locator('.dragging-space .space-dot.lifted')).toHaveAttribute(
    'aria-label',
    'Switch to Work',
  )
  await d.snap(info.outputPath('space-drag.png'))
  await p.mouse.up()
  await expect.poll(names).toEqual(['Work', 'Personal'])
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await d.restart()
  expect(await names()).toEqual(['Work', 'Personal'])
  await d.page.getByLabel('Switch to Personal', { exact: true }).press('Shift+ArrowLeft')
  await expect.poll(names).toEqual(['Personal', 'Work'])
})

test('row and toolbar tips yield to the innermost control and dismiss on key or wheel', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.side-row.tab.current')
  await row.locator('.row-title').hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toHaveText('Getting Started')
  await row.locator('.row-close').hover()
  await expect(tip).toContainText('Close and Keep Pinned', { timeout: 450 })
  await expect(tip.locator('kbd').last()).toHaveText('W')
  await p.keyboard.press('Shift')
  await expect(tip).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  await p.getByLabel('Hide Sidebar', { exact: true }).hover()
  await expect(tip).toContainText('Hide Sidebar')
  await p.mouse.wheel(0, 10)
  await expect(tip).toHaveCount(0)
})

test('the creation menu opens at the dock, aligns all six rows and skips disabled items', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const create = p.getByLabel('Create', { exact: true })
  const menu = p.getByRole('menu', { name: 'Create' })
  await create.click()
  await expect(menu).toBeFocused()
  await expect(menu.getByRole('menuitem')).toHaveCount(6)
  await expect(menu.getByRole('menuitem', { name: 'New Boost' })).toBeDisabled()
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Tab')
  await d.snap(info.outputPath('creation-menu.png'))
  const rect = (await menu.boundingBox())!
  expect(rect).toMatchObject({ x: 6.5, y: 287, width: 210, height: 290 })
  expect(
    await menu.getByRole('menuitem').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect()
        return [r.y - node.parentElement!.getBoundingClientRect().y, r.height, r.width]
      }),
    ),
  ).toEqual([8, 48, 105, 145, 202, 242].map((y) => [y, 40, 194]))
  await p.keyboard.press('ArrowUp')
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Split')
  await p.keyboard.press('ArrowUp')
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Easel')
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await create.click()
  await expect(menu.getByRole('menuitem', { name: 'New Split' })).toBeDisabled()
  await p.keyboard.press('Enter')
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await create.click()
  await expect(menu.getByRole('menuitem', { name: 'New Boost' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: 'New Split' })).toBeEnabled()
  await p.keyboard.press('Home')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  await expect(p.getByLabel('Folder name')).toBeFocused()
})
