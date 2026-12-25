import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, newSpace, openTab } from '../../src/shared/workspace'
import { test, expect, mod, primary } from './browser'

test('keyboard, Dock and swipe switch the Space under the open search and refresh its results', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const bar = p.locator('.command input')
  const space = p.locator('.space-name').first()
  await p.keyboard.press(mod + '+t')
  await bar.fill('Work')
  await expect(p.locator('.result.selected')).toContainText(/Focus on .*Work/)
  await bar.press(mod + '+Alt+ArrowRight')
  await expect(space).toHaveText('Work')
  await expect(bar).toHaveValue('Workday.com')
  expect(await bar.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    4, 11,
  ])
  await expect(bar).toBeFocused()
  await expect(p.locator('.results')).not.toContainText(/Focus on .*Work/)
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(space).toHaveText('Personal')
  await expect(bar).toHaveValue('Work')
  await expect(bar).toBeFocused()
  await expect(p.locator('.result.selected')).toContainText(/Focus on .*Work/)
  await bar.press('ArrowDown')
  await bar.press(mod + '+Alt+ArrowRight')
  await expect(space).toHaveText('Work')
  await expect(bar).toHaveValue('Workday.com')
  expect(await bar.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    4, 11,
  ])
  await expect(p.locator('#result-0')).toHaveClass(/selected/)
  await bar.fill('garden seeds')
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) =>
    w.webContents.send('arc:notice:swipe', { x: 40, y: 165, direction: 'right' }),
  )
  await win.dispose()
  await expect(space).toHaveText('Personal')
  await expect(bar).toHaveValue('garden seeds')
  await expect(bar).toBeFocused()
  await bar.fill('Work')
  await bar.press('Enter')
  await expect(space).toHaveText('Work')
  await expect(bar).toHaveCount(0)
})

test('crossing Profiles clears completion, site scope, query, undo and private results', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  const other = newProfile('Studio')
  const studio = newSpace('Sketches', other.id)
  data.onboarded = true
  data.settings.animations = false
  data.profiles.push(other)
  data.spaces.push(studio)
  const work = data.spaces[1]
  const pin = openTab(data, d.url, { spaceId: studio.id, zone: 'pinned' }, 'Nordic Museum', false)
  pin.sleeping = true
  const secret = openTab(
    data,
    d.url + 'next',
    { spaceId: work.id, zone: 'pinned' },
    'Personal Journal',
    false,
  )
  secret.sleeping = true
  data.lastSpaceId = work.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const bar = p.locator('.command input')
  const space = p.locator('.space-name').first()
  await expect(space).toHaveText('Work')
  await p.keyboard.press(mod + '+t')
  await bar.fill('personal journal')
  await expect(p.locator('.result.selected')).toContainText('Personal Journal')
  await bar.press(mod + '+Alt+ArrowRight')
  await expect(space).toHaveText('Sketches')
  await expect(bar).toBeFocused()
  await expect(bar).toHaveValue('')
  await bar.press(mod + '+z')
  await expect(bar).toHaveValue('')
  await expect(p.locator('.results')).not.toContainText('Personal Journal')
  await bar.fill('nordic')
  await expect(p.locator('.result.selected')).toContainText('Nordic Museum')
  await bar.fill('youtube')
  await bar.press('Tab')
  await expect(p.locator('.command .scope')).toHaveText('YouTube')
  await bar.fill('concert')
  await bar.press(mod + '+Alt+ArrowLeft')
  await expect(space).toHaveText('Work')
  await expect(bar).toHaveValue('')
  await expect(p.locator('.command .scope')).toHaveCount(0)
  await expect(p.locator('.results')).not.toContainText('Nordic Museum')
})

test('URL and Split editors stay with their origin and direct Sidebar clicks still work', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const bar = p.locator('.command input')
  const space = p.locator('.space-name').first()
  await d.guestKey('L', [primary])
  await expect(bar).toHaveValue(d.url)
  await bar.press(mod + '+Alt+ArrowRight')
  await expect(space).toHaveText('Work')
  await expect(bar).toHaveCount(0)
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await expect(p.locator('.page-frame.pending')).toBeVisible()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(space).toHaveText('Work')
  await expect(p.locator('.page-frame.pending')).toHaveCount(0)
  await expect(bar).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  await bar.fill('Hotel de Russie')
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(bar).toBeFocused()
  await p.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
  await expect(bar).toHaveCount(0)
  await expect(p.locator('.side-row.current')).toContainText('Getting Started')
})

test('pressing the first visible part of a sliding tab selects it without archiving it', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const space = p.locator('.space-name').first()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(space).toHaveText('Work')
  await p.keyboard.press(mod + '+t')
  await p.locator('.command input').fill('Hotel de Russie')
  // Stop the incoming Space with just the right edge of the row in
  // view. The center of its ordinary archive hit area is already on screen.
  const point = await p
    .getByRole('button', { name: 'Switch to Personal', exact: true })
    .evaluate(async (button: HTMLButtonElement) => {
      button.click()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const row = Array.from(document.querySelectorAll<HTMLElement>('.side-row.tab')).find(
        (el) => el.getAttribute('aria-label') === 'Getting Started',
      )!
      const slide = row
        .closest('.space-list')!
        .getAnimations()
        .find((a) => a.id === 'space-arrival')!
      slide.pause()
      slide.currentTime = 12
      const rect = row.getBoundingClientRect()
      return { x: Math.floor(rect.right - 18), y: Math.floor(rect.y + rect.height / 2) }
    })
  const row = p.locator('.side-row').filter({ hasText: 'Getting Started' }).first()
  await p.mouse.move(point.x, point.y)
  await expect(row.locator('.row-close')).toBeHidden()
  await p.mouse.click(point.x, point.y)
  await expect(p.locator('.command input')).toHaveCount(0)
  await expect(row).toHaveClass(/current/)
  await row.evaluate((el) =>
    el
      .closest('.space-list')!
      .getAnimations()
      .find((a) => a.id === 'space-arrival')!
      .finish(),
  )
  await row.hover()
  await expect(row.locator('.row-close')).toBeVisible()
})

test('switching to a lower pin puts it ahead of an equally named match, without reordering the sidebar', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (const name of ['Catalog Alps', 'Catalog Alps Two', 'Guide']) {
    const tab = openTab(
      data,
      d.url + encodeURIComponent(name),
      { zone: 'pinned', spaceId: space.id },
      name,
      false,
    )
    tab.name = name
    tab.sleeping = true
  }
  data.lastSpaceId = space.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const rows = p.locator('.side-row').filter({ hasText: 'Catalog Alps' })
  await expect(rows).toHaveCount(2)
  const names = await rows.locator('.row-title').allTextContents()
  expect(names).toHaveLength(2)
  await p.keyboard.press(mod + '+t')
  await p.locator('.command input').fill('Catalog')
  await expect(p.locator('.result.selected strong').first()).toHaveText(names[0])
  await p.keyboard.press('Escape')
  await rows.nth(1).click()
  await expect(p.locator('.side-row.current')).toContainText(names[1])
  await p.locator('.side-row').filter({ hasText: 'Guide' }).first().click()
  await expect(p.locator('.side-row.current')).toContainText('Guide')
  await p.evaluate(() => window.arc.request('command', { id: 'newTab' }))
  await p.locator('.command input').fill('Catalog')
  await expect(p.locator('.result.selected strong').first()).toHaveText(names[1])
  await expect(rows.locator('.row-title')).toHaveText(names)
})
