import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab, makeFolder } from '../../src/shared/workspace'
import { test, expect, primary, mod, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function launch(d: Desktop) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const space = data.spaces[0]
  const pinned = { spaceId: space.id, zone: 'pinned' as const }
  const hotel = openTab(data, d.url, pinned, 'Hotel de Russie')
  const root = makeFolder(data, pinned, 'Launch')!
  data.items[root].icon = '🍊'
  const first = openTab(data, d.url + 'next', { ...pinned, folderId: root }, 'Italian Gardens', false)
  const nested = makeFolder(data, { ...pinned, folderId: root }, 'Research')!
  const second = openTab(
    data,
    d.url + 'postcard',
    { ...pinned, folderId: nested },
    'A postcard from Rome',
    false,
  )
  const end = makeFolder(data, pinned, 'Places')!
  first.sleeping = second.sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const row = (id: string) => p.locator('.side-row[data-item="' + id + '"]')
  const folder = row(root)
  const sheet = p.getByRole('dialog', { name: 'Delete your “Launch” folder?' })
  const accept = sheet.getByRole('button', { name: 'Delete Folder' })
  const ask = async () => {
    await pick(d, folder, ['Delete'])
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText('Deleting this folder will archive the tabs inside it.')
  }
  return { data, space, hotel, root, nested, first, second, end, folder, row, sheet, accept, ask, p }
}
test('Delete Folder and Shift Command T bring back the structure first and then a tab per press', async ({
  desktop: d,
}, info) => {
  const { space, hotel, root, nested, first, second, folder, row, sheet, accept, ask, p } =
    await launch(d)
  await ask()
  await d.snap(info.outputPath('delete-folder.png'))
  await p.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(row(first.id)).toBeVisible()
  await folder.press('Delete')
  await expect(sheet).toBeVisible()
  await accept.click()
  await expect(sheet).toHaveCount(0)
  await expect(folder).toHaveCount(0)
  const toast = p.locator('.toast')
  await expect(toast).toHaveText(
    'Folder deleted! Use ' + (process.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z') + ' to undo.',
  )
  await d.snap(info.outputPath('folder-deleted.png'))
  const entries = (await d.snapshot()).archive
  expect(entries.map((entry) => entry.tab.id)).toEqual([first.id, second.id])
  const reopen = () => d.guestKey('T', [primary, 'shift'])
  await reopen()
  await expect(folder).toBeVisible()
  await expect(row(nested)).toBeVisible()
  await expect(row(first.id)).toHaveCount(0)
  await expect(row(second.id)).toHaveCount(0)
  await expect(row(hotel.id)).toHaveClass(/current/)
  await expect(toast).toHaveCount(0)
  const tree = await d.snapshot()
  expect(tree.spaces[0].pinned).toEqual(space.pinned)
  expect(tree.items[root]).toMatchObject({ children: [nested], icon: '🍊' })
  expect(tree.items[nested]).toMatchObject({ children: [] })
  expect(tree.archive).toEqual(entries)
  await reopen()
  await d.ready('Italian Gardens')
  await expect(row(first.id)).toHaveClass(/current/)
  expect((await d.snapshot()).archive).toEqual(entries.slice(1))
  await reopen()
  await d.ready('A postcard from Rome')
  await expect(row(second.id)).toHaveClass(/current/)
  const full = await d.snapshot()
  expect(full.items[root]).toMatchObject({ children: [first.id, nested] })
  expect(full.items[nested]).toMatchObject({ children: [second.id] })
  expect(full.archive).toHaveLength(0)
})

test('Undo restores all the tabs at once, then Redo makes the empty-folder step available again', async ({
  desktop: d,
}) => {
  const { data, root, nested, first, second, folder, row, accept, ask, p } = await launch(d)
  await row(nested).click()
  await expect(row(nested)).toHaveAttribute('aria-expanded', 'false')
  await ask()
  await accept.click()
  await expect(folder).toHaveCount(0)
  await d.guestKey('Z', [primary])
  await expect(folder).toBeVisible()
  await expect(row(nested)).toHaveAttribute('aria-expanded', 'false')
  const snapshot = await d.snapshot()
  for (const id of [root, nested, first.id, second.id])
    expect(snapshot.items[id]).toEqual(data.items[id])
  expect(snapshot.archive).toHaveLength(0)
  await d.guestKey('Z', [primary, 'shift'])
  await expect(folder).toHaveCount(0)
  await d.guestKey('T', [primary, 'shift'])
  await expect(folder).toBeVisible()
  await expect(row(nested)).toHaveAttribute('aria-expanded', 'false')
  expect((await d.snapshot()).archive).toHaveLength(2)
  expect(await p.locator('.side-row.current').textContent()).toContain('Hotel')
})

test('a site can veto Delete Folder and no stale restore record is kept', async ({ desktop: d }) => {
  const { folder, first, row, ask, accept, sheet, p } = await launch(d)
  await row(first.id).click()
  await d.ready('Italian Gardens')
  await d.guestClick('input')
  await d.guest(
    "window.onbeforeunload = () => 'draft'; document.querySelector('input').value='Not saved';true",
  )
  await d.app.evaluate(({ dialog }) => {
    const original = dialog.showMessageBoxSync
    dialog.showMessageBoxSync = () => {
      dialog.showMessageBoxSync = original
      return 0
    }
  })
  try {
    await ask()
    await accept.click()
    await expect(folder).toBeVisible()
    if (await sheet.isVisible()) await p.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    expect(await d.guest("document.querySelector('input').value")).toBe('Not saved')
    await p.keyboard.press(mod + '+Shift+t')
    await expect(p.locator('.toast')).toHaveText('No recently archived tabs.')
    expect((await d.snapshot()).archive).toHaveLength(0)
  } finally {
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    await d.guest('window.onbeforeunload=null;true').catch(() => {})
  }
})

test('Undo and Redo stay with a webpage editor or a web app which claims the keystroke', async ({
  desktop: d,
}) => {
  const { ask, accept, folder } = await launch(d)
  await ask()
  await accept.click()
  await expect(folder).toHaveCount(0)
  await d.guestClick('input')
  const text = () => d.guest("document.querySelector('input').value")
  const original = await text()
  await d.guest(
    "document.querySelector('input').select();document.execCommand('insertText',false,'Write a note')",
  )
  await d.guestKey('Z', [primary])
  await expect.poll(text).toBe(original)
  await d.guestKey('Z', [primary, 'shift'])
  await expect.poll(text).toBe('Write a note')
  await d.guest(
    "document.querySelector('input').blur();window.consumed=0;window.addEventListener('keydown', function consume(e){if(e.code==='KeyZ'){e.preventDefault();e.stopImmediatePropagation();window.consumed++;window.removeEventListener('keydown',consume)} });true",
  )
  await d.guestKey('Z', [primary])
  await expect.poll(() => d.guest('window.consumed')).toBe(1)
  await expect(folder).toHaveCount(0)
  expect(await text()).toBe('Write a note')
  expect((await d.snapshot()).archive).toHaveLength(2)
  await d.guestKey('Z', [primary])
  await expect
    .poll(async () => ({
      value: await text(),
      active: await d.guest('document.activeElement.tagName'),
      visible: await folder.isVisible(),
    }))
    .toEqual({ value: 'Write a note', active: 'BODY', visible: true })
})

test('closed folders retain listed pins through Quit but a fresh window forgets the previous list', async ({
  desktop: d,
}) => {
  const { hotel, root, first, folder, row } = await launch(d)
  const pin = (id: string) => d.page.locator('.side-row[data-item="' + id + '"]')
  await row(first.id).click()
  await d.ready('Italian Gardens')
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await row(hotel.id).click()
  await d.ready('Hotel de Russie')
  await expect(row(first.id)).toBeVisible()
  await d.shutdown()
  await d.launch()
  await d.ready('Hotel de Russie')
  await expect(pin(root)).toHaveAttribute('aria-expanded', 'false')
  await expect(pin(first.id)).toBeVisible()

  // Keep the application alive while the last browser window closes.
  const settings = d.app.waitForEvent('window')
  await d.guestKey(',', [primary])
  await expect((await settings).locator('.settings-window')).toBeVisible()
  const win = await d.app.browserWindow(d.page)
  const closed = d.page.waitForEvent('close')
  await win.evaluate((w) => w.close())
  await closed
  await win.dispose()
  const opened = d.app.waitForEvent('window')
  await d.app.evaluate(({ app }) => {
    app.emit('activate', { preventDefault() {} }, false)
  })
  d.page = await opened
  await d.ready('Hotel de Russie')
  await expect(pin(root)).toHaveAttribute('aria-expanded', 'false')
  await expect(pin(first.id)).toHaveCount(0)
  await pin(root).click()
  await expect(pin(first.id)).toBeVisible()
})

test('hovering a closed folder preserves another folder rename until Return, Escape or a page click', async ({
  desktop: d,
}) => {
  const { folder, row, end, p } = await launch(d)
  if ((await folder.getAttribute('aria-expanded')) === 'true') await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  const target = row(end)
  const field = p.getByLabel('Folder name', { exact: true })
  const card = p.getByRole('dialog', { name: 'Preview Folder' })
  const hold = async () => {
    await expect(field).toBeFocused()
    await folder.hover()
    await p.waitForTimeout(510)
    await expect(card).toHaveCount(0)
    await expect(field).toBeFocused()
  }
  await pick(d, target, ['Rename…'])
  await hold()
  await p.keyboard.type('Destinations')
  await p.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(target).toHaveAttribute('aria-label', 'Places')
  await target.dblclick()
  await hold()
  await p.keyboard.type('Rome')
  await p.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(target).toHaveAttribute('aria-label', 'Rome')
  await pick(d, target, ['Rename…'])
  await field.fill('Villas')
  await d.guestClick('input')
  await expect(field).toHaveCount(0)
  await expect(target).toHaveAttribute('aria-label', 'Villas')
  // Once editing ends the ordinary folder hover must work again.
  await p.mouse.move(388, 526)
  await folder.hover()
  await expect(card.getByRole('combobox', { name: 'Search folder' })).toBeFocused()
})
