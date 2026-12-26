import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { allSwitches, mixedTypes } from '../arcPreferences'
import { applicationAction } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

async function source(d: Desktop, data: Buffer) {
  const file = join(d.profile, 'company.thebrowser.Browser.plist')
  await writeFile(file, data)
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  return file
}

test('review selected Arc preferences, leave personal data out and persist only the confirmed switches', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const file = await source(d, allSwitches)
  const raw = await p.evaluate(() => window.arc.request('import', undefined))
  expect(raw?.text).toBe('')
  expect(Object.keys(raw?.preferences?.values ?? {})).toHaveLength(10)
  expect(JSON.stringify(raw)).not.toContain('Private data')
  await applicationAction(d, 'import')
  await expect(p.getByText('~/Library/Preferences/company.thebrowser.Browser.plist')).toBeVisible()
  await d.snap(info.outputPath('settings-import-help.png'))
  await p.getByRole('button', { name: /Choose File/ }).click()
  const review = p.getByRole('dialog', { name: 'Import Settings' })
  const pick = (name: RegExp) => review.getByRole('checkbox', { name })
  await expect(review.getByRole('checkbox')).toHaveCount(10)
  await expect(pick(/Automatically enable new Max features/)).not.toBeChecked()
  await expect(pick(/Little Arc shortcut/)).not.toBeChecked()
  await expect(pick(/Tidy Downloads/)).not.toBeChecked()
  await expect(pick(/Instant Links/)).not.toBeChecked()
  await expect(pick(/Tidy Tab Titles/)).not.toBeChecked()
  await expect(pick(/5-Second Previews/)).not.toBeChecked()
  await expect(pick(/Shift-click/)).toBeChecked()
  await d.snap(info.outputPath('settings-import-review.png'))
  await pick(/Shift-click/).click()
  await pick(/Tidy Tab Titles/).click()
  expect((await d.snapshot()).settings).toMatchObject({ peek: true, tidyTabs: false, tidyTitles: false })
  expect(await readFile(file)).toEqual(allSwitches)
  await writeFile(file, mixedTypes)
  await review.getByRole('button', { name: 'Import 4 Settings' }).click()
  await expect(review).toHaveCount(0)
  const applied = {
    peek: false,
    shiftPeek: true,
    optionLittle: false,
    tidyTabs: true,
    tidyTitles: true,
    tidyDownloads: false,
    hoverCards: false,
    instantLinks: false,
    globalLittle: false,
    maxAutoOptIn: false,
    autoCheckUpdates: false,
  }
  expect((await d.snapshot()).settings).toMatchObject(applied)
  await d.restart()
  expect((await d.snapshot()).settings).toMatchObject(applied)
})

test('setup can dismiss, revisit and skip ambiguous or unavailable switches without importing tabs', async ({
  desktop: d,
}) => {
  const p = d.page
  const file = await source(d, mixedTypes)
  await p.getByLabel('Continue', { exact: true }).click()
  const enter = async () => {
    await p.getByRole('button', { name: /Import Spaces/ }).click()
    await p.getByRole('button', { name: /Choose File/ }).click()
  }
  await enter()
  const review = p.getByRole('dialog', { name: 'Import Settings' })
  await expect(review.getByRole('checkbox')).toHaveCount(1)
  await expect(review.getByRole('checkbox')).not.toBeChecked()
  await expect(review.getByRole('button', { name: 'Import Settings' })).toBeDisabled()
  await review.getByRole('checkbox').click()
  await p.keyboard.press('Escape')
  await expect(review).toHaveCount(0)
  expect((await d.snapshot()).settings.shiftPeek).toBe(true)
  await writeFile(file, '<plist><dict><key>modalEnabled</key><true/></dict></plist>')
  await enter()
  await expect(review).toContainText('All supported settings in this file already match.')
  await writeFile(file, '<plist><dict><key>account</key><string>private</string></dict></plist>')
  await review.getByRole('button', { name: /Choose Another File/ }).click()
  await expect(review).toContainText('This file has no saved')
  await review.getByRole('button', { name: 'Cancel' }).click()
  await expect(p.getByRole('button', { name: 'Start Browsing' })).toBeVisible()
  expect((await d.snapshot()).spaces).toHaveLength(2)
})
