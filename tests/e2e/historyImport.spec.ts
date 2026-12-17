import { join } from 'node:path'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { createHistoryFile, garden } from '../chromiumHistory'
import { applicationAction } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'

async function source(d: Desktop, path: string) {
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: !file, filePaths: file ? [file] : [] })
  }, path)
}

async function open(d: Desktop) {
  const p = d.page
  await applicationAction(d, 'import')
  await p.getByRole('button', { name: 'Import Browsing History…' }).click()
  return p.getByRole('dialog', { name: 'Import Browsing History' })
}

test('a confirmed History file feeds the current Profile, History and the Command Bar exactly once', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const path = join(d.profile, 'History #2')
  createHistoryFile(path)
  const original = await readFile(path)
  const search = () =>
    p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'Botanico' }), profileId)
  await source(d, path)
  const dialog = await open(d)
  await d.snap(info.outputPath('history-import-start.png'))
  const choose = dialog.getByRole('button', { name: 'Choose History File…' })
  await choose.click()
  await expect(dialog.getByText('4 visits to 2 pages')).toBeVisible()
  await expect(dialog.getByLabel('Destination Profile')).toHaveValue(profileId)
  await d.snap(info.outputPath('history-import-review.png'))
  expect(await search()).toEqual([])
  expect(await readFile(path)).toEqual(original)
  expect((await readdir(d.profile)).filter((s) => s.startsWith('History #2'))).toEqual(['History #2'])
  // Moving the database after preview must not affect the selection.
  const moved = path + ' moved'
  await rename(path, moved)
  await writeFile(path, 'new contents')
  const confirm = dialog.getByRole('button', { name: 'Import History', exact: true })
  await confirm.click()
  const done = p.getByRole('dialog', { name: 'History Import Result' })
  await expect(done).toContainText('Added 4 visits to Default')
  await done.getByRole('button', { name: 'Done' }).click()
  expect(await search()).toMatchObject([{ url: garden, visits: 2, title: 'Orto Botanico' }])
  await p.keyboard.press(mod + '+y')
  const web = p.locator('.web-history')
  await expect(web.getByRole('row')).toHaveCount(3)
  await expect(web.getByText('Orto Botanico', { exact: true })).toHaveCount(2)
  await p.keyboard.press(mod + '+t')
  await p.locator('.command input').fill('botanico')
  await expect(p.getByRole('option').filter({ hasText: 'Orto Botanico' })).toHaveCount(1)
  await p.keyboard.press('Escape')
  await source(d, moved)
  await open(d)
  await choose.click()
  await confirm.click()
  await expect(done).toContainText('Already up to date')
  await expect(done).toContainText('4 visits were already in this Profile')
  await done.getByRole('button', { name: 'Done' }).click()
  await d.restart()
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'Botanico' }),
      profileId,
    ),
  ).toMatchObject([{ url: garden, visits: 2 }])
})

test('cancelling the picker, selecting an invalid file and dismissing a preview leave all Profiles unchanged', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const path = join(d.profile, 'History')
  const profileId = (await d.snapshot()).profiles[0].id
  const dialog = await open(d)
  const choose = dialog.getByRole('button', { name: 'Choose History File…' })
  await source(d, '')
  await choose.click()
  await expect(choose).toBeEnabled()
  await source(d, path)
  await writeFile(path, 'not a database')
  await choose.click()
  await expect(dialog.getByRole('alert')).toContainText('Choose the History database')
  createHistoryFile(path + '.sqlite')
  await source(d, path + '.sqlite')
  await choose.click()
  await expect(dialog.getByText('4 visits to 2 pages')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  const result = await p.evaluate(async (profileId) => {
    const ticket = crypto.randomUUID()
    await window.arc.request('chooseHistory', ticket)
    await window.arc.request('cancelHistoryImport', ticket)
    return [
      await window.arc.request('importHistory', { ticket, profileId }),
      await window.arc.request('visits', { profileId }),
    ]
  }, profileId)
  expect(result).toMatchObject([{ stopped: true, added: 0 }, { total: 0 }])
})

test('clearing a Profile mid-import stops later batches and a ticket cannot be reused', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const path = join(d.profile, 'History')
  createHistoryFile(path, 24000)
  const profileId = (await d.snapshot()).profiles[0].id
  await source(d, path)
  const result = await p.evaluate(async (profileId) => {
    const ticket = crypto.randomUUID()
    const preview = await window.arc.request('chooseHistory', ticket)
    const invalid = await window.arc.request('importHistory', { ticket, profileId: 'other' })
    let clearing: Promise<unknown> | undefined
    const off = window.arc.on('historyImportProgress', (event) => {
      if (event.ticket === ticket && !clearing)
        clearing = window.arc.request('clear', { profileId, kinds: ['history'] })
    })
    const progress = await window.arc.request('importHistory', { ticket, profileId })
    off()
    await clearing
    const repeated = await window.arc.request('importHistory', { ticket, profileId })
    return {
      preview,
      invalid,
      progress,
      repeated,
      remaining: await window.arc.request('visits', { profileId }),
    }
  }, profileId)
  expect(result.preview).toMatchObject({ visits: 24004 })
  expect(result.invalid).toMatchObject({ stopped: true, added: 0 })
  expect(result.progress.stopped).toBe(true)
  expect(result.progress.added).toBeGreaterThan(0)
  expect(result.progress.added).toBeLessThan(24004)
  expect(result.repeated).toMatchObject({ stopped: true, added: 0 })
  expect(result.remaining.total).toBe(0)
})
