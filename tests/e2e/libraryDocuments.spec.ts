import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'

test('a large collection of Notes and Easels paints nearby boards, scrolls and searches the full text', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const profileId = data.spaces[0].profileId
  const count = 480
  const now = Date.now() - 1_000_000
  for (let i = 0; i < count; i++) {
    const id = randomUUID()
    const note = randomUUID()
    data.docs[id] = {
      type: 'easel',
      title: 'Board ' + i,
      id,
      profileId,
      updated: now - 2 * i,
      objects: [
        {
          kind: 'rectangle',
          id: randomUUID(),
          x: 10,
          y: 15,
          width: 175,
          height: 82,
          color: i % 2 ? '#2688ff' : '#83d775',
        },
      ],
    }
    data.docs[note] = {
      type: 'note',
      title: 'Review ' + i,
      id: note,
      profileId,
      updated: now - 2 * i - 1,
      body: 'Water and sky. '.repeat(60) + (i === count - 1 ? 'Málaga pier' : 'Blue sea'),
    }
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const start = await p.evaluate(async () => {
    const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    const begin = performance.now()
    void window.arc.request('command', { id: 'documents' })
    while (!document.querySelector('.document-tile img') && performance.now() - begin < 18000)
      await tick()
    const first = performance.now() - begin
    await tick()
    await tick()
    const scroll = document.querySelector('.library-scroll')!
    const item = document.querySelector('.document-tile')!
    const note = document.querySelector('.document-tile:nth-child(2)')!
    return {
      first: Math.round(first),
      images: document.querySelectorAll('.document-tile img').length,
      count: document.querySelectorAll('.document-tile').length,
      row: item.getBoundingClientRect().height,
      note: note.getBoundingClientRect().height,
      total: scroll.scrollHeight,
    }
  })
  console.log('Library documents', JSON.stringify(start))
  expect(start.count).toBe(2 * count)
  expect(start.row).toBe(start.note)
  expect(start.images).toBeLessThan(32)
  await expect(p.getByRole('button', { name: 'Export All Easels' })).toBeEnabled()
  const body = p.locator('.library-scroll')
  const tiles = body.locator('.document-tile')
  await expect(tiles.first().locator('img')).toBeInViewport()
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const end = body.locator('[title="Board 479"]')
  await expect(end.locator('img')).toBeInViewport()
  await expect(tiles.first().locator('img')).toHaveCount(0)
  await tiles.first().focus()
  await expect(tiles.first().locator('img')).toBeInViewport()
  await tiles.last().focus()
  await p.keyboard.press('Shift+Tab')
  await expect(end).toBeFocused()
  await expect(end.locator('img')).toBeInViewport()
  await expect(body.locator('[title="Review 479"]')).toBeInViewport()
  expect(await body.evaluate((el) => el.scrollHeight)).toBe(start.total)
  const search = p.locator('.library-collection input')
  await search.fill('Board')
  await expect(tiles).toHaveCount(count)
  await expect(tiles.first().locator('img')).toBeInViewport()
  await search.fill('MÁLAGA PIER')
  await expect(tiles).toHaveCount(1)
  await expect(tiles).toHaveAttribute('title', 'Review 479')
  await expect(tiles).toBeInViewport()
  await search.fill('board 479')
  await expect(tiles.locator('img')).toBeInViewport()
  await search.fill('')
  await expect(tiles.first()).toHaveAttribute('title', 'Board 0')
  await expect(tiles.first().locator('img')).toBeInViewport()
})
