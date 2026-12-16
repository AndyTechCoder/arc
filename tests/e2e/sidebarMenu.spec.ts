import { expect, test, primary, mod } from './browser'
import { pick } from './nativeMenu'
import { activePage, tabById } from '../../src/shared/workspace'

test('Edit Pinned URL remembers a redirect, leaves a draft alone and lets the user re-pin the destination', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  const pinned = p.locator('.side-row.tab.current')
  await expect(p.locator('.today .side-row.tab')).toHaveCount(0)
  const id = (await pinned.getAttribute('data-item'))!
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='Things to see'")
  await pick(d, pinned, ['Edit Pinned Page', 'Edit…'])
  const input = p.getByRole('textbox', { name: 'Pinned URL' })
  await expect(input).toBeFocused()
  await expect(input).toHaveValue(d.url)
  await input.fill('javascript:alert(1)')
  await expect(p.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await input.fill(d.url + 'redirect')
  await d.snap(info.outputPath('edit-pinned-url.png'))
  await input.press('Enter')
  await expect(input).toHaveCount(0)
  const pin = async () => activePage(tabById(await d.snapshot(), id)!)
  await expect.poll(pin).toMatchObject({ home: { url: d.url + 'redirect' }, url: d.url + 'next' })
  expect(await d.guest("document.querySelector('input').value")).toBe('Things to see')
  await pinned.locator('.row-icon').click()
  await expect
    .poll(() => d.guest("document.querySelector('input').value").catch(() => null))
    .toBe('Testing')
  await d.ready('Italian Gardens')
  expect(await pin()).toMatchObject({ home: { url: d.url + 'redirect' }, url: d.url + 'next' })
  await pick(d, pinned, ['Edit Pinned Page', 'Replace Pinned URL with Current'])
  await expect.poll(pin).toMatchObject({ home: { url: d.url + 'next' } })
  await pick(d, pinned, ['Remove Pin'])
  await expect(p.locator('[data-item="' + id + '"]')).toHaveCount(0)
  expect((await d.snapshot()).archive[0].tab.id).toBe(id)
})

test('a selected range can be archived above or below, and the remainder can become a folder or a Space', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  for (const page of ['', 'next', 'elsewhere', 'postcard']) await d.open(d.url + page)
  await d.ready('A postcard from Rome')
  const today = p.locator('.today .side-row.tab')
  await expect(today).toHaveCount(4)
  await pick(d, today.nth(1), ['Archive Tabs Above'], true)
  await expect(today).toHaveCount(3)
  await pick(d, today.nth(1), ['Archive Tabs Below'])
  await expect(today).toHaveCount(2)
  await today.first().click()
  await today.last().click({ modifiers: [mod] })
  await pick(d, today.first(), ['New Folder with 2 Items'])
  const field = p.getByRole('textbox', { name: 'Folder name' })
  await field.fill('Rome')
  await field.press('Enter')
  await expect(today).toHaveCount(0)
  await pick(d, p.locator('.side-row.folder').filter({ hasText: 'Rome' }), ['Turn “Rome” into Space'])
  await expect(p.getByLabel('Space name', { exact: true })).toHaveValue('Rome')
  await p.getByRole('button', { name: 'Create Space' }).click()
  await expect(p.locator('.space-name')).toHaveText('Rome')
  const data = await d.snapshot()
  expect(data.spaces.at(-1)?.pinned).toHaveLength(2)
  expect(data.archive).toHaveLength(2)
})

test('a Favorite duplicates into Today in the background, removes without archiving and can be undone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const command = (id: string) => p.evaluate((id) => window.arc.request('command', { id }), id)
  await command('favorite')
  const favorite = p.locator('.favorite')
  await expect(favorite).toHaveCount(1)
  const id = await favorite.getAttribute('data-item')
  await pick(d, favorite, ['Rename…'])
  const field = p.getByRole('textbox', { name: 'Rename Favorite' })
  await field.fill('Vacation')
  await field.press('Enter')
  await expect(favorite).toHaveAttribute('aria-label', 'Vacation')
  await pick(d, favorite, ['Duplicate'])
  await expect(p.locator('.today .side-row.tab')).toHaveCount(1)
  await expect(favorite).toHaveClass(/current/)
  await pick(d, favorite, ['Remove Favorite'])
  await expect(favorite).toHaveCount(0)
  expect((await d.snapshot()).archive).toHaveLength(0)
  await command('undo')
  await expect(favorite).toHaveAttribute('data-item', id!)
})

test('Share Split View previews only the two sites, pastes into another Space, and preserves a vertical split without opening it', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = p.locator('.side-row.split-tab')
  await expect
    .poll(async () => {
      const data = await d.snapshot()
      return tabById(data, data.spaces[0].today[0])?.pages[1]?.title
    })
    .toBe('Italian Gardens')
  await pick(d, split, ['Convert to Vertical Split View'])
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await pick(d, split, ['Share Split View…'])
  const sheet = p.getByRole('dialog', { name: 'Share Split View' })
  await sheet.locator('summary').click()
  await expect(sheet).toContainText('2 links included')
  await d.snap(info.outputPath('share-dialog.png'))
  await sheet.getByRole('button', { name: 'Copy Link to Split View' }).click()
  const value = await p.evaluate(() => window.arc.request('clipboard', {}))
  expect(value).toMatch(/^arc:\/\/share\/#/)
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.open(value)
  const shared = p.locator('.shared-page')
  await expect(shared.locator('.shared-links button')).toHaveCount(2)
  await d.snap(info.outputPath('shared-links.png'))
  await shared.getByRole('button', { name: 'Add to Sidebar' }).click()
  await expect(split).toHaveCount(1)
  const data = await d.snapshot()
  const [personal, work] = data.spaces
  const inserted = tabById(data, work.pinned[0])!
  expect(inserted).toMatchObject({ axis: 'vertical', sleeping: true })
  expect(inserted.pages.map((p) => p.url)).toEqual([d.url, d.url + 'next'])
  expect(tabById(data, personal.today[0])?.pages[0].id).not.toBe(inserted.pages[0].id)
  await split.locator('.pane-chip').first().click()
  await d.ready('Hotel de Russie')
  await pick(d, split, ['Italian Gardens', 'Archive Item'])
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url + 'next')
  await d.ready('Hotel de Russie')
})
