import { test, expect } from './browser'

test('a folder moves the following row 41 pt per entry with different opening and closing curves', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const content = p.locator('.folder-contents')
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  const position = async () =>
    (await p.getByRole('button', { name: 'New Tab', exact: true }).boundingBox())!.y
  const top = await position()
  const sample = async () =>
    folder.evaluate(async (f) => {
      const box = f.nextElementSibling!
      ;(f as HTMLElement).click()
      await new Promise(requestAnimationFrame)
      const animation = box.getAnimations()[0]
      animation.pause()
      const { duration, easing } = animation.effect!.getTiming()
      animation.currentTime = Number(duration) / 2
      return { duration, easing, height: box.getBoundingClientRect().height }
    })
  const open = await sample()
  expect(open).toMatchObject({ duration: 200, easing: 'ease-out' })
  expect(open.height).toBeCloseTo(56.14, 0)
  await expect(content.locator('.side-row')).toHaveCount(2)
  await content.evaluate((el) => el.getAnimations()[0].finish())
  await expect.poll(position).toBe(top + 82)
  await d.snap(info.outputPath('folder-expanded.png'))
  const closed = await sample()
  expect(closed).toMatchObject({ duration: 250, easing: 'ease' })
  expect(closed.height).toBeCloseTo(16.2, 0)
  await expect(content.locator('.side-row')).toHaveCount(0)
  await content.evaluate((el) => el.getAnimations()[0].finish())
  await expect.poll(position).toBe(top)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await folder.click()
  expect(await content.evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(await position()).toBe(top + 82)
})

test('empty sidebar search shortens the 13 pt label at narrow widths while the Command Bar keeps its prompt', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const address = p.locator('.sidebar .address.empty')
  await expect(address).toHaveText('Search or Enter URL...')
  await d.snap(info.outputPath('search-wide.png'))
  const divider = p.getByRole('separator', { name: 'Resize Sidebar' })
  const grip = (await divider.boundingBox())!
  const width = Number(await divider.getAttribute('aria-valuenow'))
  const x = grip.x + grip.width / 2
  await p.mouse.move(x, 185)
  await p.mouse.down()
  await p.mouse.move(x + 164 - width, 185, { steps: 5 })
  await p.mouse.up()
  await p.mouse.move(560, 190)
  await expect(address).toHaveText('Search...')
  const text = address.locator('.address-body span')
  const svg = address.locator('svg')
  await expect(text).toHaveCSS('font-size', '13px')
  await d.snap(info.outputPath('search-empty.png'))
  const b = (await address.boundingBox())!
  const icon = (await svg.boundingBox())!
  expect(icon.x + icon.width / 2 - b.x).toBe(17.5)
  expect(icon.y + icon.height / 2 - b.y).toBe(18)
  expect((await text.boundingBox())!.x - b.x).toBe(34)
  await address.click()
  await expect(p.getByRole('combobox', { name: /Search or Enter URL/ })).toBeFocused()
})
