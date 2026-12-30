import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, MAX_ARCHIVE, pageFor, tabFor } from '../../src/shared/workspace'
import { expect, test, primary } from './browser'

test('search, scroll and keyboard focus span the full archive across windows', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  const now = new Date()
  now.setHours(12, 0, 0, 0)
  data.archive = Array.from({ length: MAX_ARCHIVE }, (_, i) => {
    const date = new Date(now)
    date.setDate(date.getDate() - Math.floor(i / 25))
    return {
      id: 'archived-' + i,
      when: date.getTime() - i,
      profileId: space.profileId,
      from: { spaceId: space.id, zone: 'today' },
      reason: i % 2 ? 'closed' : 'auto',
      tab: tabFor(pageFor(d.url + '?entry=' + i, 'Travel journal ' + i)),
    }
  })
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  // The entries are at local noon. Read them four hours later so a
  // daylight saving change or a morning run cannot shift a week boundary.
  const afternoon = new Date(now)
  afternoon.setHours(16)
  await p.clock.setFixedTime(afternoon)
  const scroll = p.locator('.library-scroll')
  const rows = p.locator('.library-row')
  const opened = await p.evaluate(async () => {
    const t = performance.now()
    document.querySelector<HTMLButtonElement>('[aria-label="Library"]')!.click()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return {
      paint: Math.round(performance.now() - t),
      mounted: document.querySelectorAll('.library-row').length,
    }
  })
  console.log('Archive opening', opened)
  await expect(rows.first()).toBeVisible()
  expect(await rows.count()).toBeLessThan(50)
  await d.snap(info.outputPath('large-archive.png'))
  expect(await rows.first().boundingBox()).toMatchObject({ x: 120, y: 83, width: 288, height: 56 })
  // Today through day six, four weeks (the last covers days 28 and
  // 29 only), then one heading per absolute date from day 30 onward.
  const headingCount = (days: number) => 7 + 4 + (days - 30)
  expect(await scroll.evaluate((el) => el.scrollHeight)).toBe(
    MAX_ARCHIVE * 56 + headingCount(Math.ceil(MAX_ARCHIVE / 25)) * 27 + 10,
  )
  const at = (i: number) => p.locator(`.archive-rows [aria-posinset="${i + 1}"]`)
  for (const [day, earlier, heading] of [
    [7, 7, '1 week ago'],
    [8, 8, ''],
    [28, 10, '4 weeks ago'],
    [29, 11, ''],
    [30, 11, 'date'],
  ] as const) {
    await scroll.evaluate(
      (el, y) => {
        el.scrollTop = y
      },
      day * 25 * 56 + earlier * 27,
    )
    const row = at(day * 25)
    await expect(row).toBeInViewport()
    const label = row.locator('h4')
    if (!heading) await expect(label).toHaveCount(0)
    else if (heading === 'date') {
      const expected = await p.evaluate(
        (when) => {
          const date = new Date(when)
          return date.toLocaleDateString(undefined, {
            month: 'long',
            day: 'numeric',
            year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
          })
        },
        data.archive[day * 25].when,
      )
      await expect(label).toHaveText(expected)
    } else await expect(label).toHaveText(heading)
  }
  await scroll.evaluate((el) => {
    el.scrollTop = 0
  })
  const first = at(0).locator('.row-info')
  await first.focus()
  const target = MAX_ARCHIVE - 25
  const y = target * 56 + 27 * headingCount(target / 25)
  await scroll.evaluate((el, y) => {
    el.scrollTop = y
  }, y)
  await expect(at(target)).toBeInViewport()
  await expect(first).toBeFocused()
  await expect(first).not.toBeInViewport()
  await p.keyboard.press('Tab')
  await expect(at(0).getByRole('button', { name: 'Delete from Archive' })).toBeFocused()
  await expect(first).toBeInViewport()

  const search = p.getByLabel('Search Archive')
  await search.focus()
  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(at(MAX_ARCHIVE - 1)).toBeInViewport()
  await expect(at(0)).toHaveCount(0)
  await search.fill('Travel journal ' + (MAX_ARCHIVE - 4))
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('entry=' + (MAX_ARCHIVE - 4))
  await search.clear()
  await expect(at(0)).toBeInViewport()
  await scroll.evaluate((el, y) => {
    el.scrollTop = y
  }, y)
  const reading = p.locator('.library-row').filter({ hasText: 'Travel journal ' + (target + 6) })
  await expect(reading).toBeInViewport()
  const top = (await reading.boundingBox())!.y

  const upcoming = d.app.waitForEvent('window')
  await p.evaluate(() => window.arc.request('openWindow', { mode: 'browser', command: 'newTab' }))
  const second = await upcoming
  d.page = second
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await d.guestKey('W', [primary])
  await expect(second.locator('.empty-page')).toBeVisible()
  await expect(at(target + 7)).toContainText('Travel journal ' + (target + 6))
  expect((await reading.boundingBox())!.y).toBe(top)
  await second.getByLabel('Library', { exact: true }).click()
  const newest = second.locator('.library-row').first()
  await expect(newest).toContainText('Hotel de Russie')
  await newest.hover()
  await newest.getByRole('button', { name: 'Delete from Archive' }).click()
  await expect(at(target + 6)).toContainText('Travel journal ' + (target + 6))
  expect((await reading.boundingBox())!.y).toBe(top)
  await second.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect(newest).toContainText('Hotel de Russie')
  await expect(at(target + 7)).toContainText('Travel journal ' + (target + 6))
  expect((await reading.boundingBox())!.y).toBe(top)
  await second.evaluate(() => window.arc.request('command', { id: 'redo' }))
  await expect(newest).toContainText('Travel journal 0')
  await expect(at(target + 6)).toContainText('Travel journal ' + (target + 6))
  await search.fill('Travel journal ' + (MAX_ARCHIVE - 1))
  await expect(
    p.getByText('No results found for “Travel journal ' + (MAX_ARCHIVE - 1) + '”'),
  ).toBeVisible()
})
