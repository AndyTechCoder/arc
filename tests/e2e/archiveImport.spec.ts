import { readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { createWorkspace, changeProfile, newProfile } from '../../src/shared/workspace'
import { applicationAction } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

const key = 'EE2E1A41-0566-4BE2-8435-8AE5BED808F9'
function archived(url: string, title: string, time: number, source: unknown = { space: { _0: key } }) {
  return {
    archivedAt: time,
    reason: 'manual',
    source,
    sidebarItem: {
      id: 'never-import',
      title: null,
      data: {
        tab: { savedURL: url, savedTitle: title, script: 'ignore-script', favicon: url + '/tracker' },
      },
    },
  }
}

async function choose(d: Desktop, items: unknown[]) {
  const file = join(d.profile, 'StorableArchiveItems.json')
  await writeFile(file, JSON.stringify({ items }))
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  return file
}

async function open(d: Desktop) {
  await applicationAction(d, 'import')
  const modal = d.page.getByRole('dialog', { name: 'Import Archived Tabs' })
  await d.page.getByRole('button', { name: /Choose File/ }).click()
  await expect(modal).toBeVisible()
  return modal
}

test('review closed Arc tabs by Space and Profile before loading any website', async ({
  desktop: d,
}, info) => {
  const requests: string[] = []
  const server: Server = createServer((req, res) => {
    requests.push(req.url ?? '')
    res.setHeader('Content-Type', 'text/html')
    res.end('<title>At the museum</title><h1>Gallery</h1>')
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Local test address unavailable')
    const base = 'http://127.0.0.1:' + address.port
    const data = createWorkspace()
    data.onboarded = true
    const [personal, work] = data.spaces
    const profile = newProfile('Studio')
    data.profiles.push(profile)
    changeProfile(data, work.id, profile.id)
    personal.arcSpaceId = key.toLowerCase()
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    await d.launch()
    const p = d.page
    const museum = archived(base + '/museum', 'Museum tickets', 811000300)
    const items = [
      { ...museum, reason: 'auto' },
      museum,
      archived(base + '/notes', 'Exhibition research', 810000000, { space: { _0: 'Studio' } }),
      archived(base + '/quick', 'An afternoon in Rome', 810000004, { littleArc: {} }),
      archived('file:///tmp/private', 'Do not import', 811000000),
    ]
    const file = await choose(d, items)
    await applicationAction(d, 'import')
    await expect(p.getByText('StorableArchiveItems.json', { exact: true })).toBeVisible()
    await d.snap(info.outputPath('import-file.png'))
    await p.getByRole('button', { name: /Choose File/ }).click()
    const preview = p.getByRole('dialog', { name: 'Import Archived Tabs' })
    await expect(preview).toBeVisible()
    const groups = preview.getByRole('combobox')
    await expect(groups).toHaveCount(3)
    await expect(groups.first()).toHaveValue(personal.id)
    await expect(groups.nth(1)).toHaveValue('')
    await expect(groups.nth(2)).toHaveValue('')
    await expect(preview.getByText('1 skipped')).toBeVisible()
    await expect(preview.getByText('Museum tickets')).toBeVisible()
    await expect(preview).not.toContainText('Do not import')
    const clearEnabled = () =>
      d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('clearArchive')?.enabled)
    await expect.poll(clearEnabled).toBe(false)
    const accept = preview.getByRole('button', { name: 'Import', exact: true })
    await groups.first().selectOption('')
    await expect(accept).toBeDisabled()
    await groups.first().selectOption(personal.id)
    await groups.nth(1).selectOption(work.id)
    await expect(preview.getByRole('status')).toContainText('3 tabs selected')
    await d.snap(info.outputPath('archive-import.png'))
    await preview.getByRole('button', { name: 'Cancel' }).click()
    expect((await d.snapshot()).archive).toHaveLength(0)
    await open(d)
    await groups.nth(1).selectOption(work.id)
    // Replacing the file after preview cannot change the reviewed import.
    await writeFile(file, JSON.stringify({ items: [archived(base + '/swapped', 'Swapped', 810000000)] }))
    await accept.click()
    await expect(preview).toHaveCount(0)
    await expect(p.locator('.toast')).toContainText('Added 2 tabs to Archive')
    await expect.poll(clearEnabled).toBe(true)
    const state = await d.snapshot()
    expect(state.archive.map((a) => a.profileId)).toEqual([personal.profileId, profile.id])
    expect(state.archive.map((a) => a.reason)).toEqual(['auto', 'closed'])
    expect(state.archive.map((a) => a.tab.pages[0].url)).toEqual([base + '/museum', base + '/notes'])
    expect(state.spaces[0].activeId).toBe(personal.activeId)
    expect(JSON.stringify(state.archive)).not.toMatch(/never-import|ignore-script|tracker|swapped|quick/)
    await choose(d, items)
    await open(d)
    await groups.nth(1).selectOption(work.id)
    await accept.click()
    await expect(preview).toHaveCount(0)
    await expect(p.locator('.toast')).toContainText('No new tabs to add')
    expect((await d.snapshot()).archive).toEqual(state.archive)
    await d.restart()
    expect(JSON.parse(await readFile(join(d.profile, 'Sidebar.json'), 'utf8')).archive).toEqual(
      JSON.parse(JSON.stringify(state.archive)),
    )
    for (const profileId of [personal.profileId, profile.id]) {
      const history = await d.page.evaluate(
        (profileId) => window.arc.request('history', { profileId }),
        profileId,
      )
      expect(history.map((h) => h.url).some((url) => url.startsWith(base))).toBe(false)
    }
    await d.page.getByLabel('Library', { exact: true }).click()
    const rows = d.page.locator('.library-row')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Museum tickets')
    // A title click now previews the live site. The arrow restores in the
    // background without waking an imported address.
    await rows.hover()
    await rows.getByRole('button', { name: 'Restore Tab' }).click()
    await expect(rows).toHaveCount(0)
    const button = d.page.getByRole('button', { name: 'Tab restored to Personal. Click to view.' })
    await expect(button).toBeVisible()
    expect(requests).toEqual([])
    await button.click()
    await d.ready('At the museum')
    expect(requests[0]).toBe('/museum')
    expect(requests.some((u) => u === '/notes' || u.includes('tracker'))).toBe(false)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('archive tickets expire after cancel, replacement and confirmation and reject missing Spaces', async ({
  desktop: d,
}) => {
  await d.skip()
  const id = (await d.snapshot()).lastSpaceId
  await choose(d, [archived(d.url, 'Example', 801000000)])
  const result = await d.page.evaluate(async (id) => {
    const preview = async () => (await window.arc.request('import', undefined))!.archive!.ticket
    const accept = async (ticket: string, target: string) =>
      window.arc.request('importArchive', { ticket, targets: [target] }).catch(() => false)
    const canceled = await preview()
    await window.arc.request('cancelArchiveImport', canceled)
    const first = await accept(canceled, id)
    const old = await preview()
    const live = await preview()
    const stale = await accept(old, id)
    const missing = await accept(live, 'missing')
    const ok = await accept(live, id)
    const repeated = await accept(live, id)
    return { first, stale, missing, ok, repeated }
  }, id)
  expect(result).toEqual({
    first: false,
    stale: false,
    missing: false,
    ok: { added: 1, duplicate: 0, overflow: 0 },
    repeated: false,
  })
})

test('ambiguous Spaces require a choice, and selections survive paging and work in compact windows', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  for (const space of data.spaces) space.arcSpaceId = key.toLowerCase()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.setContentSize(722, 512))
  await win.dispose()
  const items = Array.from({ length: 20 }, (_, i) =>
    archived(d.url + '?index=' + i, 'Art and culture ' + i, 803000000 + i, {
      space: { _0: i ? 'School-' + i : key },
    }),
  )
  await choose(d, items)
  const dialog = await open(d)
  const accept = dialog.getByRole('button', { name: 'Import', exact: true })
  const first = dialog.getByRole('combobox').first()
  await expect(first).toHaveValue('')
  await expect(accept).toBeDisabled()
  await first.selectOption(data.spaces[1].id)
  await dialog.getByRole('button', { name: 'Next' }).click()
  const last = dialog.getByRole('combobox', { name: 'Destination for School-19' })
  await last.selectOption(data.spaces[0].id)
  await dialog.getByRole('button', { name: 'Previous' }).click()
  await expect(first).toHaveValue(data.spaces[1].id)
  await expect(dialog.getByRole('status')).toContainText('2 tabs selected')
  await d.snap(info.outputPath('archive-compact.png'))
  await accept.click()
  await expect(dialog).toHaveCount(0)
  const { archive } = await d.snapshot()
  expect(archive.map((a) => a.from.spaceId)).toEqual(data.spaces.map((s) => s.id))
  expect(archive.map((a) => a.tab.pages[0].url)).toEqual([d.url + '?index=19', d.url + '?index=0'])
})

test('the reviewed snapshot belongs to its regular window, even after switching focus', async ({
  desktop: d,
}) => {
  await d.skip()
  const id = (await d.snapshot()).lastSpaceId
  await choose(d, [archived(d.url, 'In the reading list', 795000000)])
  const ticket = await d.page.evaluate(
    async () => (await window.arc.request('import', undefined))!.archive!.ticket,
  )
  for (const mode of ['browser', 'incognito'] as const) {
    const next = d.app.waitForEvent('window')
    await d.page.evaluate((mode) => window.arc.request('openWindow', { mode }), mode)
    const other = await next
    await other.waitForFunction(() => !!window.arc)
    const denied = await other.evaluate(
      async ({ ticket, id }) => {
        await window.arc.request('cancelArchiveImport', ticket)
        return window.arc.request('importArchive', { ticket, targets: [id] }).then(
          () => false,
          () => true,
        )
      },
      { ticket, id },
    )
    expect(denied).toBe(true)
    if (mode === 'incognito') {
      expect(
        await other.evaluate(() =>
          window.arc.request('import', undefined).then(
            () => false,
            () => true,
          ),
        ),
      ).toBe(true)
    }
    const win = await d.app.browserWindow(other)
    await win.evaluate((w) => w.close())
    await win.dispose()
  }
  expect((await d.snapshot()).archive).toHaveLength(0)
  expect(
    await d.page.evaluate(
      ({ ticket, id }) => window.arc.request('importArchive', { ticket, targets: [id] }),
      { ticket, id },
    ),
  ).toEqual({ added: 1, duplicate: 0, overflow: 0 })
  expect((await d.snapshot()).archive).toHaveLength(1)
})

test('a cleared split is searchable by its other pane and restores the group only after review', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const address = archived(d.url + 'next', 'Orange grove', 810000001)
  const other = archived(d.url + 'elsewhere', 'Evening walk', 810000002)
  const split = {
    archivedAt: 810000003,
    reason: 'clearButton',
    source: { space: { _0: key } },
    sidebarItem: {
      id: 'archive-pair',
      title: 'Vacation plans',
      childrenIDs: ['orange', 'evening'],
      data: {
        splitView: {
          layoutOrientation: 'vertical',
          focusItemID: 'evening',
          itemWidthFactors: ['orange', 0.35],
        },
      },
    },
  }
  await choose(d, [
    { ...other, sidebarItem: { ...other.sidebarItem, id: 'evening' } },
    split,
    { ...address, sidebarItem: { ...address.sidebarItem, id: 'orange' } },
  ])
  const modal = await open(d)
  await expect(modal.getByText('1 tab · 1 split')).toBeVisible()
  await modal.getByRole('combobox').selectOption((await d.snapshot()).spaces[0].id)
  await modal.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(modal).toBeHidden()
  const rows = (await d.snapshot()).archive
  expect(rows).toHaveLength(1)
  expect(rows[0].reason).toBe('cleared')
  expect(rows[0].tab.pages[1].id).toBe(rows[0].tab.activePage)
  expect(rows[0].tab.weights[0]).toBeCloseTo(0.35)
  expect(JSON.stringify(rows)).not.toMatch(/ignore-script|tracker|never-import|archive-pair/)
  await d.restart()
  const p = d.page
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByLabel('Search Archive').fill('orange grove')
  const row = p.locator('.library-row').filter({ hasText: 'Vacation plans' })
  await expect(row).toBeVisible()
  await row.hover()
  await row.getByRole('button', { name: 'Restore Tab' }).click()
  await expect(p.locator('.page-frame.visible.split')).toHaveCount(0)
  await p.getByRole('button', { name: /Tab restored to .*Click to view/ }).click()
  await d.ready('Around Rome')
  await expect(p.locator('.page-frame.visible.split')).toHaveCount(2)
  await expect(p.locator('.split-divider.vertical')).toHaveCount(1)
  await expect.poll(() => d.guest('location.pathname')).toBe('/elsewhere')
  await d.snap(info.outputPath('restored-arc-split.png'))
  expect((await d.snapshot()).archive).toEqual([])
})
