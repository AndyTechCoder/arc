import type { Locator, Page } from 'playwright'
import { test, expect, mod, type Desktop } from './browser'
import { tabById } from '../../src/shared/workspace'

async function pointOn(d: Desktop, target: Page, row: Locator, fraction = 0.5) {
  await expect(row).toBeVisible()
  const box = (await row.boundingBox())!
  const window = await d.app.browserWindow(target)
  const { x, y } = await window.evaluate((w) => w.getContentBounds())
  await window.dispose()
  return { x: Math.round(x + box.x + box.width * 0.4), y: Math.round(y + box.y + box.height * fraction) }
}

async function newPeer(d: Desktop) {
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+n')
  const target = await wait
  await expect(target.locator('.command')).toBeVisible()
  await target.keyboard.press('Escape')
  return target
}

test('a Blank Window tab lands on the exact closed folder, with its running document and history', async ({
  desktop: d,
}) => {
  await d.skip()
  const target = d.page
  const folder = target.getByRole('button', { name: 'Arc Basics' })
  const folderId = (await folder.getAttribute('data-item'))!
  const wait = d.app.waitForEvent('window')
  await target.evaluate(() => window.arc.request('command', { id: 'blank' }))
  const source = (d.page = await wait)
  await expect(source.locator('.blank-header')).toBeVisible()
  await source.locator('.command input').fill(d.url)
  await source.keyboard.press('Enter')
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('#link').click()")
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='Pending draft'")
  const id = (await d.snapshot()).spaces[0].activeId!
  const point = await pointOn(d, target, folder)
  await source.evaluate(
    ({ point, id }) => window.arc.request('tabDrag', { point, single: id, count: 1 }),
    { point, id },
  )
  await expect(folder).toHaveClass(/drop-into/)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  const closed = source.waitForEvent('close')
  await source
    .evaluate(({ point, id }) => window.arc.request('transferTabs', { point, ids: [id] }), { point, id })
    .catch((error) => {
      if (!source.isClosed()) throw error
    })
  await closed
  d.page = target
  await d.ready('Italian Gardens')
  const data = await d.snapshot()
  const parent = data.items[folderId]
  if (parent.kind !== 'folder') throw Error('Missing folder')
  expect(parent.children[0]).toBe(id)
  expect(tabById(data, id)?.pages[0].home?.url).toBe(d.url + 'next')
  expect(data.spaces[0].today).not.toContain(id)
  await expect(folder).not.toHaveClass(/drop-into/)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest("document.querySelector('input').value")).toBe('Pending draft')
  await d.guest('history.back()')
  await d.ready('Hotel de Russie')
  expect(data.archive).toHaveLength(0)
})

test('cross-window hover, cancellation and landing use the other window’s actual Today gap', async ({
  desktop: d,
}) => {
  await d.skip()
  const source = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const id = (await d.snapshot()).spaces[0].activeId!
  const target = (d.page = await newPeer(d))
  await target.getByLabel('Switch to Work').click()
  await expect(target.locator('.space-name').first()).toHaveText('Work')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const row = target.locator('.today .current')
  const before = await d.snapshot()
  const work = before.spaces[1]
  const point = await pointOn(d, target, row, 0.88)
  await source.evaluate(
    ({ point, id }) => window.arc.request('tabDrag', { point, single: id, count: 1 }),
    { point, id },
  )
  await expect(row).toHaveClass(/drop-after/)
  await source.evaluate(() => window.arc.request('tabDrag', null))
  await expect(row).not.toHaveClass(/drop-after/)
  expect((await d.snapshot()).spaces[1].today).toEqual(work.today)
  expect(
    await source.evaluate(({ point, id }) => window.arc.request('transferTabs', { point, ids: [id] }), {
      point,
      id,
    }),
  ).toBe(true)
  await d.ready('Hotel de Russie')
  const data = await d.snapshot()
  expect(data.spaces[1].today).toEqual([work.activeId, id])
  expect(data.spaces[0].today).not.toContain(id)
  await expect(source.locator('.today .side-row.tab')).toHaveCount(0)
})

test('Favorites belong to the receiving Profile and the same row can be reordered without duplication', async ({
  desktop: d,
}) => {
  await d.skip()
  const source = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const first = (await d.snapshot()).spaces[0].activeId!
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const second = (await d.snapshot()).spaces[0].activeId!
  const target = (d.page = await newPeer(d))
  const favorites = target.locator('.favorites')
  async function send(id: string, at: Locator) {
    const point = await pointOn(d, target, at)
    expect(
      await source.evaluate(
        ({ point, id }) => window.arc.request('transferTabs', { point, ids: [id] }),
        { point, id },
      ),
    ).toBe(true)
  }
  await send(first, favorites)
  await expect(target.locator('.favorite')).toHaveCount(1)
  await send(second, favorites)
  await expect(target.locator('.favorite')).toHaveCount(2)
  expect((await d.snapshot()).profiles[0].favorites).toEqual([second, first])
  await send(first, target.locator('.favorite[data-item="' + second + '"]'))
  const after = await d.snapshot()
  expect(after.profiles[0].favorites).toEqual([first, second])
  expect(tabById(after, first)?.pages[0].home?.url).toBe(d.url)
  expect(after.spaces[0].today).toHaveLength(0)
})
