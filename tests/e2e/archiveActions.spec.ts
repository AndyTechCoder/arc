import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  createWorkspace,
  newProfile,
  newSpace,
  openTab,
  pageFor,
  removeSpace,
  tabFor,
} from '../../src/shared/workspace'
import { expect, test, primary, type Desktop } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { sampleLibraryLabels } from './libraryLabels'

async function archives(d: Desktop, routed = false) {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const office = newProfile('Office')
  data.profiles.push(office)
  const home = data.spaces[0]
  if (routed)
    data.settings.routes = [
      { id: 'travel', match: 'contains', pattern: 'next', target: data.spaces[1].id },
    ]
  const privateSpace = newSpace('Studio', office.id)
  data.spaces.push(privateSpace)
  if (routed)
    data.settings.routes.push(
      { id: 'work-route', match: 'endsWith', pattern: '?archive=0', target: data.spaces[1].id },
      { id: 'studio-route', match: 'endsWith', pattern: '?archive=1', target: privateSpace.id },
      { id: 'little-route', match: 'endsWith', pattern: '?archive=2', target: 'little' },
      { id: 'reading-route', match: 'endsWith', pattern: 'elsewhere', target: 'little' },
    )
  const reasons = ['closed', 'auto', 'little', 'closed'] as const
  data.archive = reasons.map((reason, i) => {
    const from = i === 3 ? privateSpace : home
    return {
      id: 'item-' + i,
      when: Date.now() - i * 60000,
      reason,
      profileId: from.profileId,
      from: { spaceId: from.id, zone: 'today' },
      tab: tabFor(pageFor(d.url + '?archive=' + i, ['Rome', 'Auto', 'Little', 'Separate'][i])),
    }
  })
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
}

test('Archive closure filters replace one another and clearing requires confirmation even when filtered', async ({
  desktop: d,
}, info) => {
  await archives(d)
  const p = d.page
  const by = (name: string) => p.getByRole('button', { name, exact: true })
  const manual = by('Manually Closed')
  const auto = by('Auto-Closed')
  const little = by('Little Arc')
  const rows = p.locator('.library-row')
  const clear = () => pick(d, by('Archived Tabs'), ['Clear Archive…'])
  const sheet = p.getByRole('dialog', { name: "Are you sure you'd like to Clear Archive?" })
  await by('Library').click()
  await expect(rows).toHaveCount(3)
  await by('Filter').click()
  await manual.click()
  await expect(rows).toHaveCount(2)
  await little.click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Little')
  await auto.click()
  await expect(manual).toHaveAttribute('aria-pressed', 'false')
  await expect(little).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(0)
  await expect(by('Learn more')).toBeVisible()
  expect((await p.getByText('Filter Archived Tabs').boundingBox())!.height).toBeLessThan(24)
  await d.snap(info.outputPath('archive-filter.png'))
  await manual.click()
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  await expect(rows).toContainText('Little')
  for (const key of ['Cancel', 'Escape', 'Enter']) {
    await clear()
    await expect(sheet).toContainText('This action is permanent.')
    await expect(sheet).toBeVisible()
    if (key === 'Cancel') {
      await expect.poll(async () => Math.round((await sheet.boundingBox())?.width ?? 0)).toBe(450)
      await d.snap(info.outputPath('archive-clear.png'))
      await sheet.getByRole('button', { name: 'Cancel' }).click()
    } else await p.keyboard.press(key)
    await expect(sheet).toHaveCount(0)
    await expect(manual).toHaveAttribute('aria-pressed', 'true')
    await expect(little).toHaveAttribute('aria-pressed', 'true')
    if (key !== 'Enter') {
      await expect(rows).toContainText('Little')
      expect((await d.snapshot()).archive).toHaveLength(4)
    }
  }
  await expect(rows).toHaveCount(0)
  await by('Reset Filters').click()
  await by('Done').click()
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  expect((await d.snapshot()).archive.map((t) => t.id)).toEqual(['item-3'])
  await expect(rows).toHaveCount(0)
  await by('Learn more').click()
  await expect(p.getByRole('dialog', { name: 'Archived Tabs' })).toContainText('arrow to restore')
  await by('Done').click()
  await expect(p.getByLabel('Search Archive')).toBeVisible()
})

test('Library switches a single archive source or download Profile without losing the search', async ({
  desktop: d,
}, info) => {
  await archives(d)
  const p = d.page
  const by = (name: string) => p.getByRole('button', { name, exact: true })
  const chips = p.locator('.filter-chip')
  const personal = chips.filter({ hasText: 'Personal' })
  const little = by('Little Arc')
  const manual = by('Manually Closed')
  const rows = p.locator('.library-row')
  const search = p.getByLabel('Search Archive')
  await by('Library').click()
  await search.fill('Archive=')
  await expect(rows).toHaveCount(3)
  await by('Filter').click()
  await expect(by('Done')).toBeFocused()
  await manual.click()
  await little.click()
  await expect(rows).toContainText('Little')
  await personal.click()
  await expect(little).toHaveAttribute('aria-pressed', 'false')
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await expect(manual).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toContainText('Rome')
  await by('Done').click()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Archive=')
  await expect(p.locator('.day-item h4')).toHaveCount(0)
  expect((await rows.boundingBox())!.y).toBe(56)
  await d.snap(info.outputPath('archive-search.png'))
  await by('Filter').click()
  await personal.click()
  await expect(manual).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(2)
  await by('Done').click()
  await search.fill('Title Not In Archive')
  await expect(p.getByText('No results found for “Title Not In Archive”')).toBeVisible()
  await by('Clear search').click()
  await expect(search).toBeFocused()
  await expect(p.locator('.day-item h4').first()).toBeVisible()
  await search.evaluate((el) => el.style.setProperty('--system-accent', '#e7465f'))
  await expect(search).toHaveCSS('caret-color', 'rgb(231, 70, 95)')
  await p.keyboard.type('Rome')
  await expect(search).toHaveValue('Rome')
  await by('Clear search').focus()
  await p.keyboard.press('Enter')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await by('Downloads').click()
  await p.getByLabel('Search Downloads').fill('Postcards')
  await by('Filter').click()
  await by('Office').click()
  await by('Default').click()
  await expect(by('Office')).toHaveAttribute('aria-pressed', 'false')
  await expect(by('Default')).toHaveAttribute('aria-pressed', 'true')
  await d.snap(info.outputPath('download-filters.png'))
  await by('Done').click()
  await expect(p.getByLabel('Search Downloads')).toHaveValue('Postcards')
  await expect(p.getByText('No results found for “Postcards”')).toBeVisible()
  await by('Filter').click()
  await by('Default').click()
  await by('Done').click()
  await expect(by('Filter')).not.toHaveClass(/filtering/)
})

test('Archive draws native-size internal icons and a quiet tile for a missing site icon', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const home = data.spaces[0]
  const icons = ['history', 'settings', 'bookmarks', 'extensions', 'downloads', 'password-manager']
  const addresses = [
    d.url + 'rome',
    'arc://history',
    'arc://settings/content/siteDetails?site=https%3A%2F%2Fexample.test',
    'arc://bookmarks',
    'arc://extensions',
    'arc://downloads',
    'arc://password-manager/passwords',
  ]
  data.archive = addresses.map((url, index) => ({
    id: 'tab-' + index,
    when: Date.now() - index,
    reason: 'closed',
    profileId: home.profileId,
    from: { spaceId: home.id, zone: 'today' },
    tab: tabFor(
      pageFor(
        url,
        ['Rome', 'History', 'Settings', 'Bookmarks', 'Extensions', 'Downloads', 'Password Manager'][
          index
        ],
      ),
    ),
  }))
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const tile = p.locator('.archive-placeholder')
  await expect(tile).toBeVisible()
  await expect.poll(() => tile.boundingBox()).toMatchObject({ x: 130, y: 99, width: 24, height: 24 })
  const iconsOnPage = p.locator('.archive-image .favicon')
  await expect(iconsOnPage).toHaveCount(icons.length)
  const scale = await p.evaluate(() => devicePixelRatio)
  const filenames = await iconsOnPage.evaluateAll(async (images: HTMLImageElement[]) => {
    await Promise.all(images.map((image) => image.decode()))
    return images.map((image) => new URL(image.currentSrc).pathname.split('/').pop()!)
  })
  for (const [index, name] of icons.entries())
    expect(filenames[index].startsWith(name + (scale > 1 ? '@2x-' : '-'))).toBe(true)
  expect(await iconsOnPage.first().boundingBox()).toMatchObject({
    x: 134,
    y: 159,
    width: 16,
    height: 16,
  })
  await d.snap(info.outputPath('archive-icons.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1') await sampleLibraryLabels(d, info)
})

test('Archive headings roll over in place at midnight while an older tab holds focus', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  const home = data.spaces[0]
  const evening = new Date(2026, 1, 12, 23, 50)
  const times = [
    new Date(2026, 1, 12, 15),
    new Date(2026, 1, 11, 12),
    new Date(2026, 1, 10, 23, 59),
    new Date(2026, 1, 10, 15),
    new Date(2026, 1, 5, 23, 55),
    new Date(2026, 1, 3, 12),
  ]
  data.archive = times.map((when, index) => ({
    id: 'tab-' + index,
    when: when.getTime(),
    reason: 'closed',
    profileId: home.profileId,
    from: { spaceId: home.id, zone: 'today' },
    tab: tabFor(pageFor(d.url + '?entry=' + index, 'Journal ' + index)),
  }))
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.clock.install({ time: evening })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const days = p.locator('.day-item h4')
  const oldest = p.locator('.row-info').filter({ hasText: 'Journal 5' })
  await expect(days).toHaveText(['Today', 'Yesterday', '1 day ago', '6 days ago', '1 week ago'])
  await oldest.focus()
  await expect(oldest).toBeFocused()
  await d.snap(info.outputPath('archive-days.png'))
  const position = (await oldest.boundingBox())!.y
  await p.clock.fastForward(5 * 60_000 + 10_000)
  await expect(days).toHaveText(['Today', 'Yesterday', '1 day ago', '1 week ago'])
  await expect(oldest).toBeFocused()
  await p.clock.fastForward(4 * 60_000)
  await expect(days).toHaveText(['Today', 'Yesterday', '2 days ago', '1 week ago'])
  await p.clock.fastForward(60_000)
  await expect(days).toHaveText(['Yesterday', '1 day ago', '2 days ago', '1 week ago'])
  await expect(oldest).toBeFocused()
  expect((await oldest.boundingBox())!.y).toBe(position - 27)
})

test('Archive title opens a live preview and preserves the filtered Library until expanded into the original Space', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  await archives(d, true)
  const p = d.page
  const preview = p.locator('.page-frame.visible.peek')
  const rows = p.locator('.library-row')
  const search = p.getByLabel('Search Archive')
  const entries = async () => (await d.snapshot()).archive
  const before = await entries()
  await d.open(d.url + '?original')
  await d.ready('A postcard from Rome')
  await d.guest("window.originalMarker = 'kept'")
  await p.getByLabel('Library', { exact: true }).click()
  await search.fill('Rome')
  await expect(rows).toHaveCount(1)
  await rows.locator('.row-info').click()
  await expect(preview).toBeVisible()
  await d.ready('A postcard from Rome')
  await expect(preview.locator('.peek-toolbar')).toBeVisible()
  await expect(preview.getByLabel('Reload Options')).toHaveCount(0)
  await expect(p.getByLabel('Open in Split View', { exact: true })).toHaveCount(0)
  const width = await p.evaluate(() => innerWidth)
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(width * 0.8, 1)
  const rect = (await preview.boundingBox())!
  expect(rect.x).toBeCloseTo(width * 0.1, 1)
  expect(rect.y).toBe(12)
  await d.snap(info.outputPath('archive-preview.png'))
  expect(await d.guest('location.search')).toBe('?archive=0')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await p.mouse.click(48, 290, { button: 'right' })
  await expect(preview).toBeVisible()
  await p.mouse.click(48, 290)
  await expect(preview).toHaveCount(0)
  expect(await entries()).toEqual(before)
  await expect(search).toHaveValue('Rome')
  expect(await d.guest('window.originalMarker')).toBe('kept')
  await rows.locator('.row-info').click()
  await expect(preview).toBeVisible()
  await d.ready('A postcard from Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='field retained'")
  await d.guestKey('O', [primary])
  await expect(preview).toHaveCount(0)
  await expect(p.locator('.library')).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('field retained')
  const { spaces } = await d.snapshot()
  expect(spaces.map((s) => s.today.length)).toEqual([2, 0, 0])
  await d.guestKey('[', [primary])
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.search')).toBe('?archive=0')
})

test('Reopen Closed Tab skips Little Arc entries and keeps them available in the Archive', async ({
  desktop: d,
}) => {
  await archives(d)
  const main = d.page
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guestKey('W', [primary])
  await expect
    .poll(async () => (await d.snapshot()).archive[0].tab.pages[0].url)
    .toBe(d.url + 'elsewhere')
  const created = d.app.waitForEvent('window')
  await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url + 'next')
  const little = await created
  d.page = little
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await expect.poll(() => little.isClosed()).toBe(true)
  d.page = main
  await focusNativeWindow(d, main)
  await expect.poll(async () => (await d.snapshot()).archive[0].reason).toBe('little')
  await main.keyboard.press((primary === 'meta' ? 'Meta' : 'Control') + '+Shift+t')
  await d.ready('Around Rome')
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url + 'next')
  await main.getByLabel('Library', { exact: true }).click()
  await expect(main.locator('.library-row').first()).toContainText('Italian Gardens')
})

test('Restore uses the explicit Space rule and asks before the address enters a different Profile', async ({
  desktop: d,
}) => {
  await archives(d, true)
  const p = d.page
  const by = (name: string) => p.getByRole('button', { name, exact: true })
  const { archive } = await d.snapshot()
  await by('Library').click()
  const restore = async (title: string) => {
    const row = p.locator('.library-row').filter({ hasText: title })
    await row.hover()
    await row.getByRole('button', { name: 'Restore Tab' }).click()
  }
  await restore('Rome')
  await expect(by('Tab restored to Work. Click to view.')).toBeVisible()
  await expect(p.getByLabel('Search Archive')).toBeVisible()
  expect((await d.snapshot()).spaces[1].today).toEqual([archive[0].tab.id])
  await restore('Auto')
  const prompt = p.getByRole('dialog', { name: 'Move tab to Studio?' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(p.locator('.library-row')).toHaveCount(2)
  expect((await d.snapshot()).spaces[2].today).toHaveLength(0)
  await restore('Auto')
  // Return is ignored until the window confirms presentation to the host.
  await expect(prompt.getByRole('button', { name: 'Move it' })).toBeEnabled()
  await p.keyboard.press('Enter')
  const notice = by('Tab restored to Studio. Click to view.')
  await expect(notice).toBeVisible()
  const { spaces, items } = await d.snapshot()
  const transferred = items[spaces[2].today[0]]
  expect(transferred.id).not.toBe(archive[1].tab.id)
  if (transferred.kind !== 'tab') throw Error('Expected tab')
  expect(transferred.pages[0].url).toBe(archive[1].tab.pages[0].url)
  expect(transferred.pages[0].id).not.toBe(archive[1].tab.pages[0].id)
  await notice.click()
  await expect(p.locator('.space-name')).toHaveText('Studio')
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.search')).toBe('?archive=1')
})

test('an Archive Restore into Little Arc retains Back history and its notice targets only the restored window', async ({
  desktop: d,
}) => {
  await archives(d, true)
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("location.assign('/elsewhere')")
  await d.ready('Around Rome')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await d.snapshot()).archive.length).toBe(5)
  const { archive } = await d.snapshot()
  await main.clock.install()
  await main.getByLabel('Library', { exact: true }).click()
  const arriving = d.app.waitForEvent('window')
  const row = main.locator('.library-row').first()
  await row.hover()
  await row.getByRole('button', { name: 'Restore Tab' }).click()
  const little = await arriving
  d.page = little
  await d.ready('Around Rome')
  const info = await little.evaluate(() => window.arc.request('bootstrap', undefined))
  expect(info.options.mode).toBe('little')
  expect(info.restoredPageId).toBe(archive[0].tab.pages[0].id)
  await expect(main.getByLabel('Search Archive')).toBeVisible()
  // Reading for longer than a normal notice lasts in the newly focused
  // window must still allow returning to the Archive and using its action.
  await d.waitForWindowFocus(little)
  await expect(main.locator('.app')).toHaveClass(/inactive/)
  await main.clock.fastForward(6500)
  await focusNativeWindow(d, main)
  await main.getByRole('button', { name: 'Tab restored to Little Arc. Click to view.' }).click()
  await d.waitForWindowFocus(little)
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
  const data = await d.snapshot()
  expect(data.archive).toHaveLength(4)
  expect(data.spaces[0].today).toHaveLength(0)
  await d.guestKey('W', [primary])
  await expect.poll(() => little.isClosed()).toBe(true)
  d.page = main
  await expect.poll(async () => (await d.snapshot()).archive[0].reason).toBe('little')
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url)
})

test('deleting a Space leaves Clear Archive and its contents only in the owning Profile', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const profile = newProfile('Studio')
  data.profiles.push(profile)
  const removed = newSpace('Closed Projects', profile.id)
  const other = newSpace('Planning', profile.id)
  data.spaces.push(removed, other)
  openTab(data, d.url + 'next', { spaceId: removed.id, zone: 'today' }, 'Project Calendar')
  expect(removeSpace(data, removed.id)).toBe(true)
  expect(data.archive.map((a) => a.profileId)).toEqual([profile.id])
  data.lastSpaceId = data.spaces[0].id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const command = (id: string) => p.evaluate((id) => window.arc.request('command', { id }), id)
  const enabled = () =>
    d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('clearArchive')?.enabled)
  const sheet = p.getByRole('dialog', { name: "Are you sure you'd like to Clear Archive?" })
  const findClear = async () => {
    await command('newTab')
    await p.getByRole('combobox', { name: /Search or Enter URL/ }).fill('Clear Archive')
    await expect(p.locator('.command .result').first()).toBeVisible()
    return p.locator('.result:has(.result-command)').filter({ hasText: 'Clear Archive' })
  }
  await expect(p.getByLabel('Switch to Personal', { exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect.poll(enabled).toBe(false)
  await expect(await findClear()).toHaveCount(0)
  await p.keyboard.press('Escape')
  await command('clearArchive')
  await expect(sheet).toHaveCount(0)
  await p.getByLabel('Switch to Planning', { exact: true }).click()
  await expect.poll(enabled).toBe(true)
  await expect(await findClear()).toHaveCount(1)
  await p.keyboard.press('Escape')
  await command('archive')
  await expect(p.locator('.library-row')).toContainText('Project Calendar')
  await command('clearArchive')
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Clear Archive', exact: true }).click()
  await expect.poll(enabled).toBe(false)
  await expect.poll(async () => (await d.snapshot()).archive.length).toBe(0)
})

test('a Little Arc restore notice expires during a long absence and leaves a new restore alone', async ({
  desktop: d,
}) => {
  await archives(d, true)
  const main = d.page
  await main.clock.install()
  await main.getByLabel('Library', { exact: true }).click()
  const restore = async (title: string) => {
    const row = main.locator('.library-row').filter({ hasText: title })
    await row.hover()
    await row.getByRole('button', { name: 'Restore Tab' }).click()
  }
  const arriving = d.app.waitForEvent('window')
  await restore('Little')
  const little = await arriving
  await d.waitForWindowFocus(little)
  const old = main.getByRole('button', { name: 'Tab restored to Little Arc. Click to view.' })
  await expect(old).toBeVisible()
  await expect(main.locator('.app')).toHaveClass(/inactive/)
  await main.clock.fastForward(31_500)
  await expect(old).toHaveCount(0)
  await focusNativeWindow(d, main)
  await restore('Rome')
  const next = main.getByRole('button', { name: 'Tab restored to Work. Click to view.' })
  await expect(next).toBeVisible()
  await main.clock.fastForward(5600)
  await expect(next).toHaveCount(0)
  await expect(old).toHaveCount(0)
  await expect(main.getByLabel('Search Archive')).toBeVisible()
})
