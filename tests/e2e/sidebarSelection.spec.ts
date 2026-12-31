import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { test, expect, mod, type Desktop } from './browser'
import { applicationAction as menu, pick } from './nativeMenu'

async function itinerary(d: Desktop, shortcuts: Record<string, string> = {}) {
  const data = createWorkspace()
  const space = data.spaces[0],
    spaceId = space.id
  space.pinned = []
  data.items = {}
  data.onboarded = true
  data.settings.shortcuts = shortcuts
  data.settings.devLocalhost = false
  data.settings.animations = false
  const hotel = openTab(data, d.url, { spaceId, zone: 'pinned' }, 'Hotel de Russie')
  const folder = (name: string) => {
    const f = newFolder(name)
    f.open = false
    data.items[f.id] = f
    space.pinned.push(f.id)
    return f.id
  }
  const trip = folder('Trip')
  const sites = ['Gardens', 'Postcard'].map((name, i) => {
    const tab = openTab(
      data,
      d.url + (i ? 'postcard' : 'next'),
      { spaceId, zone: 'pinned', folderId: trip },
      name,
      false,
    )
    tab.sleeping = true
    return tab.id
  })
  const end = folder('Research')
  const target = folder('Places')
  const today = openTab(data, d.url + 'notes', { spaceId, zone: 'today' }, 'Notes', false)
  today.sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.mouse.move(680, 320)
  const row = (id: string) => p.locator('.side-row[data-item="' + id + '"]')
  const selected = () =>
    p
      .locator('.side-row.multi')
      .evaluateAll((rows) => rows.map((el) => (el as HTMLElement).dataset.item))
  return { p, row, selected, hotel: hotel.id, trip, sites, end, target, today: today.id }
}

test('Command selects a folder without opening it and Shift follows visible rows in one section', async ({
  desktop: d,
}, info) => {
  const { p, row, selected, hotel, trip, sites, end, target, today } = await itinerary(d)
  const primary = { modifiers: [mod] as (typeof mod)[] }
  const shift = { modifiers: ['Shift'] as 'Shift'[] }
  await row(trip).click(primary)
  await expect(row(trip)).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(selected).toEqual([hotel, trip])
  await expect(row(trip)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.1)')
  await expect(row(trip)).toHaveCSS('box-shadow', 'none')
  await expect(row(hotel)).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.68)')
  await row(trip).click()
  await expect(row(sites[0])).toBeVisible()
  await expect.poll(selected).toEqual([hotel, trip])
  await row(target).click(shift)
  // The old run at the anchor releases the neighboring open tab, whose
  // active fill stays visible independently of the additional selection.
  await expect.poll(selected).toEqual([trip, ...sites, end, target])
  await row(sites[0]).click(shift)
  await expect.poll(selected).toEqual([trip, sites[0]])
  await row(today).click(shift)
  await expect.poll(selected).toEqual([trip, sites[0]])
  await p.keyboard.press('Escape')
  await expect.poll(selected).toEqual([trip, sites[0]])
  await row(end).click(shift)
  await expect.poll(selected).toEqual([trip, ...sites, end])
  await d.snap(info.outputPath('picked-folders.png'))
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await row(trip).hover()
  await expect(row(trip)).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.1)')
  await d.snap(info.outputPath('picked-folders-dark.png'))
  await row(hotel).click()
  await expect.poll(selected).toEqual([])
  await row(today).click(shift)
  await expect.poll(selected).toEqual([])
})

test('a mixed range copies and shares each contained site once and one Undo restores the hierarchy', async ({
  desktop: d,
}) => {
  const { p, row, selected, hotel, trip, sites, end } = await itinerary(d)
  await row(trip).click()
  await row(end).click({ modifiers: ['Shift'] })
  await expect.poll(selected).toEqual([hotel, trip, ...sites, end])
  await pick(d, row(sites[1]), ['Copy Links'])
  const links = await p.evaluate(() => window.arc.request('clipboard', {}))
  expect(links.split('\n')).toEqual([d.url, d.url + 'next', d.url + 'postcard'])
  await pick(d, row(trip), ['Share 5 Items…'])
  const sheet = p.locator('.share-group')
  await expect(sheet.locator('summary')).toHaveText('3 links included')
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await pick(d, row(end), ['Delete'])
  await expect(row(trip)).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.archive.map((entry) => entry.tab.id).sort()).toEqual([hotel, ...sites].sort())
  expect(data.items[end]).toBeUndefined()
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect(row(trip)).toBeVisible()
  const restored = await d.snapshot()
  expect(restored.items[trip]).toMatchObject({ kind: 'folder', children: sites })
  expect(restored.archive).toHaveLength(0)
})

test('dragging either selected row moves both and keeps nested tabs in their own folder', async ({
  desktop: d,
}) => {
  const { p, row, selected, hotel, trip, sites, target, today } = await itinerary(d)
  await row(trip).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, trip])
  const center = async (id: string) => {
    const r = (await row(id).boundingBox())!
    return { x: r.x + 64, y: r.y + r.height / 2 }
  }
  const a = await center(trip),
    b = await center(target),
    c = await center(today)
  await p.mouse.move(a.x, a.y)
  await p.mouse.down()
  await p.mouse.move(a.x + 9, a.y)
  await expect(p.locator('.drag-preview b')).toHaveText('2')
  await p.mouse.move(c.x, c.y, { steps: 5 })
  await expect(row(today)).not.toHaveClass(/drop-/)
  await p.mouse.move(b.x, b.y, { steps: 4 })
  await expect(row(target)).toHaveClass(/drop-into/)
  await p.mouse.up()
  await expect
    .poll(async () => (await d.snapshot()).items[target])
    .toMatchObject({ children: [hotel, trip] })
  expect((await d.snapshot()).items[trip]).toMatchObject({ children: sites })
  await expect.poll(selected).toEqual([])
  await d.ready('Hotel de Russie')
})

test('Clear unselected Today tabs leaves a multiple selection and the playing tab in place', async ({
  desktop: d,
}) => {
  const { p, row, today, selected } = await itinerary(d)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const music = (await d.snapshot()).spaces[0].activeId!
  await d.guest(
    "window.song = new Audio('/long.wav'); document.body.appendChild(window.song); window.song.loop = true; window.song.play().then(() => true)",
  )
  await expect.poll(() => d.guest('window.song.currentTime')).toBeGreaterThan(0)
  await expect(row(music).locator('.tab-speaker')).toBeVisible()
  await d.open(d.url + 'comment')
  await d.ready('A postcard from Rome')
  const other = (await d.snapshot()).spaces[0].activeId!
  await d.open(d.url + 'journal')
  await d.ready('A postcard from Rome')
  const current = (await d.snapshot()).spaces[0].activeId!
  await row(today).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([current, today])
  const clear = p.getByLabel('Clear Unpinned Tabs', { exact: true })
  await expect(clear).toHaveAttribute('data-tip', 'Clear unselected Today tabs')
  await clear.click()
  await expect(p.locator('.toast')).toContainText('1 tab archived')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual([current, music, today])
  expect(after.archive.map((item) => item.tab.id)).toEqual([other])
  await expect(row(current)).toHaveClass(/current/)
})

const command = (d: Desktop, id: string) =>
  d.app.evaluate(({ Menu }, id) => {
    const item = Menu.getApplicationMenu()!.getMenuItemById(id)!
    return [item.label, item.enabled]
  }, id)

test('Tabs menu groups selected folders and counts each contained link once', async ({ desktop: d }) => {
  const { p, row, selected, hotel, trip, sites } = await itinerary(d)
  await row(trip).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, trip])
  await expect.poll(() => command(d, 'newFolder')).toEqual(['New Folder from Selection…', true])
  expect(await command(d, 'pin')).toEqual(['Pin Tabs', false])
  expect(await command(d, 'quote')).toEqual(['Copy URL as Quote', false])
  expect(await command(d, 'copy')).toEqual(['Copy URLs', true])
  expect(await command(d, 'markdown')).toEqual(['Copy URLs as Markdown', true])
  await menu(d, 'copy')
  await expect
    .poll(() => p.evaluate(() => window.arc.request('clipboard', {})))
    .toBe([d.url, d.url + 'next', d.url + 'postcard'].join('\n'))
  const before = (await d.snapshot()).spaces[0].pinned
  const dialog = p.getByRole('dialog', { name: 'New Folder…' })
  const name = dialog.getByLabel('Folder name')
  const create = dialog.getByRole('button', { name: 'Create', exact: true })
  await menu(d, 'newFolder')
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('placeholder', 'What are you organizing?')
  await name.fill('   ')
  await expect(create).toBeDisabled()
  await name.fill('Unfinished')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].pinned).toEqual(before)
  await expect.poll(selected).toEqual([hotel, trip])
  await menu(d, 'newFolder')
  await expect(name).toHaveValue('')
  await name.fill('  Italy  ')
  await name.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => {
      const data = await d.snapshot()
      return data.spaces[0].pinned.map((id) => data.items[id])
    })
    .toContainEqual(expect.objectContaining({ kind: 'folder', name: 'Italy', children: [hotel, trip] }))
  const updated = await d.snapshot()
  expect(updated.items[updated.spaces[0].pinned.at(-1)!]).toMatchObject({ name: 'Italy' })
  expect((await d.snapshot()).items[trip]).toMatchObject({ children: sites })
  await expect.poll(() => command(d, 'newFolder')).toEqual(['New Folder…', true])
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned).toEqual(before)
})

test('the Command Bar carries the sidebar selection into folder and copy actions', async ({
  desktop: d,
}) => {
  const { p, row, selected, hotel, trip, sites } = await itinerary(d)
  const field = p.locator('.command input')
  const actions = p.locator('.command .result')
  await row(trip).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, trip])
  await p.keyboard.press(mod + '+t')
  await field.fill('/ Copy URL')
  await expect.poll(selected).toEqual([hotel, trip])
  await expect(actions.filter({ hasText: 'Copy URL as Quote' })).toHaveCount(0)
  await p.locator('.command').getByText('Copy URLs', { exact: true }).click()
  await expect(field).toHaveCount(0)
  await expect
    .poll(() => p.evaluate(() => window.arc.request('clipboard', {})))
    .toBe([d.url, d.url + 'next', d.url + 'postcard'].join('\n'))

  await p.keyboard.press(mod + '+t')
  await field.fill('/ Pin Tabs')
  await expect(actions.filter({ hasText: /^Unpin Tabs|^Pin Tabs/ })).toHaveCount(0)
  await field.fill('/ New Folder')
  await p.locator('.command').getByText('New Folder from Selection…', { exact: true }).click()
  const name = p.getByRole('dialog', { name: 'New Folder…' }).getByLabel('Folder name')
  await expect(name).toBeFocused()
  await name.fill('Weekend')
  await name.press('Enter')
  await expect(name).toHaveCount(0)
  await expect.poll(selected).toEqual([])
  const data = await d.snapshot()
  expect(data.items[data.spaces[0].pinned.at(-1)!]).toMatchObject({
    name: 'Weekend',
    children: [hotel, trip],
  })
  expect(data.items[trip]).toMatchObject({ children: sites })
})

test('closing a mix of pinned and Today rows archives only the Today tabs', async ({ desktop: d }) => {
  const { p, row, selected, hotel, today } = await itinerary(d)
  const before = (await d.snapshot()).spaces[0]
  await row(today).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, today])
  await expect.poll(() => command(d, 'close')).toEqual(['Close Tabs', true])
  await p.keyboard.press(mod + '+w')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual([])
  const closed = await d.snapshot()
  expect(closed.spaces[0].pinned).toEqual(before.pinned)
  expect(closed.items[hotel]).toMatchObject({ sleeping: true })
  expect(closed.archive.map((item) => item.tab.id)).toEqual([today])
  await expect.poll(selected).toEqual([])
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(before.today)
  expect((await d.snapshot()).spaces[0].pinned).toEqual(before.pinned)
})

test('switching Spaces resets the selected items and action names under the same query', async ({
  desktop: d,
}) => {
  const { p, row, selected, hotel, today } = await itinerary(d)
  const field = p.locator('.command input')
  const result = p.locator('.command .result.selected strong')
  await row(today).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, today])
  await p.keyboard.press(mod + '+t')
  await field.fill('/ Pin Tabs')
  await expect(result).toHaveText('Pin Tabs')
  await field.fill('/ New Folder')
  await expect(result).toHaveText('New Folder from Selection…')
  await field.press(mod + '+Alt+ArrowRight')
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  await expect.poll(selected).toEqual([])
  await expect(result).toHaveText('New Folder…')
  await field.press('Enter')
  const name = p.getByRole('dialog', { name: 'New Folder…' }).getByLabel('Folder name')
  await name.fill('Office')
  await name.press('Enter')
  await expect(name).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.spaces[0].pinned[0]).toBe(hotel)
  expect(data.spaces[0].today).toEqual([today])
  expect(data.items[data.spaces[1].pinned[0]]).toMatchObject({ name: 'Office', children: [] })
})

test('the New Folder shortcut and Command Bar wait for a name and leave the lone active tab in place', async ({
  desktop: d,
}, info) => {
  const { p, hotel } = await itinerary(d, { newFolder: 'Mod+Alt+Shift+N' })
  const before = (await d.snapshot()).spaces[0]
  const dialog = p.getByRole('dialog', { name: 'New Folder…' })
  const field = dialog.getByLabel('Folder name')
  await p.keyboard.press(mod + '+Alt+Shift+n')
  await expect(field).toBeFocused()
  await d.snap(info.outputPath('new-folder.png'))
  expect((await d.snapshot()).spaces[0].pinned).toEqual(before.pinned)
  await field.press('Escape')
  await expect(dialog).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  await p.locator('.command input').fill('/ New Folder')
  await p.locator('.command').getByText('New Folder…', { exact: true }).first().click()
  await expect(field).toBeFocused()
  await field.fill('Reading')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => (await d.snapshot()).spaces[0].pinned.length)
    .toBe(before.pinned.length + 1)
  const {
    items,
    spaces: [space],
  } = await d.snapshot()
  expect(space.pinned.slice(0, -1)).toEqual(before.pinned)
  expect(space.activeId).toBe(hotel)
  expect(items[space.pinned.at(-1)!]).toMatchObject({ kind: 'folder', name: 'Reading', children: [] })
  await expect(p.getByLabel('Folder name')).toHaveCount(0)
})

test('New Folder collects Today tabs in sidebar order and keeps the open document live through Undo', async ({
  desktop: d,
}) => {
  const { p, row, selected, today } = await itinerary(d, { newFolder: 'Mod+Alt+Shift+N' })
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const before = (await d.snapshot()).spaces[0]
  const [added] = before.today
  expect(before.today).toEqual([added, today])
  await row(today).click()
  await expect(row(today)).toHaveClass(/current/)
  await d.guest('window.documentMarker=29')
  await row(added).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual(before.today)
  await p.keyboard.press(mod + '+Alt+Shift+n')
  const field = p.getByRole('dialog', { name: 'New Folder…' }).getByLabel('Folder name')
  await field.fill('Next time')
  await field.press('Enter')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual([])
  const data = await d.snapshot()
  const folder = data.spaces[0].pinned.at(-1)!
  expect(data.items[folder]).toMatchObject({ name: 'Next time', children: before.today })
  expect(data.spaces[0].activeId).toBe(today)
  expect(await d.guest('window.documentMarker')).toBe(29)
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(before.today)
  expect((await d.snapshot()).items[folder]).toBeUndefined()
  expect(await d.guest('window.documentMarker')).toBe(29)
})

test('Tabs menu and shortcut pin and unpin a selection in one undoable move', async ({ desktop: d }) => {
  const { p, row, selected, today } = await itinerary(d)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const space = async () => (await d.snapshot()).spaces[0]
  const before = await space()
  const added = before.today[0]
  expect(before.today).toEqual([added, today])
  await row(today).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual(before.today)
  await expect.poll(() => command(d, 'pin')).toEqual(['Pin Tabs', true])
  await menu(d, 'pin')
  await expect.poll(async () => (await space()).pinned).toEqual([...before.pinned, added, today])
  await expect.poll(selected).toEqual([])
  expect((await space()).today).toEqual([])
  expect((await space()).activeId).toBe(added)
  await row(today).click({ modifiers: [mod] })
  await expect.poll(() => command(d, 'pin')).toEqual(['Unpin Tabs', true])
  await p.keyboard.press(mod + '+d')
  await expect.poll(async () => (await space()).today).toEqual(before.today)
  expect((await space()).pinned).toEqual(before.pinned)
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(async () => (await space()).pinned).toEqual([...before.pinned, added, today])
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  await expect.poll(async () => (await space()).today).toEqual(before.today)
  expect((await d.snapshot()).archive).toEqual([])
})

test('New Tab owns the highlight over a multiple selection and moves it to the submitted page', async ({
  desktop: d,
}) => {
  const { p, row, hotel, trip, selected } = await itinerary(d)
  await row(trip).click({ modifiers: [mod] })
  await expect.poll(selected).toEqual([hotel, trip])
  await p.keyboard.press(mod + '+t')
  await expect(p.locator('.command')).toBeVisible()
  await expect(p.locator('.side-row.current')).toHaveClass(/new-tab/)
  await p.keyboard.press('Escape')
  await expect(row(hotel)).toHaveClass(/current/)
  await expect.poll(selected).toEqual([hotel, trip])
  await p.keyboard.press(mod + '+t')
  await d.enter(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await expect.poll(selected).toEqual([])
  await expect(p.locator('.side-row.current')).toContainText('A postcard from Rome')
  await p.keyboard.press(mod + '+w')
  await expect(row(trip)).toBeVisible()
  await expect(row(hotel)).toBeVisible()
})
