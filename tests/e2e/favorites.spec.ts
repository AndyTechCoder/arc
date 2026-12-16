import { test, expect, type Desktop } from './browser'
import type { Locator } from 'playwright'

async function drag(d: Desktop, from: Locator, x: number, y: number) {
  const p = d.page
  const frame = (await from.boundingBox())!
  await p.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
  await p.mouse.down()
  await p.mouse.move(x, y, { steps: 12 })
  await expect(p.locator('.drag-preview')).toHaveCount(1)
}
async function command(d: Desktop, id: string) {
  await d.page.evaluate((id) => window.arc.request('command', { id }), id)
}

test('the empty Favorites card dismisses per Profile and returns as a drop target for split tabs', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const card = p.locator('.empty-favorites')
  expect(await card.boundingBox()).toMatchObject({ x: 8, y: 90, width: 212, height: 93.5 })
  await card.getByRole('button', { name: 'Dismiss Favorites' }).click()
  await expect(card).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].dismissedFavorites).toBe(true)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await drag(d, p.locator('.side-row.split-tab'), 100, 105)
  await expect(p.locator('.empty-favorites.receiving')).toBeVisible()
  await p.mouse.up()
  const tiles = p.locator('.favorite.split')
  await expect(tiles).toHaveCount(1)
  await expect(tiles).toHaveClass(/current/)
  const halves = tiles.locator('.favorite-panes button')
  await expect(halves).toHaveCount(2)
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  const left = (await halves.first().boundingBox())!
  const right = (await halves.last().boundingBox())!
  expect(right.x - left.x - left.width).toBe(2)
  await d.snap(info.outputPath('split-favorite.png'))
  await halves.first().click()
  await d.ready('Hotel de Russie')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await halves.last().click()
  await d.ready('Italian Gardens')
  await command(d, 'flip')
  await expect(tiles.locator('.favorite-panes')).toHaveClass(/vertical/)
  const top = (await halves.first().boundingBox())!
  const bottom = (await halves.last().boundingBox())!
  expect(bottom.y - top.y - top.height).toBe(2)
  await d.snap(info.outputPath('vertical-favorite.png'))
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.favorite-panes.vertical button')).toHaveCount(2)
})
test('dragging a Favorite opens its intended slot and a fifth tile wraps to three plus two', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  for (const [index, url] of ['', 'next', 'elsewhere', 'postcard'].entries()) {
    await d.open(d.url + url)
    await d.ready(['Hotel de Russie', 'Italian Gardens', 'Around Rome', 'A postcard from Rome'][index])
    await command(d, 'favorite')
    await expect(p.locator('.favorite')).toHaveCount(index + 1)
  }
  const tiles = p.locator('.favorite')
  const positions = () => tiles.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))
  expect(await tiles.nth(1).boundingBox()).toMatchObject({ x: 63, y: 90, width: 47, height: 47 })
  await drag(d, tiles.nth(1), 193, 106)
  await expect.poll(() => tiles.nth(2).boundingBox()).toMatchObject({ x: 63 })
  await d.snap(info.outputPath('reorder-favorites.png'))
  await p.mouse.up()
  await expect
    .poll(positions)
    .toEqual(['Hotel de Russie', 'Around Rome', 'A postcard from Rome', 'Italian Gardens'])
  await d.open(d.url + 'next#second')
  await d.ready('Italian Gardens')
  await drag(d, p.locator('.side-row.current'), 110, 105)
  await expect.poll(() => p.locator('.favorites').boundingBox()).toMatchObject({ height: 102 })
  await expect.poll(() => p.locator('.favorite-drag').boundingBox()).toMatchObject({ height: 47 })
  await d.snap(info.outputPath('add-favorite.png'))
  await p.mouse.up()
  await expect(tiles).toHaveCount(5)
  await expect
    .poll(positions)
    .toEqual([
      'Hotel de Russie',
      'Italian Gardens',
      'Around Rome',
      'A postcard from Rome',
      'Italian Gardens',
    ])
  const first = (await tiles.first().boundingBox())!
  const last = (await tiles.last().boundingBox())!
  expect(last.width).toBeCloseTo(first.width, 1)
  expect(last.x).toBe(81.5)
  expect(last.y).toBe(145)
})
