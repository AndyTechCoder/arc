import { test, expect, type Desktop, primary, mod } from './browser'
import { addStudioProfile } from './studio'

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
