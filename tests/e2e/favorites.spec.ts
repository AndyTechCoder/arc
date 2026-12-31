import { applicationAction, pick } from './nativeMenu'
import { test, expect, mod, primary, type Desktop } from './browser'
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
  // In the 228 pt sidebar each column spans 73⅓ pt including its gutter.
  // Standard displays round each position directly to a whole pixel.
  const standard = await p.evaluate(() => devicePixelRatio === 1)
  expect(last.width).toBeCloseTo(standard ? 65 : 220 / 3 - 8, 1)
  expect(last.x).toBe(standard ? 81 : 81.5)
  expect(last.y).toBe(145)
})

async function favorite(d: Desktop, url = d.url, title = 'Hotel de Russie') {
  await d.skip()
  await d.open(url)
  await d.ready(title)
  await command(d, 'favorite')
  const tile = d.page.locator('.favorite')
  await expect(tile).toHaveClass(/current/)
  return tile
}
const hidden = '.page-frame.sleep webview'

test('shared Favorites keep each Space’s own selection through the menu, dock and sidebar swipe', async ({
  desktop: d,
}) => {
  const tiles = await favorite(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const title = p.locator('.space-name').first()
  await d.guest("document.querySelector('input').value = 'Personal draft'")
  const personal = (await d.snapshot()).spaces[0].activeId!
  const current = p.locator('.favorite.current')
  await applicationAction(d, 'space:2')
  await expect(title).toHaveText('Work')
  await expect(tiles).toHaveCount(1)
  await expect(current).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].activeId).toBeNull()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await command(d, 'favorite')
  await expect(tiles).toHaveCount(2)
  const work = (await d.snapshot()).spaces[1].activeId!
  expect(work).not.toEqual(personal)
  await expect(current).toHaveAttribute('data-item', work)
  const check = async (id: string) => {
    await expect(current).toHaveAttribute('data-item', id)
    if (id === personal) {
      await d.ready('Hotel de Russie')
      expect(await d.guest("document.querySelector('input').value")).toBe('Personal draft')
    } else await d.ready('A postcard from Rome')
    const after = await d.snapshot()
    expect(after.spaces.map((s) => s.activeId)).toEqual([personal, work])
    expect(after.profiles[0].favorites).toHaveLength(2)
  }
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await check(personal)
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.webContents.send('arc:notice:swipe', { x: 40, y: 165, direction: 'left' }))
  await win.dispose()
  await check(work)
  await applicationAction(d, 'space:1')
  await check(personal)
})

test('a shared split Favorite remembers the active pane in each Space through quit', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await command(d, 'favorite')
  const tiles = d.page.locator('.favorite.split .favorite-panes button')
  const focused = () => d.page.locator('.favorite.split .favorite-panes button[aria-pressed=true]')
  await expect(tiles).toHaveCount(2)
  await expect(focused()).toHaveAccessibleName('Italian Gardens')
  await applicationAction(d, 'space:2')
  await expect(d.page.locator('.space-name').first()).toHaveText('Work')
  await tiles.first().click()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value = 'Space draft'")
  await expect(focused()).toHaveAccessibleName('Hotel de Russie')
  await applicationAction(d, 'space:1')
  await d.ready('Italian Gardens')
  await expect(focused()).toHaveAccessibleName('Italian Gardens')
  await applicationAction(d, 'space:2')
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Space draft')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect(focused()).toHaveAccessibleName('Hotel de Russie')
  await applicationAction(d, 'space:1')
  await d.ready('Italian Gardens')
  await expect(focused()).toHaveAccessibleName('Italian Gardens')
  await applicationAction(d, 'space:2')
  await d.ready('Hotel de Russie')
  await expect(focused()).toHaveAccessibleName('Hotel de Russie')
})

test('changing a Space back to a Profile restores its selected Favorite without exposing it in the other Profile', async ({
  desktop: d,
}) => {
  const tiles = await favorite(d)
  const p = d.page
  const personal = (await d.snapshot()).profiles[0]
  const [id] = personal.favorites
  await d.guest(
    "document.querySelector('input').value = 'First Profile';localStorage.setItem('test','Home')",
  )
  const change = async (target: string) => {
    await command(d, 'profile')
    const dialog = p.getByRole('dialog', { name: 'Change Profile' })
    await dialog.getByRole('combobox').selectOption(target)
    await dialog.getByRole('button', { name: /Change Profile/ }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await d.snapshot()).spaces[0].profileId).toBe(target)
  }
  await command(d, 'newProfile')
  const create = p.getByRole('dialog', { name: 'New Profile' })
  await create.getByLabel('Profile name').fill('Studio')
  await create.getByRole('button', { name: /Create Profile/ }).click()
  await expect(create).toHaveCount(0)
  await expect(tiles).toHaveCount(0)
  await expect(p.locator('.page-frame.active webview')).toHaveCount(0)
  const studio = (await d.snapshot()).profiles[1]
  expect(studio.favorites).toEqual([])
  await change(personal.id)
  await expect(tiles).toHaveClass(/current/)
  await expect(tiles).toHaveAttribute('data-item', id)
  expect((await d.snapshot()).spaces[0].activeId).toBe(id)
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('First Profile')
  expect(await d.guest("localStorage.getItem('test')")).toBe('Home')
  await change(studio.id)
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await d.guest("localStorage.getItem('test')")).toBeNull()
  const other = (await d.snapshot()).spaces[0].activeId
  await change(personal.id)
  await expect(tiles).not.toHaveClass(/current/)
  expect((await d.snapshot()).spaces[0].activeId).toBe(other)
  expect((await d.snapshot()).profiles[0].favorites).toEqual([id])
})

test('closing a quiet Favorite keeps it live, while Close Tab in its own menu unloads it even in the background', async ({
  desktop: d,
}) => {
  const tile = await favorite(d)
  await d.guest("document.querySelector('input').value='Unfinished'; window.held=true")
  await d.guestKey('W', [primary])
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  expect(await d.guest('window.held', hidden)).toBe(true)
  await tile.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Unfinished')
  await d.guestKey('W', [primary])
  await expect(tile).not.toHaveClass(/current/)
  await pick(d, tile, ['Close Tab'])
  await expect(d.page.locator('webview')).toHaveCount(0)
  await tile.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('!!window.held')).toBe(false)
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('closing a Favorite that has navigated away reloads its home page while it is hidden', async ({
  desktop: d,
}) => {
  const tile = await favorite(d)
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await expect(tile).not.toHaveClass(/current/)
  await expect.poll(() => d.guest('document.title', hidden)).toBe('Hotel de Russie')
  await d.guest('window.returned=true', hidden)
  await tile.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.returned')).toBe(true)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})

test('closing an audible Favorite releases its page, then reopening starts from the saved address', async ({
  desktop: d,
}) => {
  const tile = await favorite(d, d.url + 'music', 'Night Train')
  await d.guest("window.held=true;document.querySelector('audio').play().then(()=>true)")
  await expect(tile.locator('.fav-sound')).toHaveCount(1)
  await d.guestKey('W', [primary])
  await expect(d.page.locator('webview')).toHaveCount(0)
  await expect(d.page.locator('.mini-player')).toHaveCount(0)
  await tile.click()
  await d.ready('Night Train')
  expect(await d.guest("document.querySelector('audio').paused && !window.held")).toBe(true)
})

test('Command-click on a Favorite separates the running page into Today, both away and at home', async ({
  desktop: d,
}) => {
  const tile = await favorite(d)
  const rows = d.page.locator('.today .side-row.tab')
  const before = (await d.snapshot()).profiles[0].favorites[0]
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  for (let i = 1; i <= 2; i++) {
    await d.guest('window.held=' + i)
    await tile.click({ modifiers: [mod] })
    await expect(rows).toHaveCount(i)
    await expect(tile).toHaveClass(/current/)
    await d.ready('Hotel de Russie')
    expect(await d.guest('!!window.held')).toBe(false)
    await rows.first().click()
    await d.ready(i === 1 ? 'Italian Gardens' : 'Hotel de Russie')
    expect(await d.guest('window.held')).toBe(i)
    await tile.click()
    await d.ready('Hotel de Russie')
  }
  expect((await d.snapshot()).profiles[0].favorites).toEqual([before])
  await expect(rows.nth(1)).toContainText('Italian Gardens')
})

test('repeated Close on Favorites walks only the live pages shown since opening this window', async ({
  desktop: d,
}) => {
  await favorite(d)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await command(d, 'favorite')
  await d.open(d.url + 'filters')
  await d.ready('Filter test')
  await command(d, 'favorite')
  await expect(d.page.locator('.favorite')).toHaveCount(3)
  await d.guestKey('W', [primary])
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await d.guestKey('W', [primary])
  await expect(d.page.locator('.empty-page')).toBeVisible()
  await expect(d.page.locator('.favorite.current')).toHaveCount(0)
  await expect(d.page.locator('.favorite')).toHaveCount(3)
  await expect(d.page.locator('webview')).toHaveCount(1)
})

test('lifting a Favorite past the window opens a separate copy and keeps the original page and draft', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const source = d.page
  await command(d, 'favorite')
  const tile = source.locator('.favorite')
  await expect(tile).toHaveCount(1)
  await d.guest('document.querySelector("input").value = "Original draft"')
  const [id] = (await d.snapshot()).profiles[0].favorites
  const box = (await tile.boundingBox())!
  await drag(d, tile, 100, box.y + box.height + 35)
  await source.mouse.move(-42, box.y + box.height + 60, { steps: 10 })
  const opened = d.app.waitForEvent('window', { timeout: 8000 })
  await source.mouse.up()
  const target = await opened
  await expect(target.locator('.blank-header')).toContainText('This Window')
  await expect(tile).toHaveAttribute('data-item', id)
  const data = await d.snapshot()
  expect(data.profiles[0].favorites).toEqual([id])
  expect(data.spaces[0].today).toEqual([])
  expect(await d.guest('document.querySelector("input").value')).toBe('Original draft')
  d.page = target
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  const copy = await d.snapshot()
  expect(copy.spaces[0].today).toHaveLength(1)
  expect(copy.spaces[0].activeId).not.toBe(id)
  expect(copy.spaces[0].profileId).toBe(data.spaces[0].profileId)
  expect(copy.profiles[0].favorites).toEqual([])
})
test('double-clicking a Favorite keeps home and its Peek intact but returns from a detour', async ({
  desktop: d,
}) => {
  const tile = await favorite(d)
  const peek = d.page.locator('.page-frame.visible.peek')
  await d.guest("window.homeState='live'")
  await tile.dblclick()
  expect(await d.guest('window.homeState')).toBe('live')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await d.guest("window.peekState='live'")
  await tile.dblclick()
  await expect(peek).toBeVisible()
  expect(await d.guest('window.peekState')).toBe('live')
  await d.page.getByLabel('Close Peek', { exact: true }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.homeState')).toBe('live')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await tile.click()
  expect(await d.guest('location.href')).toBe(d.url + 'next')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(peek).toBeVisible()
  await tile.dblclick()
  await expect(peek).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await expect(tile).toHaveClass(/current/)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(0)
})

test('double-clicking a split Favorite returns only the chosen pane to its saved page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await drag(d, d.page.locator('.side-row.split-tab'), 100, 105)
  await expect(d.page.locator('.empty-favorites.receiving')).toBeVisible()
  await d.page.mouse.up()
  const panes = d.page.locator('.favorite-panes button')
  await expect(panes).toHaveCount(2)
  await d.guest("location.assign('/second')")
  await d.ready('A postcard from Rome')
  await d.guest("window.draft = 'keep this'")
  await panes.first().click()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await panes.last().click()
  await d.ready('A postcard from Rome')
  await panes.first().dblclick()
  await d.ready('Hotel de Russie')
  await panes.last().click()
  await d.ready('A postcard from Rome')
  expect(await d.guest('window.draft')).toBe('keep this')
  await panes.last().dblclick()
  await d.ready('Italian Gardens')
})

test('a blank Favorite opens alongside a new page and survives a restart without the old document', async ({
  desktop: d,
}) => {
  const blank = async () => {
    await expect.poll(() => d.guest('location.href').catch(() => '')).toBe('about:blank')
    await d.readyForPageInput()
  }
  await d.skip()
  await d.open('about:blank')
  await blank()
  await d.guest("document.body.textContent='unsaved'")
  await command(d, 'favorite')
  const tile = () => d.page.locator('.favorite')
  await expect(tile()).toHaveClass(/current/)
  const id = (await d.snapshot()).profiles[0].favorites[0]
  await d.guestKey('T', [primary])
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.today .side-row.current')).toContainText('Hotel de Russie')
  await expect(tile()).not.toHaveClass(/current/)
  await tile().click()
  await blank()
  expect(await d.guest('document.body.textContent')).toBe('unsaved')
  await d.restart()
  await expect(tile()).toHaveClass(/current/)
  await blank()
  expect(await d.guest('document.body.textContent')).toBe('')
  const data = await d.snapshot()
  expect(data.profiles[0].favorites).toEqual([id])
  const tab = data.items[id]
  expect(tab.kind === 'tab' && tab.pages[0].home?.url).toBe('about:blank')
  expect(data.spaces[0].today).toHaveLength(1)
})

test('entering about:blank over a saved web page leaves the Favorite in place', async ({
  desktop: d,
}) => {
  const tile = await favorite(d)
  const before = (await d.snapshot()).profiles[0].favorites[0]
  await d.guest("document.querySelector('input').value = 'Unfinished'")
  await d.guestKey('L', [primary])
  const field = d.page.locator('.command').getByRole('combobox', { name: 'Developer URL' })
  await field.fill('about:blank')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect.poll(() => d.guest('location.href').catch(() => '')).toBe('about:blank')
  await expect(d.page.locator('.today .side-row.current')).toContainText('about:blank')
  await expect(tile).not.toHaveClass(/current/)
  await tile.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Unfinished')
  expect((await d.snapshot()).profiles[0].favorites).toEqual([before])
})
