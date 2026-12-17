import { test, expect, type Desktop } from './browser'

async function lift(d: Desktop) {
  const p = d.page
  const row = p.locator('.side-row.current')
  const box = (await row.boundingBox())!
  await p.mouse.move(box.x + 63, box.y + 18)
  await p.mouse.down()
  await p.mouse.move(box.x + 77, box.y + 18)
  await expect(p.locator('.drag-preview')).toBeVisible()
  await expect(p.locator('.drag-close')).toBeVisible()
  await expect(row).toHaveClass(/drag-source/)
}

test('the edge slides to the next Space while a tab is held, then the page moves without a reload', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.keepMe='draft'")
  const p = d.page
  const data = await d.snapshot()
  const id = data.spaces[0].activeId!
  await lift(d)
  await p.mouse.move(226, 385, { steps: 6 })
  const work = p.getByLabel('Switch to Work')
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-preview')).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toContain(id)
  await d.snap(info.outputPath('drag-across-spaces.png'))
  const target = (await p.locator('.side-row.new-tab').boundingBox())!
  await p.mouse.move(target.x + 80, target.y + 16, { steps: 6 })
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(p.locator('.today .current')).toContainText('Hotel de Russie')
  const moved = await d.snapshot()
  expect(moved.spaces[0].today).not.toContain(id)
  expect(moved.spaces[1].activeId).toBe(id)
  expect(moved.spaces[1].today).toEqual([id])
  expect(await d.guest('window.keepMe')).toBe('draft')
  await lift(d)
  await p.mouse.move(2, 335, { steps: 7 })
  await expect(p.getByLabel('Switch to Personal')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].today).toEqual([id])
  expect(await d.guest('window.keepMe')).toBe('draft')
})

test('a short brush leaves no edge timer and holding on a pane targets the split instead', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await lift(d)
  await p.mouse.move(230, 390)
  await p.mouse.move(300, 389)
  await expect(p.locator('.split-preview')).toHaveClass(/horizontal/)
  await p.waitForTimeout(610)
  await expect(p.getByLabel('Switch to Personal')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-close')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
})
