import type { Page } from 'playwright'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { test, expect, primary, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook, installNotebook } from './notebook'
import type { ReadingEntry } from '../../src/shared/readingList'

const worker = `
const api=chrome.readingList,events=[]
if(api)for(const name of ['onEntryAdded','onEntryUpdated','onEntryRemoved']) {
  api[name].addListener(entry=>events.push([name,entry]))
}
chrome.runtime.onMessage.addListener((message,sender,send)=>{
  if(!api){send({absent:true});return}
  if(message.add)api.addEntry(message.add, function(){
    send({count:arguments.length,error:chrome.runtime.lastError?.message,events})
  })
  else api.query(message.where||{},rows=>send({rows,error:chrome.runtime.lastError?.message,events}))
  return true
})`
type Info = { url: string; title: string; hasBeenRead: boolean }
type API = {
  query: (query: Partial<Info>) => Promise<ReadingEntry[]>
  addEntry: (entry: Info) => Promise<void>
  updateEntry: (entry: Partial<Info>) => Promise<void>
  removeEntry: (entry: { url: string }) => Promise<void>
}
function send(page: Page, request: { add?: Info; where?: Partial<Info> } = {}) {
  return page.evaluate((request) => chrome.runtime.sendMessage(request), request)
}
async function settings(d: Desktop, profileId: string, id: string) {
  const before = new Set(d.app.windows())
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'options' }),
    { profileId, id },
  )
  const find = () =>
    d.app
      .windows()
      .find((p) => !before.has(p) && p.url() === 'chrome-extension://' + id + '/options.html')
  await expect.poll(() => !!find()).toBe(true)
  const page = find()!
  await expect(page.getByText('Notebook settings')).toBeVisible()
  return page
}
function change(
  d: Desktop,
  profileId: string,
  id: string,
  op:
    | 'grantReadingList'
    | 'grantReadingEdits'
    | 'revokeReadingList'
    | 'revokeReadingEdits'
    | 'disable'
    | 'enable'
    | 'reload'
    | 'remove',
) {
  return d.page.evaluate((args) => window.arc.request('extensions', args), { profileId, id, op })
}

test('Reading List requires separate access and editing grants and revocation reaches extension pages and workers', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  const page = await notebook(d, true, worker, ['readingList', 'bookmarks'])
  const [personal, studio] = (await d.snapshot()).profiles
  const p = d.page
  const id = new URL(page.url()).hostname
  await focusNativeWindow(d, p)
  const query = () => page.evaluate(() => (Reflect.get(chrome, 'readingList') as API).query({}))
  expect(await page.evaluate(() => typeof Reflect.get(chrome, 'readingList')?.query)).toBe('function')
  await expect(query()).rejects.toThrow(/Allow access to Reading List/)
  expect(await send(page)).toMatchObject({
    error: expect.stringMatching(/Allow access to Reading List/),
    events: [],
  })
  await d.open('arc://extensions/?id=' + id)
  const read = p.getByRole('switch', { name: 'Allow access to Reading List' })
  const edit = p.getByRole('switch', { name: 'Allow changes to Reading List' })
  await expect(read).toHaveAttribute('aria-checked', 'false')
  await expect(edit).toHaveCount(0)
  await p.getByRole('switch', { name: 'Allow access to bookmarks' }).click()
  await change(d, personal.id, id, 'revokeReadingEdits')
  await expect(query()).rejects.toThrow(/Allow access/)
  await expect(change(d, personal.id, id, 'grantReadingEdits')).rejects.toThrow(/Allow access/)
  await read.click()
  await expect(edit).toHaveAttribute('aria-checked', 'false')
  expect(await query()).toEqual([])
  const add = { url: d.url + 'path#later', title: '  Wind  in the  willows ', hasBeenRead: true }
  expect(await send(page, { add })).toMatchObject({
    error: expect.stringMatching(/Allow changes/),
    events: [],
  })
  await edit.click()
  await expect(edit).toHaveAttribute('aria-checked', 'true')
  await d.snap(info.outputPath('extension-reading-grants.png'))
  expect(await send(page, { add })).toMatchObject({ count: 0 })
  const expected = { ...add, title: 'Wind in the willows' }
  const [entry] = await query()
  expect(entry).toMatchObject(expected)
  expect(Object.keys(entry).sort()).toEqual([
    'creationTime',
    'hasBeenRead',
    'lastUpdateTime',
    'title',
    'url',
  ])
  await expect
    .poll(() => send(page))
    .toMatchObject({
      rows: [entry],
      events: [
        ['onEntryAdded', { ...entry, hasBeenRead: false }],
        ['onEntryUpdated', entry],
      ],
    })
  expect(await send(page, { add })).toMatchObject({ error: expect.stringMatching(/Duplicate URL/) })
  expect((await send(page, { where: { url: d.url + 'path' } })).rows).toEqual([])
  const second = await p.evaluate(async (profileId) => {
    const installed = await window.arc.request('extensions', { profileId, op: 'add', manager: true })
    return installed.find((item) => item.name === 'Notebook')!
  }, studio.id)
  expect(second.id).toBe(id)
  expect(second.readingListAccess).toBe(false)
  const other = await settings(d, studio.id, id)
  await change(d, studio.id, id, 'grantReadingList')
  expect(await send(other)).toMatchObject({ rows: [], events: [] })
  await focusNativeWindow(d, p)
  await edit.click()
  await expect(edit).toHaveAttribute('aria-checked', 'false')
  expect(await send(page, { add })).toMatchObject({ error: expect.stringMatching(/Allow changes/) })
  await read.click()
  await expect(read).toHaveAttribute('aria-checked', 'false')
  await expect(query()).rejects.toThrow(/Allow access/)
  await p.evaluate(
    (profileId) =>
      window.arc.request('readingList', {
        profileId,
        op: { kind: 'save', url: 'https://new.test/', title: 'After revocation' },
      }),
    personal.id,
  )
  expect(await send(page)).toMatchObject({
    error: expect.stringMatching(/Allow access/),
    events: [
      ['onEntryAdded', { url: add.url }],
      ['onEntryUpdated', { url: add.url }],
    ],
  })
  expect(await send(other)).toMatchObject({ rows: [], events: [] })
})

test('Reading List extension queries, callbacks and row edits follow the open panel', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['readingList'])
  const profile = (await d.snapshot()).profiles[0].id,
    id = new URL(page.url()).hostname
  await change(d, profile, id, 'grantReadingList')
  await change(d, profile, id, 'grantReadingEdits')
  expect(await send(page)).toMatchObject({ rows: [], events: [] })
  await page.evaluate(() => {
    const api = Reflect.get(chrome, 'readingList')
    const events: unknown[] = []
    Reflect.set(window, 'events', events)
    for (const name of ['onEntryAdded', 'onEntryUpdated', 'onEntryRemoved'])
      api[name].addListener((row: ReadingEntry) => events.push([name, row]))
  })
  await focusNativeWindow(d, d.page)
  await d.guestKey('T', [primary])
  await d.page.locator('.command input').fill('Reading List')
  await d.page.locator('.result').filter({ hasText: 'Reading List' }).first().click()
  const side = d.page.locator('.reading-panel')
  await side.getByRole('button', { name: 'Add current tab' }).click()
  await expect(side.getByText('Hotel de Russie')).toBeVisible()
  const [one] = (await send(page)).rows
  expect(one).toMatchObject({ url: d.url, title: 'Hotel de Russie', hasBeenRead: false })
  const two = await page.evaluate(async (url) => {
    const api = Reflect.get(chrome, 'readingList') as API
    await api.updateEntry({ url, title: 'Revised title', hasBeenRead: true })
    return api.query({ title: 'Revised title' })
  }, d.url)
  expect(two[0]).toMatchObject({
    url: d.url,
    title: 'Revised title',
    hasBeenRead: true,
    creationTime: one.creationTime,
  })
  await side.getByRole('button', { name: "Expand Pages you've read" }).click()
  await expect(side.getByText('Revised title')).toBeVisible()
  await side.getByText('Revised title').hover()
  await side.getByRole('button', { name: 'Mark as unread' }).click()
  const three = (await send(page)).rows[0]
  expect(three.hasBeenRead).toBe(false)
  await page.evaluate((url) => (Reflect.get(chrome, 'readingList') as API).removeEntry({ url }), d.url)
  await expect(side.getByText("You'll find your reading list here")).toBeVisible()
  const events = [
    ['onEntryAdded', one],
    ['onEntryUpdated', { ...one, title: 'Revised title' }],
    ['onEntryUpdated', two[0]],
    ['onEntryUpdated', three],
    ['onEntryRemoved', three],
  ]
  await expect.poll(async () => (await send(page)).events).toEqual(events)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'events'))).toEqual(events)
  const failed = await page.evaluate(async () => {
    const api = Reflect.get(chrome, 'readingList') as API
    const values = []
    for (const options of [
      { url: 'file:///tmp/ignored' },
      { url: 'not a URL' },
      { url: 'https://user@example.com/' },
      { profileId: 'personal' },
      { title: 1 },
      null,
    ]) {
      try {
        await api.query(options as Partial<Info>)
        values.push(false)
      } catch {
        values.push(true)
      }
    }
    return values
  })
  expect(failed).toEqual(Array(6).fill(true))
})

test('Reading List stays absent without permission and package replacement resets access', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, worker, ['bookmarks'])
  expect(await options.evaluate(() => typeof Reflect.get(chrome, 'readingList'))).toBe('undefined')
  expect(await send(options)).toEqual({ absent: true })
  const profile = (await d.snapshot()).profiles[0].id
  const name = 'Reading shelf'
  const page = await installNotebook(d, { name, worker, search: ['readingList'] })
  const id = new URL(page.url()).hostname
  const command = (op: Parameters<typeof change>[3]) => change(d, profile, id, op)
  await command('grantReadingList')
  await command('grantReadingEdits')
  await command('disable')
  await command('enable')
  expect(await send(await settings(d, profile, id))).toMatchObject({ rows: [] })
  const file = join(d.profile, name, 'manifest.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...manifest, version: '2.0' }))
  await command('reload')
  const newer = await settings(d, profile, id)
  expect(await send(newer)).toMatchObject({ error: expect.stringMatching(/Allow access/) })
  await command('grantReadingList')
  await command('remove')
  const reinstalled = await d.page.evaluate(
    async (profileId) =>
      (await window.arc.request('extensions', { profileId, op: 'add', manager: true })).find(
        (item) => item.name === 'Reading shelf',
      ),
    profile,
  )
  expect(reinstalled).toMatchObject({ id, readingListAccess: false, readingListEdit: false })
})
