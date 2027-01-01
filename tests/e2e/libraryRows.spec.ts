import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { test, expect } from './browser'

test('the Spaces library scrolls thousands of pinned, nested and Today entries without losing rows', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const space = data.spaces[1]
  const notes = newFolder('Letters')
  const oldest = newFolder('First edition')
  data.items[notes.id] = notes
  data.items[oldest.id] = oldest
  space.pinned.push(notes.id)
  notes.children.push(oldest.id)
  for (let i = 0; i < 2000; i++) {
    const tab = openTab(
      data,
      d.url + '?card=' + i,
      {
        spaceId: space.id,
        zone: i < 1200 ? 'pinned' : 'today',
        folderId: i < 800 ? oldest.id : i < 1000 ? notes.id : undefined,
      },
      'Entry ' + i,
      false,
    )
    tab.sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const stats = await p.evaluate(async () => {
    const now = performance.now()
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    void window.arc.request('command', { id: 'manageSpaces' })
    while (!document.querySelector('.manager-item') && performance.now() - now < 18000) await frame()
    const body = document.querySelectorAll<HTMLElement>('.manager-body')[1]
    const open = performance.now() - now
    const size = body.scrollHeight
    const positions = []
    for (const n of [0, 681, 807, 1005, 1250]) {
      const tick = performance.now()
      body.scrollTop = n * 41
      await frame()
      await frame()
      const box = body.getBoundingClientRect()
      const row = [...body.querySelectorAll('.manager-item')].find((item) => {
        const { top, bottom } = item.getBoundingClientRect()
        return top <= box.top + 18 && bottom > box.top + 18
      })
      positions.push([
        n,
        Math.round(performance.now() - tick),
        row?.textContent,
        row && Math.round(row.getBoundingClientRect().top - box.top),
      ])
    }
    body.scrollTop = body.scrollHeight
    await frame()
    await frame()
    return {
      open: Math.round(open),
      size,
      count: body.querySelectorAll('.manager-item').length,
      positions,
    }
  })
  console.log('Library row samples', JSON.stringify(stats))
  const card = p.locator('.manager-card').nth(1)
  await expect(card.locator('[data-entry="' + space.today.at(-1) + '"]')).toBeInViewport()
  expect(stats.count).toBeLessThan(128)
  // Measured with every row on the page. A folder and its first child
  // have no intervening gap. The divider adds 30pt between both lists.
  expect(stats.size).toBe(82092)
  expect(stats.positions.map((row) => row.slice(2))).toEqual([
    ['Letters', 0],
    ['Entry 679', -10],
    ['Entry 805', -10],
    ['Entry 1003', -10],
    ['Entry 1951', 15],
  ])
})

test('dropping between distant folder rows uses the complete sibling order', async ({ desktop: d }) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const [from, to] = data.spaces
  const origin = openTab(
    data,
    d.url + '?letter',
    { spaceId: from.id, zone: 'pinned' },
    'My letter',
    false,
  )
  const folder = newFolder('Letters')
  data.items[folder.id] = folder
  to.pinned.push(folder.id)
  for (let i = 0; i < 640; i++) {
    openTab(
      data,
      d.url + '?other=' + i,
      { spaceId: to.id, zone: 'pinned', folderId: folder.id },
      'Postcard ' + i,
      false,
    ).sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'manageSpaces' }))
  const card = p.locator('.manager-card').nth(1)
  const body = card.locator('.manager-body')
  const index = 437
  const destination = card.locator('[data-entry="' + folder.children[index] + '"]')
  await body.evaluate((el, row) => {
    el.scrollTop = (row - 3) * 41
  }, index)
  await expect(destination).toBeInViewport()
  const target = (await destination.boundingBox())!
  await p.locator('.manager-item[data-entry="' + origin.id + '"]').hover()
  await p.mouse.down()
  await p.mouse.move(target.x + 64, target.y - 2, { steps: 10 })
  await expect(destination).toHaveAttribute('data-drop', 'before')
  await p.mouse.up()
  const expected = folder.children.slice()
  expected.splice(index, 0, origin.id)
  await expect
    .poll(async () => {
      const item = (await d.snapshot()).items[folder.id]
      return item?.kind === 'folder' ? item.children : []
    })
    .toEqual(expected)
  await expect(card.locator('[data-entry="' + origin.id + '"]')).toBeInViewport()
})

test('keyboard focus and a dragged tab survive scrolling to the opposite end of a Space', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const space = data.spaces[1]
  for (let i = 0; i < 320; i++)
    openTab(
      data,
      d.url + '?later=' + i,
      { spaceId: space.id, zone: 'today' },
      'Later ' + i,
      false,
    ).sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'manageSpaces' }))
  const card = p.locator('.manager-card').nth(1)
  const item = (n: number) => card.locator('[data-entry="' + space.today.at(n) + '"]')
  const close = (n: number) => item(n).locator('+ .manager-close')
  const body = card.locator('.manager-body')
  await card.locator('.grip').focus()
  await p.keyboard.press('Shift+Tab')
  await expect(close(-1)).toBeFocused()
  await expect(close(-1)).toBeInViewport()
  await p.keyboard.press('Shift+Tab')
  await p.keyboard.press('Shift+Tab')
  await p.keyboard.press('Shift+Tab')
  await expect(item(-2)).toBeFocused()
  await body.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(item(3)).toBeInViewport()
  await expect(item(-2)).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(close(-3)).toBeFocused()
  await expect(close(-3)).toBeInViewport()

  await expect(item(-6)).toBeInViewport()
  const bottom = (await item(-6).boundingBox())!
  await item(-6).hover()
  await p.mouse.down()
  await p.mouse.move(bottom.x + 8, bottom.y + 8, { steps: 4 })
  await expect(item(-6)).toHaveAttribute('data-lifted', '')
  await body.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect(item(3)).toBeInViewport()
  await expect(item(-6)).toBeAttached()
  const target = (await item(3).boundingBox())!
  await p.mouse.move(target.x + 64, target.y + 4, { steps: 6 })
  await expect(item(3)).toHaveAttribute('data-drop', 'before')
  await p.mouse.up()
  await expect
    .poll(async () => (await d.snapshot()).spaces[1].today.slice(2, 5))
    .toEqual([space.today[2], space.today.at(-6), space.today[3]])
})
