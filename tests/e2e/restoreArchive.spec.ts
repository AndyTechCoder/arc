import { test, expect, primary } from './browser'
import { pick } from './nativeMenu'

test('Library restores twice in place and the latest confirmation can open its Space', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const personal = (await d.snapshot()).spaces[0].activeId!
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.space-sliding')).toHaveCount(0)
  for (const [path, title] of [
    ['next', 'Italian Gardens'],
    ['filters', 'Filter test'],
  ]) {
    await d.open(d.url + path)
    await d.ready(title)
    await d.guestKey('W', [primary])
    await expect(p.locator('.empty-page')).toBeVisible()
  }
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Hotel de Russie')
  await p.getByLabel('Library', { exact: true }).click()
  const rows = p.locator('.library-row')
  await expect(rows).toHaveCount(2)
  const notice = p.getByRole('button', { name: 'Tab restored to Work. Click to view.' })
  await rows.first().hover()
  await rows.first().getByRole('button', { name: 'Restore Tab' }).click()
  await expect(notice).toBeVisible()
  await expect(rows).toHaveCount(1)
  await expect(p.locator('.library')).toHaveCount(1)
  await d.snap(info.outputPath('archive-restored.png'))
  const toast = p.locator('.toast')
  expect(await toast.boundingBox()).toMatchObject({ height: 42, y: 58 })
  await pick(d, rows.first(), ['Restore'])
  await expect(rows).toHaveCount(0)
  await expect(notice).toBeVisible()
  await expect(p.locator('.library')).toHaveCount(1)
  const { spaces, items, lastSpaceId } = await d.snapshot()
  expect(lastSpaceId).toBe(spaces[0].id)
  expect(spaces[0].activeId).toBe(personal)
  expect(spaces[1].activeId).toBeNull()
  expect(
    spaces[1].today.map((id) => items[id]).map((item) => item.kind === 'tab' && item.pages[0].url),
  ).toEqual([d.url + 'next', d.url + 'filters'])
  await expect(p.locator('webview')).toHaveCount(1)
  await expect.poll(async () => Math.round((await toast.boundingBox())!.height)).toBe(42)
  const bounds = (await toast.boundingBox())!
  // Hold inside the padding to check the pressed state, not just hover.
  await p.mouse.move(bounds.x + 5, bounds.y + bounds.height / 2)
  await p.mouse.down()
  await expect(notice).toHaveCSS('transform', 'none')
  await p.mouse.up()
  await expect(p.locator('.library')).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await d.ready('Italian Gardens')
  await expect(p.locator('.space-name')).toHaveText('Work')
})
