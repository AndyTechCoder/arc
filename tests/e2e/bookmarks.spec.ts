import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import type { Locator } from '@playwright/test'

async function show(d: Desktop, url = 'arc://bookmarks') {
  await d.open(url)
  const web = d.page.locator('.web-bookmarks')
  await expect(web.getByRole('treeitem', { name: 'Bookmarks bar' })).toBeAttached()
  return web
}
function action(web: Locator, name: string) {
  return web.getByRole('menuitem', { name, exact: true }).click()
}
async function more(web: Locator, name: string) {
  await web.getByRole('button', { name: 'More actions', exact: true }).click()
  await action(web, name)
}
async function add(web: Locator, title: string, url?: string) {
  await more(web, url ? 'Add new bookmark' : 'Add new folder')
  const box = web.getByRole('dialog')
  await box.getByLabel('Name', { exact: true }).fill(title)
  if (url) await box.getByLabel('URL').fill(url)
  await box.getByRole('button', { name: 'Save' }).click()
  await expect(web.getByRole('option', { name: title, exact: true })).toBeVisible()
}

test('Bookmarks uses the Profile tree, editable names, ordering, search, folder navigation and one-step undo', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const web = await show(d, 'chrome://bookmarks/')
  const tree = web.getByRole('tree')
  const options = web.getByRole('option')
  await expect(web.getByText('This folder is empty')).toBeVisible()
  await add(web, 'Reading')
  await add(web, 'Rome', d.url)
  await add(web, 'Gardens', d.url + 'next')
  await expect(options).toHaveCount(3)
  await expect(options.nth(1)).toHaveCSS('height', '40px')
  await expect(tree.getByRole('treeitem').first()).toHaveCSS('height', '33px')
  await expect(tree).toHaveCSS('width', '256px')
  await d.snap(info.outputPath('bookmarks.png'))
  await more(web, 'Sort by name')
  await expect(options.nth(1)).toHaveAttribute('aria-label', 'Gardens')
  await web.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(options.nth(1)).toHaveAttribute('aria-label', 'Rome')
  await options.nth(1).click({ button: 'right' })
  await action(web, 'Edit')
  const dialog = web.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('A postcard')
  await dialog.getByLabel('URL').fill('javascript:alert(1)')
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
  await dialog.getByLabel('URL').fill(d.url)
  await d.snap(info.outputPath('bookmark-editor.png'))
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(options.nth(1)).toHaveAttribute('aria-label', 'A postcard')
  await options.nth(1).click()
  await p.keyboard.press(mod + '+x')
  await tree.getByRole('treeitem', { name: 'Reading' }).click()
  await expect(options).toHaveCount(0)
  await expect(web.getByRole('listbox')).toBeFocused()
  await p.keyboard.press(mod + '+v')
  await expect(options).toHaveCount(1)
  await tree.getByRole('treeitem', { name: 'Bookmarks bar' }).click()
  await expect(options).toHaveCount(2)
  await web.getByRole('searchbox').fill('postcard')
  await expect(options).toHaveCount(1)
  await options.first().getByRole('button').click()
  await d.snap(info.outputPath('bookmark-menu.png'))
  await action(web, 'Show in folder')
  await expect(tree.getByRole('treeitem', { name: 'Reading' })).toHaveAttribute('aria-selected', 'true')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  await back.click()
  await expect(web.getByRole('searchbox')).toHaveValue('postcard')
  await expect(options).toHaveCount(1)
  await back.click()
  await expect(web.getByRole('searchbox')).toHaveValue('')
  await expect(options).toHaveCount(2)
  await options.first().click()
  await p.keyboard.press('Delete')
  await web.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(options).toHaveCount(1)
  await web.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(options).toHaveCount(2)
  await options.first().dblclick()
  await expect(options).toHaveCount(1)
  await options.first().dblclick()
  await d.ready('Hotel de Russie')
})

async function seed(d: Desktop, count: number) {
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    async ({ count, profileId, url }) => {
      const snapshot = (await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } }))
        .snapshot!
      await window.arc.request('bookmarks', {
        profileId,
        op: {
          kind: 'edit',
          revision: snapshot.revision,
          edits: Array.from({ length: count }, (_, i) => ({
            kind: 'create' as const,
            entry: {
              title: 'Saved page ' + (i + 1),
              url: url + 'fixture/' + i,
              parentId: '1',
            },
          })),
        },
      })
    },
    { count, profileId, url: d.url },
  )
  return profileId
}

test('Bookmarks keeps keyboard selection and copy order through a long folder, compact drawer and restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profileId = await seed(d, 800)
  const web = await show(d)
  const p = d.page
  const body = web.getByRole('listbox')
  const rows = web.getByRole('option')
  await expect(rows.first()).toHaveAttribute('aria-setsize', '800')
  expect(await rows.count()).toBeLessThan(80)
  await body.focus()
  await p.keyboard.press('End')
  await p.keyboard.press('Shift+ArrowUp')
  await p.keyboard.press('Shift+ArrowUp')
  await expect(web.getByText('3 selected')).toBeVisible()
  await expect(web.getByRole('option', { name: 'Saved page 798' })).toBeInViewport()
  await p.keyboard.press(mod + '+c')
  await expect(web.getByText('Items copied')).toBeVisible()
  await p.keyboard.press('Escape')
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => {
    w.setMinimumSize(640, 500)
    w.setSize(816, 608)
  })
  await web.getByRole('button', { name: 'Main menu' }).click()
  await d.snap(info.outputPath('bookmark-drawer.png'))
  await web.getByRole('treeitem', { name: 'Other bookmarks' }).click()
  await expect(body).toBeFocused()
  await p.keyboard.press(mod + '+v')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toHaveAttribute('aria-label', 'Saved page 798')
  await expect(rows.last()).toHaveAttribute('aria-label', 'Saved page 800')
  await body.focus()
  await p.keyboard.press(mod + '+a')
  await expect(web.getByText('3 selected')).toBeVisible()
  await p.keyboard.press('Backspace')
  await expect(rows).toHaveCount(0)
  await p.keyboard.press(mod + '+z')
  await expect(rows).toHaveCount(3)
  await d.restart()
  const children = await d.page.evaluate(async (profileId) => {
    const saved = await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })
    return saved.snapshot!.root.children!.map((item) => item.children?.length)
  }, profileId)
  expect(children).toEqual([800, 3, 0])
})

test('Bookmarks drag uses a real insertion gap and accepts multiple selected links on a folder', async ({
  desktop: d,
}) => {
  await d.skip()
  await seed(d, 4)
  const web = await show(d)
  const rows = web.getByRole('option')
  await rows.nth(0).dragTo(rows.nth(2), { targetPosition: { x: 30, y: 34 } })
  await expect(rows.nth(2)).toHaveAttribute('aria-label', 'Saved page 1')
  await add(web, 'Kept for later')
  await rows.first().click()
  await rows.nth(1).click({ modifiers: ['Shift'] })
  await expect(web.getByText('2 selected')).toBeVisible()
  const folder = web.getByRole('treeitem', { name: 'Kept for later' })
  await rows.nth(1).dragTo(folder)
  await expect(rows).toHaveCount(3)
  await folder.click()
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveAttribute('aria-label', 'Saved page 2')
  await expect(rows.last()).toHaveAttribute('aria-label', 'Saved page 3')
})

test('Bookmarks updates another window, invalidates undo, and never overwrites newer edits from stale dialogs', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = await seed(d, 1)
  const a = await show(d)
  await add(a, 'Reading')
  await expect(a.getByRole('button', { name: 'Undo', exact: true })).toBeVisible()
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+n')
  const second = await next
  const bar = second.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill('arc://bookmarks')
  await bar.press('Enter')
  const b = second.locator('.web-bookmarks')
  await expect(b.getByRole('option')).toHaveCount(2)
  await add(b, 'Planning')
  await expect(a.getByRole('option')).toHaveCount(3)
  await expect(a.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0)
  await b.getByRole('button', { name: 'More actions for Reading' }).click()
  await action(b, 'Rename')
  await b.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Stale')
  await d.page.evaluate(async (profileId) => {
    const old = (await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })).snapshot!
    const id = old.root.children![0].children![1].id
    await window.arc.request('bookmarks', {
      profileId,
      op: {
        kind: 'edit',
        revision: old.revision,
        edits: [{ kind: 'update', id, changes: { title: 'Fresh' } }],
      },
    })
  }, profileId)
  await expect(a.getByRole('option', { name: 'Fresh' })).toBeVisible()
  await b.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(b.getByText(/Bookmarks changed/)).toBeVisible()
  await expect(b.getByRole('option', { name: 'Fresh' })).toBeVisible()
  await expect(b.getByRole('option', { name: 'Stale' })).toHaveCount(0)
})

test('Bookmark file pickers round-trip nested HTML in the current Profile without affecting sidebar pins', async ({
  desktop: d,
}) => {
  await d.skip()
  const web = await show(d)
  const file = join(d.profile, 'Bookmarks')
  const out = join(d.profile, 'saved.html')
  const raw = JSON.stringify({
    roots: {
      bookmark_bar: {
        type: 'folder',
        name: 'Bookmarks bar',
        children: [
          {
            type: 'folder',
            name: 'Places',
            children: [{ type: 'url', name: 'A & B', url: d.url + '?a=1&b=2' }],
          },
          { type: 'folder', name: 'New ideas', children: [] },
          { type: 'url', name: 'Unsafe', url: 'javascript:throw 1' },
        ],
      },
    },
  })
  await writeFile(file, raw)
  const state = await d.snapshot()
  await d.app.evaluate(
    ({ dialog }, { file, out }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: out })
    },
    { file, out },
  )
  await more(web, 'Import bookmarks')
  await expect(web.getByRole('option')).toHaveCount(2)
  await expect(web.getByText(/Skipped 1/)).toBeVisible()
  expect(await readFile(file, 'utf8')).toBe(raw)
  await more(web, 'Export bookmarks')
  await expect(web.getByText('Bookmarks exported')).toBeVisible()
  const saved = await readFile(out, 'utf8')
  expect(saved).toContain('A &amp; B')
  expect(saved).toContain('New ideas')
  expect(saved).not.toContain('javascript:')
  await d.app.evaluate(({ dialog }, out) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [out] })
  }, out)
  await more(web, 'Import bookmarks')
  await expect(web.getByRole('option')).toHaveCount(4)
  expect((await d.snapshot()).spaces[0].pinned).toEqual(state.spaces[0].pinned)
  await web.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(web.getByRole('option')).toHaveCount(2)
})
test('Bookmark searches share an address, preserve the current folder and clear on restart', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const web = await show(d, 'arc://bookmarks')
  await add(web, 'Reading')
  await add(web, 'Now & later', d.url)
  const folder = web.getByRole('treeitem', { name: 'Reading' })
  await folder.click()
  await expect(web.getByRole('option')).toHaveCount(0)
  const field = web.getByRole('searchbox')
  await field.fill('Now & later')
  await expect(web.getByRole('option')).toHaveCount(1)
  await p.keyboard.press(mod + '+l')
  const bar = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await expect(bar).toHaveValue('arc://bookmarks/?q=Now+%26+later')
  await bar.press('Escape')
  await field.press('Escape')
  await expect(folder).toHaveAttribute('aria-selected', 'true')
  await expect(web.getByRole('option')).toHaveCount(0)
  await d.open('chrome://bookmarks?q=Now+%26+later')
  await expect(field).toHaveValue('Now & later')
  expect(JSON.stringify((await d.snapshot()).items)).not.toContain('bookmarks/?q=')
  await d.restart()
  await expect(
    d.page.locator('.web-bookmarks').getByRole('treeitem', { name: 'Reading' }),
  ).toHaveAttribute('aria-selected', 'true')
  await expect(d.page.locator('.web-bookmarks').getByRole('option')).toHaveCount(0)
})

test('the Command Bar opens an unvisited bookmark, responds to edits and keeps history separate', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profileId = await seed(d, 1)
  await d.restart()
  const p = d.page
  const snapshot = () =>
    p.evaluate(
      async (profileId) =>
        (await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })).snapshot!,
      profileId,
    )
  const before = await snapshot()
  const entry = before.root.children![0].children![0]
  const history = () =>
    p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'fixture' }), profileId)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const bookmark = p.locator('.result').filter({ hasText: 'Saved page 1' })
  await expect(bookmark).toHaveCount(0)
  await field.fill('sav')
  await expect(bookmark).toHaveCount(1)
  await expect(bookmark).toContainText('Bookmark')
  await expect(bookmark.locator('button')).toHaveCount(0)
  await expect(field).toBeFocused()
  expect(await history()).toEqual([])
  await p.evaluate(
    ({ profileId, id, revision }) =>
      window.arc.request('bookmarks', {
        profileId,
        op: {
          kind: 'edit',
          revision,
          edits: [{ kind: 'update', id, changes: { title: 'Mariposa sketches' } }],
        },
      }),
    { profileId, id: entry.id, revision: before.revision },
  )
  await expect(bookmark).toHaveCount(0)
  await field.fill('mariposa fixture')
  const updated = p.locator('.result').filter({ hasText: 'Mariposa sketches' })
  await expect(updated).toHaveCount(1)
  await d.snap(info.outputPath('bookmark-match.png'))
  await updated.click()
  await expect.poll(() => d.guest('location.href')).toBe(d.url + 'fixture/0')
  await expect
    .poll(async () => (await snapshot()).root.children![0].children![0].dateLastUsed ?? 0)
    .toBeGreaterThan(0)
  await expect.poll(async () => (await history()).map((item) => item.url)).toEqual([d.url + 'fixture/0'])
  await p.keyboard.press(mod + '+t')
  await field.fill('mariposa')
  await expect(updated).toHaveCount(1)
  await field.press('Enter')
  await expect(field).toHaveCount(0)
})

test('bookmark searches stay scoped and keep only the latest field when the reader is busy', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = await seed(d, 800)
  await d.restart()
  const p = d.page
  const replies = await p.evaluate(async (profileId) => {
    const pages = (query: string, id = profileId) =>
      window.arc.request('commandPages', { profileId: id, query })
    const hidden = await pages('saved', 'unavailable')
    const all = await pages('saved')
    const last = (await Promise.all(['saved', 'saved page', 'saved page 704'].map((q) => pages(q)))).at(
      -1,
    )
    return { hidden, count: all.bookmarks?.length, last }
  }, profileId)
  expect(replies.hidden).toEqual({ history: [] })
  expect(replies.count).toBe(50)
  expect(replies.last?.history).toEqual([])
  // The titles start at 1 but the URL paths start at 0. Match the title
  // first and preserve the second result whose path ends in /fixture/704.
  expect(replies.last?.bookmarks?.map((item) => item.title)).toEqual([
    'Saved page 704',
    'Saved page 705',
  ])
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('saved')
  await field.fill('saved page 705')
  const rows = p.locator('.result').filter({ hasText: 'Saved page ' }).filter({ hasText: 'Bookmark' })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Saved page 705')
  await expect(rows.last()).toContainText('Saved page 706')
  await field.fill('')
  await expect(rows).toHaveCount(0)
})

test('Settings imports bookmarks into the current Profile with Cancel and Undo and offers Arc review', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const original = await d.snapshot()
  const file = join(d.profile, 'Bookmarks for work.html')
  const body =
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<TITLE>Bookmarks</TITLE>\n<DL><p>\n<DT><H3>Saved</H3>\n<DL><p>\n<DT><A HREF="' +
    d.url +
    'guide">Guide</A>\n<DT><A HREF="javascript:void(0)">Rejected</A>\n</DL><p>\n</DL><p>'
  await writeFile(file, body)
  const p = d.page
  const web = p.locator('.web-settings:visible')
  const title = 'Import bookmarks and settings'
  await d.open('arc://settings/importData')
  const dialog = web.getByRole('dialog', { name: title })
  const from = dialog.getByRole('combobox', { name: 'Import from' })
  const start = dialog.getByRole('button', { name: 'Choose File' })
  const check = dialog.getByRole('checkbox', { name: 'Favorites/Bookmarks' })
  await expect(from).toBeFocused()
  await expect(check).toBeChecked()
  await d.snap(info.outputPath('settings-import.png'))
  await check.uncheck()
  await expect(start).toBeDisabled()
  await p.keyboard.press('Escape')
  await expect(web).toHaveAttribute('data-route', '')
  const enter = () => web.getByRole('button', { name: title }).click()
  await enter()
  await d.app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  await start.click()
  await expect(start).toBeEnabled()
  await expect(check).toBeChecked()
  await d.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  const stored = () =>
    d.page.evaluate(
      async (profileId) =>
        (await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })).snapshot!.root,
      original.profiles[0].id,
    )
  const before = await stored()
  await start.click()
  await expect(dialog.getByRole('status')).toContainText(
    'Imported 1 bookmark into Default. Skipped 1 unsupported link.',
  )
  expect(JSON.stringify(await stored())).toContain(d.url + 'guide')
  await dialog.getByRole('button', { name: 'Undo' }).click()
  await expect(start).toBeEnabled()
  expect(await stored()).toEqual(before)
  await start.click()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(web).toHaveAttribute('data-route', '')
  await enter()
  await from.selectOption({ label: 'Arc' })
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(p.getByRole('dialog', { name: 'Switch from Arc' })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].pinned).toEqual(original.spaces[0].pinned)
  expect(await readFile(file, 'utf8')).toBe(body)
  await d.restart()
  expect(JSON.stringify(await stored())).toContain(d.url + 'guide')
})
