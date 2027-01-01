import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, makeFolder, newProfile, newSpace, openTab } from '../../src/shared/workspace'
import { test, expect, mod, primary } from './browser'
import { applicationAction } from './nativeMenu'
import { windowPixel } from './windowCapture'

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
  await expect(p.locator('.result.selected')).toHaveAttribute('aria-description', /Search/)
  await expect(p.locator('.command .result').nth(1)).toContainText('Personal Journal')
  await bar.press('ArrowDown')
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
  // Loopback pins show the host under the title. Only the name is
  // bold in the Command Bar. Check both texts in their own surface.
  const names = ['Catalog Alps', 'Catalog Alps Two']
  const labels = names.map((name) => name + new URL(d.url).host)
  await expect(rows.locator('.row-title')).toHaveText(labels)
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
  await expect(rows.locator('.row-title')).toHaveText(labels)
})

test('Pin to scrolls through every folder and a transposed word moves the live page to its nested destination', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  const [personal, work] = data.spaces
  const tab = openTab(data, d.url, { zone: 'today', spaceId: personal.id })
  const root = { zone: 'pinned' as const, spaceId: work.id }
  const group = makeFolder(data, root, 'Design')!
  const leaf = makeFolder(data, { ...root, folderId: group }, '🪴 Reléase notes')!
  for (let i = 1; i <= 360; i++) makeFolder(data, root, 'Collection ' + i)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guest("window.folderDraft='in progress'")
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  const rows = p.getByRole('listbox')
  const active = rows.getByRole('option', { selected: true })
  await field.fill('Pin to')
  await expect(active).toHaveAttribute('aria-posinset', '1')
  await expect(active).toHaveAttribute('aria-setsize', '364')
  await expect(active).toContainText('Pin to')
  await expect(rows.getByRole('option').nth(1)).toContainText('Pin to Personal / Arc Basics')
  await expect(rows.getByRole('option').nth(3)).toContainText('Pin to Work / Design / 🪴 Reléase notes')
  await d.snap(info.outputPath('pin-to.png'))
  expect(await rows.getByRole('option').count()).toBeLessThan(42)
  expect(await rows.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe((364 - 5) * 50)
  await field.press('ArrowUp')
  await expect(active).toHaveAttribute('aria-posinset', '364')
  await expect(active).toHaveText('Pin to Work / Collection 360')
  await expect(active).toBeInViewport()
  await field.press('ArrowDown')
  await expect(active).toHaveAttribute('aria-posinset', '1')
  await expect(active).toBeInViewport()
  await rows.evaluate((el) => {
    el.scrollTop = 8750
  })
  await expect(rows.getByText('Pin to Work / Collection 172', { exact: true })).toBeInViewport()
  await expect(active).toHaveCount(1)
  await field.fill('pin to work relaese')
  await expect(rows.getByRole('option')).toHaveCount(2)
  await field.press('ArrowDown')
  await expect(active).toContainText('🪴 Reléase notes')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Work')
  const after = await d.snapshot()
  await expect(p.locator('.toast')).toHaveText('Pinned to “🪴 Reléase notes”')
  expect(after.items[leaf]).toMatchObject({ kind: 'folder', children: [tab.id] })
  expect(after.spaces[0].today).not.toContain(tab.id)
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.folderDraft')).toBe('in progress')
})

test('Pin to from a Peek keeps the preview document in the chosen folder and leaves its owner in Today', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const owner = (await d.snapshot()).spaces[0].activeId!
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const peek = p.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  await d.guest("window.garden='a live preview'")
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.fill('pin to arc basics')
  await p.getByRole('option').filter({ hasText: 'Pin to Personal / Arc Basics' }).click()
  await expect(peek).toHaveCount(0)
  const data = await d.snapshot()
  const space = data.spaces[0]
  await expect(p.locator('.toast')).toHaveText('Pinned to “Arc Basics”')
  const folder = data.items[space.pinned[1]]
  expect(space.today).toContain(owner)
  expect(space.activeId).not.toBe(owner)
  expect(folder.kind === 'folder' && folder.children.at(-1)).toBe(space.activeId)
  await d.ready('Italian Gardens')
  expect(await d.guest('window.garden')).toBe('a live preview')
})

test('a dock jump carries the outgoing list across the seam with shared Favorites at rest', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const profile = newProfile('Studio')
  data.onboarded = true
  data.profiles.push(profile)
  data.spaces.push(newSpace('Third', data.profiles[0].id), newSpace('Fourth', profile.id))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.mouse.move(700, 300)
  const rail = p.locator('.sidebar')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const change = async (target: string) =>
    p
      .getByRole('button', { name: 'Switch to ' + target, exact: true })
      .evaluate(async (button: HTMLButtonElement) => {
        const old = document.querySelector('.favorites')
        button.click()
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const motion = document.getAnimations().filter((a) => a.id.startsWith('space-'))
        for (const a of motion) {
          a.pause()
          a.currentTime = 41
        }
        const dx = (el: Element | null) => el && new DOMMatrix(getComputedStyle(el).transform).m41
        const departing = document.querySelector('.space-departure')
        const row = document.querySelector('.space-list')
        const favorites = document.querySelector('.favorites')
        return {
          delta: dx(row)! - (dx(departing) ?? 0),
          from: dx(departing),
          to: dx(row),
          favorite: dx(favorites),
          shared: favorites === old,
          active: document.querySelectorAll('.space-name').length,
          inert: !!departing?.closest('[inert]'),
        }
      })
  // A cold launch sweeps light over this same rectangle for 590 ms.
  // Compare the list after that independent animation has left the window.
  await expect(p.locator('.launch-light')).toHaveCount(0)
  const clip = (await rail.locator('.space-list').boundingBox())!
  const original = info.outputPath('space-at-rest.png')
  await p.screenshot({ path: original, clip })
  const across = await change('Third')
  expect(across).toMatchObject({ favorite: 0, shared: true, active: 1, inert: true })
  expect(across.from).toBeLessThan(0)
  expect(across.to).toBeGreaterThan(0)
  expect(across.delta).toBeCloseTo((await rail.boundingBox())!.width, 2)
  await p.screenshot({ path: info.outputPath('space-handoff.png') })
  await p.evaluate(() => {
    for (const a of document.getAnimations()) if (a.id.startsWith('space-')) a.currentTime = 0
  })
  const captured = info.outputPath('space-at-start.png')
  await p.screenshot({ path: captured, clip })
  const difference = await d.app.evaluate(
    ({ nativeImage }, { original, captured }) => {
      const start = nativeImage.createFromPath(original).toBitmap()
      const departure = nativeImage.createFromPath(captured).toBitmap()
      let sum = 0
      for (let i = 0; i < start.length; i++) sum += Math.abs(start[i] - departure[i])
      return sum / start.length
    },
    { original, captured },
  )
  expect(difference).toBeLessThan(0.5)
  const settle = () =>
    p.evaluate(() => {
      for (const a of document.getAnimations()) if (a.id.startsWith('space-')) a.finish()
    })
  await settle()
  await expect(p.locator('.space-departure')).toHaveCount(0)
  const different = await change('Fourth')
  expect(different.favorite).toBeCloseTo(different.to!, 2)
  expect(different.delta).toBeCloseTo(across.delta, 2)
  await settle()
  await expect(p.locator('.space-departure')).toHaveCount(0)
  const back = await change('Personal')
  expect(back.from).toBeGreaterThan(0)
  expect(back.delta).toBeCloseTo(-across.delta, 2)
  await settle()
  await expect(p.locator('.space-departure')).toHaveCount(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const instant = await change('Work')
  expect(instant).toMatchObject({ from: null, to: 0, favorite: 0 })
})

test('a visit to a pin in another Space opens here and keeps the original tab intact', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const [personal, work] = (await d.snapshot()).spaces
  const space = p.locator('.space-name').first()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(space).toHaveText(work.name)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("document.body.dataset.edition='Work'")
  await p.evaluate(() => window.arc.request('command', { id: 'pin' }))
  const id = (await d.snapshot()).spaces[1].activeId!
  await expect.poll(async () => (await d.snapshot()).spaces[1].pinned.includes(id)).toBe(true)
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(space).toHaveText(personal.name)
  const bar = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await bar.fill('Italian')
  const visit = p.locator('.result').filter({ hasText: 'Italian Gardens' })
  await expect(visit).toHaveCount(1)
  await visit.click()
  await d.ready('Italian Gardens')
  await expect(space).toHaveText(personal.name)
  const [here, there] = (await d.snapshot()).spaces
  expect(here.today).toContain(here.activeId)
  expect(here.activeId).not.toBe(id)
  expect(there.activeId).toBe(id)
  expect(await d.guest("document.body.dataset.edition??'new'")).toBe('new')
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.body.dataset.edition')).toBe('Work')
})

test('Space destinations in Actions follow the live tab and respect the other Profile’s warning', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.warnBeforeProfileMove = true
  data.settings.devLocalhost = false
  data.settings.shortcuts = { ...data.settings.shortcuts, pin: 'Mod+Alt+D' }
  const [first, work] = data.spaces
  first.name = 'Test'
  first.icon = ''
  work.name = 'Personal'
  work.icon = 'symbol:thumbsUp'
  const other = newProfile('Studio')
  data.profiles.push(other)
  data.spaces.push(newSpace('Studio', other.id))
  openTab(data, d.url, { spaceId: first.id, zone: 'pinned' })
  const id = first.activeId!
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="Trastevere"')
  const field = p.locator('.command input')
  const actions = async () => {
    await d.guestKey('T', [primary])
    await field.press('Tab')
    await expect(p.locator('.command .scope')).toHaveText('Actions')
  }
  const row = (name: string) => p.getByRole('option').filter({ hasText: name })
  const unpin = row('Move to Today in Test')
  const pin = p.getByRole('option').filter({ hasText: /Pin to .*Personal/ })
  const focus = p.getByRole('option').filter({ hasText: /Focus on .*Personal/ })
  const mac = process.platform === 'darwin'
  await actions()
  await expect(unpin.locator('.target-dot')).toBeVisible()
  await expect(unpin.locator('kbd')).toHaveText(mac ? '⌥⌘D' : 'Ctrl+Alt+D')
  await expect(pin.locator('kbd')).toHaveCount(0)
  await expect(pin.locator('.target-glyph [data-symbol="thumbsUp"]')).toBeVisible()
  await expect(focus.locator('.move-target')).toHaveText(/Personal/)
  if (mac) {
    await expect(unpin.locator('[data-system-symbol="commandHelp"]')).toHaveCount(1)
    await expect(pin.locator('[data-system-symbol="commandPinTo"]')).toHaveCount(1)
    await expect(focus.locator('[data-system-symbol="commandFocus"]')).toHaveCount(1)
  }
  await unpin.scrollIntoViewIfNeeded()
  await expect(pin.locator('.target-glyph .symbol-mark')).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('actions-space-targets.png'))
  await unpin.click()
  await expect(field).toBeHidden()
  await expect(p.locator('.toast')).toHaveText('Un-Pinned Tab from “Test”')
  const spaces = async () => (await d.snapshot()).spaces
  await expect.poll(async () => (await spaces())[0].today).toContain(id)
  await d.ready('Hotel de Russie')
  await actions()
  await field.fill('Pin to Personal')
  await expect(pin).toHaveClass(/selected/)
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect.poll(async () => (await spaces())[1].pinned).toContain(id)
  await expect(p.locator('.toast')).toHaveText('Pinned Tab to “Personal”')
  await expect(p.locator('.space-name').first()).toHaveText('Personal')
  expect((await spaces())[0].today).not.toContain(id)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Trastevere')
  await actions()
  await field.fill('Pin to Studio')
  await field.press('Enter')
  const warning = p.getByRole('dialog', { name: 'Move tab to Studio?' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await expect(warning).toBeHidden()
  expect((await spaces())[1].pinned).toContain(id)
  expect((await spaces())[2].pinned).not.toContain(id)
  await expect(p.locator('.toast').filter({ hasText: 'Studio' })).toHaveCount(0)
  expect(await d.guest('document.querySelector("input").value')).toBe('Trastevere')
})

test('a fresh navigation and switch can outrank a resting Favorite without moving the pin', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  const favorite = openTab(
    data,
    d.url + 'elsewhere',
    { zone: 'favorites', spaceId: space.id },
    'Around Rome',
    false,
  )
  favorite.name = 'Catalog Star'
  favorite.sleeping = true
  const pin = openTab(
    data,
    d.url + 'next',
    { zone: 'pinned', spaceId: space.id },
    'Italian Gardens',
    false,
  )
  pin.name = 'Catalog Route'
  pin.sleeping = true
  const other = openTab(data, d.url, { zone: 'pinned', spaceId: space.id }, 'Hotel de Russie', false)
  other.name = 'Guide'
  other.sleeping = true
  data.lastSpaceId = space.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const find = async (first: string, second: string) => {
    await p.evaluate(() => window.arc.request('command', { id: 'newTab' }))
    const field = p.locator('.command input')
    await field.fill('Catalog')
    const rows = p.getByRole('option').filter({ hasText: /Catalog (Star|Route)/ })
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toHaveAttribute('aria-selected', 'true')
    await expect(rows.first()).toContainText(first)
    await expect(rows.last()).toContainText(second)
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  }
  await find('Catalog Star', 'Catalog Route')
  await p.locator('.side-row').filter({ hasText: 'Catalog Route' }).click()
  await d.ready('Italian Gardens')
  await p.locator('.side-row').filter({ hasText: 'Guide' }).first().click()
  await d.ready('Hotel de Russie')
  await find('Catalog Route', 'Catalog Star')
  const after = await d.snapshot()
  expect(after.profiles[0].favorites).toEqual(data.profiles[0].favorites)
  expect(after.spaces[0].pinned).toEqual(space.pinned)
  expect(JSON.stringify(after)).not.toContain('lastNavigation')
})

test('pin notices follow the actual Space for the shortcut, menu and Command Bar without taking focus', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const note = p.locator('.toast')
  const row = p.locator('.side-row.tab.current')
  await d.guest("const input=document.querySelector('input');input.focus();input.value='working'")
  await d.guestKey('d', [primary])
  await expect(note).toHaveText('Pinned Tab to “Personal”')
  await expect(note).toHaveAttribute('role', 'status')
  expect(await d.guest('document.activeElement.value')).toBe('working')
  await expect(p.locator('.pinned .side-row.current')).toContainText('Hotel de Russie')
  // The host window can still show the Today frame after the DOM has
  // moved the row. Check for the violet notice over the cream page.
  await expect
    .poll(async () => {
      const box = await note.boundingBox()
      if (!box || box.width < 100) return 0
      const [, green, blue] = await windowPixel(d, Math.round(box.x + 23), Math.round(box.y + 7))
      return blue - green
    })
    .toBeGreaterThan(12)
  await d.snap(info.outputPath('sidebar-pin-notice.png'))
  await applicationAction(d, 'pin')
  await expect(note).toHaveText('Un-Pinned Tab from “Personal”')
  await expect(p.locator('.today .side-row.current')).toContainText('Hotel de Russie')
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('Pin Tab')
  await p
    .getByRole('option')
    .filter({ hasText: /^Pin Tab/ })
    .first()
    .click()
  await expect(note).toHaveText('Pinned Tab to “Personal”')
  await expect(row).toContainText('Hotel de Russie')
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('working')
})
