import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod } from './browser'

test('closed folder opens at its row, preserves keyboard choice under the pointer and searches in place', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const card = p.getByRole('dialog', { name: 'Preview Folder' })
  const field = card.getByRole('combobox', { name: 'Search folder' })
  await folder.hover()
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('placeholder', 'Search Arc Basics…')
  await d.snap(info.outputPath('folder-preview.png'))
  const box = (await folder.boundingBox())!
  const preview = await card.boundingBox()
  expect(preview).toMatchObject({
    x: 232,
    y: Math.round(box.y + box.height / 2 - 71.5),
    width: 240,
    height: 143,
  })
  const tabs = card.getByRole('option')
  await expect(tabs).toHaveCount(2)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.press('ArrowDown')
  await tabs.first().hover()
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.type('Brazil')
  await expect(card).toContainText('No tabs matching that search')
  expect(await card.boundingBox()).toEqual(preview)
  await p.keyboard.press(mod + '+a')
  await p.keyboard.type('shortcuts')
  await expect(tabs).toHaveCount(1)
  await p.keyboard.press('Enter')
  await expect(card).toHaveCount(0)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await expect(p.locator('.side-row.current')).toContainText('Essential Shortcuts')
  await folder.hover()
  await expect(field).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await expect(field).not.toBeAttached()
  await folder.getByLabel('Preview Folder').click()
  await expect(field).toBeFocused()
  await p.keyboard.press('Escape')
  await folder.click()
  await p.mouse.move(737, 430)
  await folder.hover()
  await expect(field).toBeVisible()
  await p.mouse.move(737, 430)
  await expect(card).toHaveCount(0)
})

test('Recent Pages looks up a Favorite by Profile and service without starting the website', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const path = join(d.profile, 'Arc Data Export.md')
  await writeFile(path, '# Design\n\n## Favorites\n- https://www.figma.com/files/recent\n')
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  await p.getByLabel('Continue', { exact: true }).click()
  await p.getByRole('button', { name: /Import Spaces/ }).click()
  await p.getByRole('button', { name: /Choose File/ }).click()
  await p.getByText('Use the first links as shared Favorites').click()
  await p.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Design')
  const profileId = (await d.snapshot()).spaces.find((s) => s.name === 'Design')!.profileId
  await p.evaluate(async (profileId) => {
    for (const [url, title] of [
      ['https://www.figma.com/design/abc/Guide', 'City guide – Figma'],
      ['https://figma.com/files/recent', 'Recent files'],
      ['https://www.figma.com/design/def/Summer', 'Summer collection – Figma'],
      ['https://notfigma.com/review', 'Unrelated item'],
    ])
      await window.arc.request('visit', { profileId, count: true, page: { url, title } })
  }, profileId)
  await p.locator('.favorite').first().hover()
  const card = p.getByRole('dialog', { name: 'Recent Figma Pages' })
  await expect(card.getByRole('option')).toHaveCount(2)
  await expect(card).toContainText('Summer collection')
  await expect(card).toContainText('City guide')
  await expect(card).not.toContainText('Unrelated item')
  await expect(card).not.toContainText('Recent files')
  await expect(p.locator('webview')).toHaveCount(0)
  await d.snap(info.outputPath('recent-files.png'))
  await p.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect(card).toHaveCount(0)
  await p.mouse.move(640, 430)
  await p.locator('.favorite').first().hover()
  await expect(card).toContainText('Recent Figma files appear here.')
  await expect(p.locator('webview')).toHaveCount(0)
})
