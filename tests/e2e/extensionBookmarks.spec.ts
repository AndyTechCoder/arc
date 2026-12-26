import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'

async function settings(d: Desktop, profileId: string, id: string) {
  const before = new Set(d.app.windows())
  const current = () =>
    d.app
      .windows()
      .find((p) => !before.has(p) && p.url() === 'chrome-extension://' + id + '/options.html')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'options' }),
    { profileId, id },
  )
  await expect.poll(() => !!current()).toBe(true)
  const page = current()!
  await expect(page.getByText('Folder view')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}

async function install(d: Desktop, profileId: string, permission = true) {
  const name = permission ? 'Reading shelf' : 'No permission'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0',
    permissions: permission ? ['bookmarks'] : [],
    options_ui: { page: 'options.html', open_in_tab: false },
    background: permission ? { service_worker: 'worker.js' } : undefined,
  }
  const version = async (value: string) =>
    writeFile(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, version: value }))
  await version('1.0')
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><title>Shelf</title><p>Folder view</p>')
  await writeFile(
    join(dir, 'worker.js'),
    [
      'const changes=[]',
      'for(const event of ["onCreated","onChanged","onRemoved","onMoved","onChildrenReordered","onImportBegan","onImportEnded"]){',
      '  chrome.bookmarks[event].addListener((...args)=>changes.push([event,...args]))',
      '}',
      'chrome.runtime.onMessage.addListener((message,_,send)=>{',
      ' if(message.add){chrome.bookmarks.create(message.add,entry=>send({entry,error:chrome.runtime.lastError?.message}))}',
      ' else chrome.bookmarks.getTree(items=>send({items,changes,error:chrome.runtime.lastError?.message}))',
      ' return true',
      '})',
    ].join('\n'),
  )
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const id = await d.page.evaluate(
    async ({ profileId, name }) => {
      const installed = await window.arc.request('extensions', { profileId, op: 'add' })
      return installed.find((item) => item.name === name)!.id
    },
    { profileId, name },
  )
  const change = (
    op:
      | 'grantBookmarks'
      | 'grantBookmarkEdits'
      | 'revokeBookmarks'
      | 'revokeBookmarkEdits'
      | 'remove'
      | 'reload'
      | 'disable'
      | 'enable',
  ) =>
    d.page.evaluate(({ profileId, id, op }) => window.arc.request('extensions', { op, profileId, id }), {
      profileId,
      id,
      op,
    })
  return { id, page: await settings(d, profileId, id), change, version }
}
const read = (page: Page) => page.getByRole('switch', { name: 'Allow access to bookmarks' })
const write = (page: Page) => page.getByRole('switch', { name: 'Allow changes to bookmarks' })
const worker = (page: Page) => page.evaluate(() => chrome.runtime.sendMessage({}))
const denied = (page: Page) =>
  page.evaluate(async () => {
    try {
      await chrome.bookmarks.getTree()
      return false
    } catch {
      return true
    }
  })
const addInWorker = (page: Page, title: string, url: string) =>
  page.evaluate((add) => chrome.runtime.sendMessage({ add }), { title, url, parentId: '1' })

test('bookmark read and edit switches are independent of history, sidebar pins and other Profiles', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const p = d.page
  const { id, page } = await install(d, personal.id)
  expect(await denied(page)).toBe(true)
  expect(await worker(page)).toMatchObject({
    changes: [],
    error: expect.stringMatching(/access to bookmarks/),
  })
  expect(await page.evaluate(() => typeof chrome.history?.search)).toBe('undefined')
  await d.open('arc://extensions/?id=' + id)
  await expect(read(p)).toHaveAttribute('aria-checked', 'false')
  await expect(write(p)).toHaveCount(0)
  await read(p).click()
  await expect(read(p)).toHaveAttribute('aria-checked', 'true')
  await expect(write(p)).toHaveAttribute('aria-checked', 'false')
  const root = await page.evaluate(() => chrome.bookmarks.getTree())
  expect(root[0].children?.map((folder) => folder.id)).toEqual(['1', '2', '3'])
  expect(root[0].children?.every((n) => !n.children?.length)).toBe(true)
  expect(await addInWorker(page, 'Unapproved', d.url)).toMatchObject({
    error: expect.stringMatching(/changes to bookmarks/),
  })
  await write(p).click()
  await expect(write(p)).toHaveAttribute('aria-checked', 'true')
  await d.snap(info.outputPath('extension-bookmarks.png'))
  const slots = (await d.snapshot()).spaces[0].pinned
  const first = await addInWorker(page, 'Rome', d.url)
  expect(first).toMatchObject({ entry: { title: 'Rome', index: 0, url: d.url } })
  await expect
    .poll(() => worker(page))
    .toMatchObject({ changes: [['onCreated', first.entry.id, { url: d.url }]] })
  expect(await page.evaluate(() => chrome.bookmarks.search('Rome'))).toMatchObject([{ title: 'Rome' }])
  expect((await d.snapshot()).spaces[0].pinned).toEqual(slots)
  const second = await install(d, studio.id)
  expect(second.id).toBe(id)
  expect(await denied(second.page)).toBe(true)
  await second.change('grantBookmarks')
  expect(await second.page.evaluate(() => chrome.bookmarks.search('Rome'))).toEqual([])
  await write(p).click()
  await expect(write(p)).toHaveAttribute('aria-checked', 'false')
  expect(await addInWorker(page, 'Not saved', d.url)).toHaveProperty('error')
  await read(p).click()
  await expect(read(p)).toHaveAttribute('aria-checked', 'false')
  await expect(write(p)).toHaveCount(0)
  expect(await denied(page)).toBe(true)
})

test('bookmark callbacks, Promise results and committed events stay in sync with the real manager', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const { page, change } = await install(d, profileId)
  await change('grantBookmarks')
  await change('grantBookmarkEdits')
  await d.open('arc://bookmarks')
  const web = d.page.locator('.web-bookmarks')
  const list = web.getByRole('option')
  await expect(web.getByText('This folder is empty')).toBeVisible()
  expect(await worker(page)).toMatchObject({ changes: [] })
  const { folder, one, two, edited, moved, recent, children, lookup, subtree } = await page.evaluate(
    async (url) => {
      const b = chrome.bookmarks
      const folder = await b.create({ parentId: '1', title: 'Reading' })
      const one = await b.create({ parentId: folder.id, title: 'A', url })
      const two = await b.create({ parentId: folder.id, title: 'B', url: url + 'next' })
      const edited = await new Promise<chrome.bookmarks.BookmarkTreeNode>((resolve) =>
        b.update(one.id, { title: 'A plus' }, resolve),
      )
      const moved = await b.move(two.id, { parentId: '1', index: 0 })
      const recent = await b.getRecent(1)
      const children = await new Promise<chrome.bookmarks.BookmarkTreeNode[]>((resolve) =>
        b.getChildren(folder.id, resolve),
      )
      const lookup = await b.get([one.id, two.id])
      const subtree = await b.getSubTree(folder.id)
      return { folder, one, two, edited, moved, recent, children, lookup, subtree }
    },
    d.url,
  )
  expect(edited).toMatchObject({ id: one.id, title: 'A plus', url: d.url })
  expect(moved).toMatchObject({ parentId: '1', index: 0 })
  expect(recent[0].id).toBe(two.id)
  expect(children).toEqual([edited])
  expect(lookup).toEqual([edited, moved])
  expect(subtree[0].children).toEqual(children)
  await expect(list).toHaveCount(2)
  await expect(list.first()).toHaveAttribute('aria-label', 'B')
  const error = await page.evaluate(
    (id) =>
      new Promise((resolve) =>
        chrome.bookmarks.remove(id, () => resolve(chrome.runtime.lastError?.message)),
      ),
    folder.id,
  )
  expect(error).toMatch(/not empty/i)
  await web.getByRole('button', { name: 'More actions', exact: true }).click()
  await web.getByRole('menuitem', { name: 'Sort by name' }).click()
  await expect(list.first()).toHaveAttribute('aria-label', 'Reading')
  await page.evaluate(
    async ({ folder, two }) => {
      await chrome.bookmarks.removeTree(folder)
      await chrome.bookmarks.remove(two)
    },
    { folder: folder.id, two: two.id },
  )
  await expect(list).toHaveCount(0)
  await expect
    .poll(() => worker(page))
    .toMatchObject({
      changes: [
        ['onCreated', folder.id, { title: 'Reading' }],
        ['onCreated', one.id, { title: 'A' }],
        ['onCreated', two.id, { title: 'B' }],
        ['onChanged', one.id, { title: 'A plus' }],
        ['onMoved', two.id, { oldIndex: 1, index: 0, oldParentId: folder.id, parentId: '1' }],
        ['onChildrenReordered', '1', { childIds: [folder.id, two.id] }],
        [
          'onRemoved',
          folder.id,
          { parentId: '1', index: 0, node: { title: 'Reading', children: [{ title: 'A plus' }] } },
        ],
        ['onRemoved', two.id, { parentId: '1', index: 0, node: { title: 'B' } }],
      ],
    })
  await change('revokeBookmarks')
  await d.page.evaluate(async (profileId) => {
    const saved = await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })
    await window.arc.request('bookmarks', {
      profileId,
      op: {
        kind: 'edit',
        revision: saved.snapshot!.revision,
        edits: [{ kind: 'create', entry: { title: 'Private change', url: 'https://example.test/' } }],
      },
    })
  }, profileId)
  await change('grantBookmarks')
  expect((await worker(page)).changes).toHaveLength(8)
})

test('an undeclared API stays absent and bookmark grants never follow replacement or removal', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const ordinary = await install(d, profileId, false)
  expect(await ordinary.page.evaluate(() => typeof chrome.bookmarks?.get)).toBe('undefined')
  await d.open('arc://extensions/?id=' + ordinary.id)
  await expect(d.page.getByText('No special permissions')).toBeVisible()
  await expect(read(d.page)).toHaveCount(0)
  const { change, id, version } = await install(d, profileId)
  await change('grantBookmarks')
  await change('grantBookmarkEdits')
  await change('disable')
  await change('enable')
  const same = await settings(d, profileId, id)
  expect(await denied(same)).toBe(false)
  await version('2.0')
  await change('reload')
  const updated = await settings(d, profileId, id)
  expect(await denied(updated)).toBe(true)
  await change('grantBookmarks')
  await change('remove')
  const fresh = await install(d, profileId)
  expect(fresh.id).toBe(id)
  expect(await denied(fresh.page)).toBe(true)
})
