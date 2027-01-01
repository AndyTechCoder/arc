import { join } from 'node:path'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { createWorkspace, newProfile, newSpace, tabById } from '../../src/shared/workspace'
import { chromiumTime, createHistoryFile, garden } from '../chromiumHistory'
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
  const file = new DatabaseSync(path)
  try {
    file.exec(`
      ALTER TABLE visits ADD COLUMN incremented_omnibox_typed_score BOOLEAN DEFAULT FALSE NOT NULL;
      UPDATE visits SET incremented_omnibox_typed_score=1 WHERE id IN (1,2,5);
    `)
  } finally {
    file.close()
  }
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
  await expect(done.locator('.history-choice')).toHaveCount(0)
  await done.getByRole('button', { name: 'Done' }).click()
  expect(await search()).toMatchObject([{ url: garden, visits: 2, title: 'Orto Botanico' }])
  // A modern source can explicitly transfer typed credit through the redirect.
  expect(
    await p.evaluate(
      (id) => window.arc.request('history', { profileId: id, query: 'Rome', ranked: true }),
      profileId,
    ),
  ).toMatchObject([{ url: 'https://journals.example/rome', typedCount: 1 }])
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
  expect(result.progress.suggestedSites).toBeUndefined()
  expect(result.progress.added).toBeGreaterThan(0)
  expect(result.progress.added).toBeLessThan(24004)
  expect(result.repeated).toMatchObject({ stopped: true, added: 0 })
  expect(result.remaining.total).toBe(0)
})

function frequentSites(path: string) {
  createHistoryFile(path, 110)
  const db = new DatabaseSync(path)
  try {
    const page = db.prepare('INSERT INTO urls(url,title) VALUES(?,?)')
    const visit = db.prepare('INSERT INTO visits(url,visit_time,transition) VALUES(?,?,?)')
    const now = new Date()
    for (const host of [
      'github.com',
      'mail.google.com',
      'www.youtube.com',
      'calendar.google.com',
      'developer.apple.com',
      'www.reddit.com',
      'accounts.google.com',
    ]) {
      const row = page.run('https://' + host + '/private-page?note=hidden', 'Personal title')
      for (const day of [1, 2, 3]) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day, 12)
        visit.run(row.lastInsertRowid, chromiumTime(date.getTime()), 805306369)
      }
    }
  } finally {
    db.close()
  }
}

test('reviewing frequent sites adds sleeping Favorites and pins only to the chosen Profile in one undoable edit', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const studio = newProfile('Studio')
  data.profiles.push(studio)
  const work = data.spaces[1]
  work.profileId = studio.id
  const research = newSpace('Research', studio.id)
  data.spaces.push(research)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const path = join(d.profile, 'Studio History')
  frequentSites(path)
  const original = await readFile(path)
  await source(d, path)
  const dialog = await open(d)
  await dialog.getByRole('button', { name: 'Choose History File…' }).click()
  await dialog.getByLabel('Destination Profile').selectOption({ label: 'Studio' })
  await dialog.getByRole('button', { name: 'Import History', exact: true }).click()
  const done = p.getByRole('dialog', { name: 'History Import Result' })
  await expect(done).toContainText('Added 135 visits to Studio')
  const review = done.getByRole('button', { name: 'Choose Favorites and Pinned Tabs…' })
  await review.click()
  const plan = p.getByRole('dialog', { name: 'Choose Favorites and Pinned Tabs' })
  const pickSpace = plan.getByLabel('Destination Space')
  await expect(pickSpace.locator('option')).toHaveText(['Work', 'Research'])
  await expect(plan.getByRole('group')).toHaveCount(6)
  await expect(plan).not.toContainText(/Personal title|private-page|hidden|accounts.google/)
  const favorite = plan
    .getByRole('group', { name: 'github.com' })
    .getByRole('button', { name: 'Favorite' })
  const mail = plan.getByRole('group', { name: 'mail.google.com' })
  await favorite.click()
  await plan.getByRole('button', { name: 'Back' }).click()
  expect((await d.snapshot()).profiles[1].favorites).toEqual([])
  await review.click()
  await expect(plan.getByRole('button', { name: 'Add to Sidebar' })).toBeDisabled()
  await pickSpace.selectOption(research.id)
  await favorite.click()
  await mail.getByRole('button', { name: 'Favorite' }).click()
  await mail.getByRole('button', { name: 'Pin', exact: true }).click()
  await expect(mail.getByRole('button', { name: 'Favorite' })).toHaveAttribute('aria-pressed', 'false')
  await expect(mail.getByRole('button', { name: 'Pin', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await p.mouse.move(20, 20)
  await p.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await d.snap(info.outputPath('history-favorites.png'))
  await plan.getByRole('button', { name: 'Add 2 Tabs' }).click()
  await expect(plan).toHaveCount(0)
  await expect.poll(async () => (await d.snapshot()).spaces[2].pinned.length).toBe(1)
  const now = await d.snapshot()
  expect(now.lastSpaceId).toBe(data.lastSpaceId)
  expect(now.profiles[0].favorites).toEqual([])
  expect(now.spaces[1].pinned).toEqual([])
  expect(tabById(now, now.profiles[1].favorites[0])).toMatchObject({
    sleeping: true,
    pages: [{ url: 'https://github.com/', title: 'GitHub' }],
  })
  expect(tabById(now, now.spaces[2].pinned[0])).toMatchObject({
    sleeping: true,
    pages: [{ url: 'https://mail.google.com/', title: 'Gmail' }],
  })
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await d.snapshot()).spaces[2].pinned).toEqual([])
  expect((await d.snapshot()).profiles[1].favorites).toEqual([])
  // History groups repeat visits to one URL on the same local date.
  const { entries } = await p.evaluate(
    (profileId) => window.arc.request('visits', { profileId }),
    studio.id,
  )
  expect(entries.reduce((count, row) => count + row.visits, 0)).toBe(135)
  expect(await readFile(path)).toEqual(original)
})

test('clearing imported history closes an open suggestion review before tabs can be added', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const path = join(d.profile, 'Frequent History')
  frequentSites(path)
  await source(d, path)
  const dialog = await open(d)
  await dialog.getByRole('button', { name: 'Choose History File…' }).click()
  await dialog.getByRole('button', { name: 'Import History', exact: true }).click()
  await d.page.getByRole('button', { name: 'Choose Favorites and Pinned Tabs…' }).click()
  const site = d.page.getByRole('group', { name: 'github.com' })
  await site.getByRole('button', { name: 'Favorite' }).click()
  await d.page.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profile,
  )
  await expect(d.page.getByRole('dialog', { name: 'History Import Result' })).toBeVisible()
  await expect(d.page.locator('.history-choice')).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].favorites).toEqual([])
})
test('History import includes the remaining links in the progress bar after it checks the last visit', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const path = join(d.profile, 'Links between visits')
  createHistoryFile(path, 8192)
  const file = new DatabaseSync(path)
  try {
    file.exec(`
      ALTER TABLE visits ADD COLUMN from_visit INTEGER;
      UPDATE visits SET from_visit=6 WHERE id>13;`)
  } finally {
    file.close()
  }
  const dialog = await open(d)
  await source(d, path)
  await dialog.getByRole('button', { name: 'Choose History File…' }).click()
  await expect(dialog.getByText('8,196 visits to 2 pages')).toBeVisible()
  const samples = d.page.evaluate(
    () =>
      new Promise<{ value: number; max: number; description: string | null }>((resolve) => {
        const capture = new MutationObserver(() => {
          const bar = document.querySelector<HTMLProgressElement>(
            'progress[aria-label="History import"]',
          )
          if (!bar || bar.value < 8196) return
          capture.disconnect()
          resolve({ value: bar.value, max: bar.max, description: bar.getAttribute('aria-valuetext') })
        })
        capture.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['value'],
        })
      }),
  )
  await dialog.getByRole('button', { name: 'Import History', exact: true }).click()
  const bar = await samples
  expect(bar.max).toBe(16388)
  expect(bar.value).toBeGreaterThanOrEqual(8196)
  expect(bar.value).toBeLessThan(bar.max)
  expect(bar.description).toContain('of 8,192 links between visits')
  // The mutation is visible to the DOM before Chromium paints the bar.
  await d.page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await d.snap(info.outputPath('history-import-connections.png'))
  await expect(d.page.getByRole('dialog', { name: 'History Import Result' })).toContainText(
    'Added 8,196 visits',
    { timeout: 30000 },
  )
})
