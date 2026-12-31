import { test, expect, type Desktop, primary, mod } from './browser'
import { addStudioProfile } from './studio'
import { tabById } from '../../src/shared/workspace'

async function articleCommand(d: Desktop, title = 'Reading List', guest = false) {
  if (guest) await d.guestKey('T', [primary])
  else await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').fill(title)
  const row = d.page.locator('.result').filter({ hasText: title })
  await row.first().click()
  await expect(d.page.locator('.command')).toHaveCount(0)
}

test('Reading List follows the current web tab, opens saved links and supports the keyboard', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const side = p.getByRole('complementary', { name: 'Reading List side panel' })
  await articleCommand(d)
  const add = side.getByRole('button', { name: 'Add current tab' })
  await expect(side.getByText("You'll find your reading list here")).toBeVisible()
  await expect(add).toBeDisabled()
  await d.snap(info.outputPath('reading-empty.png'))
  await d.open()
  await d.ready('Hotel de Russie')
  await expect(add).toBeEnabled()
  await add.click()
  const mark = side.getByRole('button', { name: 'Mark current tab as read' })
  await expect(mark).toBeEnabled()
  await mark.click()
  await expect(side.getByText('Hotel de Russie')).toHaveCount(0)
  await expect(add).toBeEnabled()
  await side.getByRole('button', { name: "Expand Pages you've read" }).click()
  const hotel = side.getByRole('button', { name: 'Hotel de Russie' })
  await expect(hotel).toBeVisible()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await articleCommand(d, 'Add to Reading List', true)
  const garden = side.getByRole('button', { name: 'Italian Gardens' })
  await expect(garden).toBeVisible()
  await expect(mark).toBeVisible()
  await expect(side.getByRole('listitem')).toHaveCount(2)
  await garden.hover()
  await expect(side.getByRole('button', { name: 'Mark as read', exact: true })).toBeVisible()
  await expect(garden).toHaveCSS('height', '48px')
  await expect(side.locator('.reading-group-heading').first()).toHaveCSS('height', '36px')
  await expect(p.getByText('Added to Reading List')).toHaveCount(0)
  await d.snap(info.outputPath('reading-open.png'))
  await p.evaluate(() => window.arc.request('command', { id: 'dark' }))
  await expect(side.locator('.reading-panel')).toHaveCSS('background-color', 'rgb(40, 40, 40)')
  await hotel.hover()
  await d.snap(info.outputPath('reading-dark.png'))
  await garden.focus()
  await garden.press('ArrowDown')
  await expect(hotel).toBeFocused()
  await hotel.press('ArrowRight')
  const unread = side.getByRole('button', { name: 'Mark as unread' })
  await expect(unread).toBeFocused()
  await unread.press('Enter')
  await expect(side.getByRole('heading', { name: "Pages you've read" })).toHaveCount(0)
  await hotel.click()
  await d.ready('Hotel de Russie')
  await expect(mark).toBeEnabled()
  await garden.hover()
  await garden.locator('..').getByRole('button', { name: 'Delete' }).click()
  await expect(garden).toHaveCount(0)
  await side.getByRole('button', { name: 'Close side panel' }).click()
  await expect(side).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})

test('Reading List pages across a long list and never exposes saved URLs to another Profile', async ({
  desktop: d,
}) => {
  test.setTimeout(60_000)
  await d.skip()
  await addStudioProfile(d)
  const initial = await d.snapshot()
  const id = initial.spaces[0].profileId
  await d.page.evaluate(
    async ({ profileId, url }) => {
      for (let i = 0; i < 203; i++) {
        await window.arc.request('readingList', {
          profileId,
          op: { kind: 'save', url: url + 'article/' + i, title: 'Article ' + i },
        })
      }
    },
    { profileId: id, url: d.url },
  )
  await articleCommand(d)
  const side = d.page.locator('.reading-panel')
  const items = side.getByRole('listitem')
  await expect(items.first()).toHaveAttribute('aria-setsize', '203')
  expect(await items.count()).toBeLessThan(42)
  // A later batch must not take focus back from another control.
  await items
    .first()
    .locator('.reading-open')
    .evaluate((node) => {
      node.focus()
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      document.querySelector<HTMLButtonElement>('.reading-group-heading button')!.focus({
        preventScroll: true,
      })
    })
  await expect(side.locator('[aria-posinset="203"] .reading-open')).toBeVisible()
  await expect(side.getByRole('button', { name: 'Collapse Unread' })).toBeFocused()
  await side.locator('[aria-posinset="203"] .reading-open').press('Home')
  await expect(side.locator('[aria-posinset="1"] .reading-open')).toBeFocused()
  await items.first().getByRole('button').first().press('End')
  await expect(side.locator('[aria-posinset="203"] .reading-open')).toBeFocused()
  await d.page.keyboard.press('Home')
  await expect(side.locator('[aria-posinset="1"] .reading-open')).toBeFocused()
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await expect(side).toHaveCount(0)
  expect(
    await d.page.evaluate(async (profileId) => {
      try {
        await window.arc.request('readingList', {
          profileId,
          op: { kind: 'page', offset: 0, hasBeenRead: false },
        })
        return false
      } catch {
        return true
      }
    }, id),
  ).toBe(true)
  await articleCommand(d)
  await expect(side.getByText("You'll find your reading list here")).toBeVisible()
  await expect(items).toHaveCount(0)
})

test('Reading List keeps the keyboard on the same control after updating the middle of a list', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const p = d.page
  await p.evaluate(
    async ({ profileId, url }) => {
      for (let i = 0; i < 6; i++)
        await window.arc.request('readingList', {
          profileId,
          op: { kind: 'save', url: url + 'article/' + i, title: 'Article ' + i },
        })
    },
    { profileId, url: d.url },
  )
  await articleCommand(d)
  const panel = p.locator('.reading-panel')
  const rows = panel.getByRole('list', { name: 'Unread' }).getByRole('listitem')
  await expect(rows).toHaveCount(6)
  const next = await rows.nth(2).locator('.reading-meta > bdi').innerText()
  await rows.first().locator('.reading-open').focus()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowRight')
  const status = rows.nth(1).getByRole('button', { name: 'Mark as read' })
  await expect(status).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1).locator('.reading-meta > bdi')).toHaveText(next)
  await expect(status).toBeFocused()
  await p.keyboard.press('ArrowRight')
  const del = rows.nth(1).getByRole('button', { name: 'Delete' })
  await expect(del).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(rows).toHaveCount(4)
  await expect(del).toBeFocused()
  await p.keyboard.press('ArrowDown')
  await expect(rows.nth(2).locator('.reading-open')).toBeFocused()
  await panel.getByRole('button', { name: "Expand Pages you've read" }).click()
  await rows.first().locator('.reading-open').focus()
  await p.keyboard.press('ArrowUp')
  const last = panel.getByRole('list', { name: "Pages you've read" }).getByRole('listitem')
  await expect(last.locator('.reading-open')).toBeFocused()
  await p.keyboard.press('ArrowDown')
  await expect(rows.first().locator('.reading-open')).toBeFocused()
})

test('Reading List opens one background tab or a split without replacing the active document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const space = (await d.snapshot()).spaces[0]
  await d.guest("document.querySelector('input').value = 'Keep the room'; true")
  await d.page.evaluate(
    ({ profileId, url }) =>
      window.arc.request('readingList', {
        profileId,
        op: { kind: 'save', url, title: 'Italian Gardens' },
      }),
    { profileId: space.profileId, url: d.url + 'next' },
  )
  await articleCommand(d, 'Reading List', true)
  const panel = d.page.locator('.reading-panel')
  const article = panel.getByRole('button', { name: 'Italian Gardens' })
  await article.click({ modifiers: ['Alt'] })
  await expect(panel).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toEqual(space.today)
  expect(await d.guest("document.querySelector('input')?.value")).toBe('Keep the room')
  await article.click({ button: 'middle' })
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(space.today.length + 1)
  expect((await d.snapshot()).spaces[0].activeId).toBe(space.activeId)
  await article.click({ modifiers: [mod, 'Alt'] })
  await expect
    .poll(async () => tabById(await d.snapshot(), space.activeId)?.pages.map((page) => page.url))
    .toEqual([d.url, d.url + 'next'])
  const after = await d.snapshot()
  expect(after.spaces[0].today).toHaveLength(space.today.length + 1)
  expect(tabById(after, space.activeId)?.axis).toBe('horizontal')
  await expect(
    panel.getByRole('list', { name: 'Unread' }).getByRole('button', { name: 'Italian Gardens' }),
  ).toBeVisible()
})

test('Reading List restores the selected panel side after restart and leaves other Profiles on the right', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  await d.open('arc://settings/appearance')
  await expect(d.page.locator('.web-settings:visible')).toHaveAttribute('data-route', 'appearance')
  await d.page.keyboard.press(mod + '+s')
  const search = d.page.getByRole('textbox', { name: 'Search settings' })
  await search.fill('Side panel position')
  await d.page.getByRole('button', { name: 'More Appearance settings' }).click()
  const position = d.page.getByRole('combobox', { name: 'Side panel position' })
  await position.selectOption('left')
  await d.page.keyboard.press(mod + '+s')
  await expect(d.page.locator('.app.sidebar-hidden')).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).profiles[0].sidePanelRight).toBe(false)
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = (await d.guest('innerWidth')) as number
  await articleCommand(d, 'Reading List', true)
  const p = d.page
  const side = p.getByRole('complementary', { name: 'Reading List side panel' })
  await expect(side).toHaveAttribute('data-side', 'left')
  const grip = side.getByRole('separator')
  await grip.press('Shift+ArrowLeft')
  await expect(grip).toHaveAttribute('aria-valuenow', '320')
  await expect.poll(() => d.guest('innerWidth')).toBe(before - 330)
  await side.getByRole('button', { name: 'Add current tab' }).click()
  await expect(side.getByRole('button', { name: 'Hotel de Russie' })).toBeVisible()
  await d.snap(info.outputPath('reading-left.png'))
  await p.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await expect(side).toHaveCount(0)
  await articleCommand(d)
  await expect(side).toHaveAttribute('data-side', 'right')
  await expect(side.getByText("You'll find your reading list here")).toBeVisible()
  await expect(grip).toHaveAttribute('aria-valuenow', '320')
})
