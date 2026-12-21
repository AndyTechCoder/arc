import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { combine, createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { test, expect, mod, primary } from './browser'

test('Command Bar finds an inactive Split View pane in another Space and keeps both guests live', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const [first, work] = data.spaces
  const folder = newFolder('Rome')
  folder.open = false
  data.items[folder.id] = folder
  work.pinned.push(folder.id)
  const pos = { zone: 'pinned' as const, spaceId: work.id, folderId: folder.id }
  const split = openTab(data, d.url, pos, 'Hotel de Russie')
  const other = openTab(data, d.url + 'next', pos, 'Italian Gardens')
  expect(
    combine(data, split.id, other.id, 'horizontal', false, work.id, {
      kind: 'insert',
      index: 1,
      surface: 'row',
    }),
  ).toBe(true)
  split.name = 'Holiday'
  split.sleeping = true
  work.activeId = null
  data.lastSpaceId = first.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const bar = p.locator('.command input')
  const row = p.locator('.result.selected')
  await p.keyboard.press(mod + '+t')
  await bar.fill('Hotel de Russie')
  await expect(row).toContainText('Switch to Split View')
  await expect(row).toContainText('Work')
  await d.snap(info.outputPath('switch-to-split.png'))
  await bar.press('Enter')
  await d.ready('Hotel de Russie')
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await expect(p.locator('.side-row.current')).toContainText('Holiday')
  await expect(p.locator('.side-row[data-item="' + folder.id + '"]')).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await d.guest('document.querySelector("input").value="Via Veneto"')
  await d.guestKey('T', [primary])
  await bar.fill('Italian Gardens')
  await expect(row).toContainText('Switch to Split View')
  await row.click()
  await d.ready('Italian Gardens')
  await d.guestKey('T', [primary])
  await bar.fill(d.url)
  await expect(row).toContainText('Switch to Split View')
  await bar.press('Enter')
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Via Veneto')
  expect((await d.snapshot()).spaces[1].today).toHaveLength(0)
})
