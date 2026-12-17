import { join } from 'node:path'
import { applicationAction } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

async function recovery(d: Desktop) {
  await applicationAction(d, 'restoreData')
  const modal = d.page.getByRole('dialog', { name: 'Restore Data' })
  await expect(modal).toBeVisible()
  return modal
}

test('Restore Data previews a checkpoint, restores a split after a restart and lets you undo the restore', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  const modal = await recovery(d)
  await modal.getByText('Save Backup').click()
  const manual = modal.getByRole('button', { name: /Saved Backup/ })
  await expect(manual).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.locator('.backup-preview')).toContainText('2 Spaces · 4 tabs')
  await expect(modal.locator('.backup-preview')).toContainText('5 pages')
  await expect(modal.locator('.recovered-spaces li')).toHaveCount(2)
  await modal.getByText('Cancel').click()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await recovery(d)
  await manual.click()
  await expect(modal.locator('.backup-preview')).toContainText('5 pages')
  await d.snap(info.outputPath('restore-data.png'))
  const confirm = d.page.getByRole('dialog', { name: 'Restore Sidebar?' })
  await modal.getByText('Restore…').click()
  await confirm.getByText('Cancel').press('Escape')
  await expect(modal).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  await modal.getByText('Restore…').click()
  await confirm.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await expect(modal).toHaveCount(0)
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  const restored = await recovery(d)
  await restored.getByRole('button', { name: /Before Restore/ }).click()
  await expect(restored.locator('.backup-preview')).toContainText('6 pages')
  await restored.getByText('Restore…').click()
  await d.page.locator('.backup-confirm .primary').click()
  await d.ready('Around Rome')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  await recovery(d)
  await restored.getByRole('button', { name: /Saved Backup/ }).click()
  await restored.getByRole('button', { name: 'Delete Backup' }).click()
  await d.page.locator('.backup-confirm .danger').click()
  await expect(restored).toBeVisible()
  await expect(restored.getByRole('button', { name: /Saved Backup/ })).toHaveCount(0)
  await restored.getByRole('button', { name: 'Cancel' }).click()
  await d.ready('Around Rome')
})

test('Import from File can recover one Space from a dated copy without replacing the sidebar', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const modal = await recovery(d)
  await modal.getByText('Save Backup').click()
  await expect(modal.getByRole('button', { name: /Saved Backup/ })).toBeEnabled()
  const entry = await d.page.evaluate(async () =>
    (await window.arc.request('sidebarBackups', undefined)).find((x) => x.reason === 'manual')!,
  )
  await d.app.evaluate(
    ({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    },
    join(d.profile, 'Sidebar Backups', entry.id),
  )
  await modal.getByText('Import from File…').click()
  const preview = d.page.getByRole('dialog', { name: 'Import Preview' })
  await expect(preview.locator('.import-summary-row')).toHaveCount(2)
  await preview.getByText('Work', { exact: true }).click()
  await preview.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(preview).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.name)).toEqual(['Personal', 'Work', 'Personal'])
  expect(data.spaces[0].today).toHaveLength(1)
  expect(data.spaces[2].today).toHaveLength(1)
  expect(data.spaces[0].today[0]).not.toBe(data.spaces[2].today[0])
  expect(data.items[data.spaces[2].today[0]]).toMatchObject({ sleeping: true })
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await d.ready('Hotel de Russie')
})
