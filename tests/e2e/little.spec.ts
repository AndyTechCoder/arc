import { test, expect, primary, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

async function launch(d: Desktop) {
  await d.skip()
  const main = d.page
  const opened = d.app.waitForEvent('window')
  await main.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'little', url }),
    d.url + 'next?item=one',
  )
  d.page = await opened
  await d.ready('A postcard from Rome')
  return main
}

test('Little Arc strip, host, address selection, shortcuts and searchable Space picker', async ({
  desktop: d,
}, info) => {
  const main = await launch(d)
  const p = d.page
  await applicationAction(d, 'light')
  await expect(p.locator('.app')).not.toHaveClass(/dark/)
  const width = await p.evaluate(() => innerWidth)
  const height = await p.evaluate(() => innerHeight)
  expect(await p.locator('.little-toolbar').boundingBox()).toEqual({ x: 0, y: 0, width, height: 46 })
  const pill = p.locator('.little-address')
  await expect(pill).toHaveText('127.0.0.1')
  expect(await pill.boundingBox()).toMatchObject({ x: 83, y: 8, height: 30 })
  expect(await p.locator('.little-insecure').boundingBox()).toMatchObject({
    x: 87,
    y: 12,
    width: 22,
    height: 22,
  })
  const open = await p.locator('.open-in').boundingBox()
  expect(open).toMatchObject({ height: 30, y: 8 })
  expect(open!.x + open!.width).toBeCloseTo(width - 7, 1)
  expect(await p.locator('.page-frame.active').boundingBox()).toMatchObject({
    y: 46,
    x: 0,
    width,
    height: height - 46,
  })
  await p.mouse.move(4, 90)
  await d.snap(info.outputPath('little-light.png'))
  await p.getByLabel('Edit URL').click()
  const field = p.locator('.command input')
  await expect(field).toHaveValue(d.url + 'next?item=one')
  expect(
    await field.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!)),
  ).toBe(d.url + 'next?item=one')
  const pos = await p.locator('.command-position').boundingBox()
  expect(pos!.width).toBe(500)
  expect(pos!.y).toBeCloseTo(height / 3, 1)
  await p.keyboard.press('Escape')
  await d.guestKey('T', [primary])
  await expect(field).toHaveValue(d.url + 'next?item=one')
  await p.keyboard.press('Escape')
  await applicationAction(d, 'dark')
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await d.snap(info.outputPath('little-dark.png'))
  await p.getByLabel('Choose Space').click()
  const menu = p.locator('.open-in-menu')
  const search = menu.getByLabel('Search Spaces')
  await expect(search).toBeFocused()
  expect(await menu.boundingBox()).toEqual({ x: width - 248, y: 4, width: 244, height: 138 })
  const first = menu.locator('.little-space-tile').first()
  expect(await first.boundingBox()).toEqual({ x: width - 238, y: 60, width: 26, height: 26 })
  await d.snap(info.outputPath('little-spaces-dark.png'))
  await search.fill('absent')
  await expect(menu.getByRole('status')).toHaveText('No results')
  expect((await menu.boundingBox())?.height).toBe(110)
  await search.fill('OR')
  await expect(menu.locator('.highlight')).toContainText('Work')
  expect((await menu.boundingBox())?.height).toBe(92)
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await applicationAction(d, 'light')
  await d.guestKey('O', [primary, 'shift'])
  await expect(search).toBeFocused()
  await expect(menu.locator('.highlight')).toContainText('Personal')
  await search.press('ArrowDown')
  await expect(menu.locator('.highlight')).toContainText('Work')
  await d.snap(info.outputPath('little-spaces-light.png'))
  const closed = p.waitForEvent('close')
  await search.press('Enter').catch((error) => {
    if (!p.isClosed()) throw error
  })
  await closed
  d.page = main
  await d.ready('A postcard from Rome')
  await expect(main.locator('.space-name')).toHaveText('Work')
})

test('a long Space list scrolls in place, one Space needs no picker, and hover shows the shortcut', async ({
  desktop: d,
}) => {
  const main = await launch(d)
  const p = d.page
  const expander = p.getByLabel('Choose Space')
  await p.getByLabel('Copy URL').hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toContainText('Copy URL')
  const rect = (await tip.boundingBox())!
  expect(rect).toMatchObject({ y: 46, height: 28 })
  const copy = (await p.getByLabel('Copy URL').boundingBox())!
  expect(Math.abs(rect.x + rect.width / 2 - copy.x - copy.width / 2)).toBeLessThan(1)
  await expect(tip.locator('kbd')).toHaveCount(3)
  await p.mouse.move(6, 90)
  await expect(tip).toHaveCount(0)
  const spaces = (count: number) =>
    main.evaluate(async (count) => {
      const { revision, data } = await window.arc.request('bootstrap', undefined)
      const list = [data.spaces[0]]
      for (let i = 1; i < count; i++) {
        list.push({ ...data.spaces[1], id: crypto.randomUUID(), name: 'Studio ' + i })
      }
      return window.arc.commit(revision, [{ op: 'replace', path: ['spaces'], value: list }])
    }, count)
  expect(await spaces(10)).toBeNull()
  await expander.click()
  const matches = p.locator('.space-matches')
  expect((await matches.boundingBox())!.height).toBe(350)
  const field = p.getByLabel('Search Spaces')
  for (let i = 0; i < 9; i++) await field.press('ArrowDown')
  await expect(matches.locator('.highlight')).toContainText('Studio 9')
  await expect(matches.locator('.highlight')).toBeInViewport({ ratio: 0.95 })
  await p.keyboard.press('Escape')
  expect(await spaces(1)).toBeNull()
  await expect(expander).toHaveCount(0)
  await d.guestKey('O', [primary, 'shift'])
  await expect(p.locator('.open-in-menu,.command')).toHaveCount(0)
  await expect(p.locator('.open-in')).toHaveText('Open in Personal')
})
