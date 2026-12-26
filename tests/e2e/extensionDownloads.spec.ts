import type { Page } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { transfers } from './transfers'
import { addStudioProfile } from './studio'

async function openSettings(d: Desktop, profileId: string, id: string) {
  const opening = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'options', profileId, id }),
    { profileId, id },
  )
  const options = await opening
  await expect(options.getByText('Transfer details')).toBeVisible()
  await options.evaluate(() => {
    const events: unknown[] = []
    Reflect.set(window, 'transfers', events)
    chrome.downloads.onCreated.addListener((value) => events.push(['created', value]))
    chrome.downloads.onChanged.addListener((value) => events.push(['changed', value]))
    chrome.downloads.onErased.addListener((value) => events.push(['erased', value]))
  })
  await focusNativeWindow(d, d.page)
  return options
}

async function manager(d: Desktop, profileId: string, allowed = true, worker = false) {
  const name = allowed ? 'Transfer manager' : 'Notes'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0',
    permissions: allowed ? ['downloads'] : [],
    options_page: 'options.html',
    background: worker ? { service_worker: 'worker.js' } : undefined,
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  if (worker)
    await writeFile(
      join(dir, 'worker.js'),
      `
    const seen = []
    chrome.downloads.onCreated.addListener(item => seen.push(item.id))
    chrome.runtime.onMessage.addListener((id, _, reply) => {
      chrome.downloads.search({ id }, rows => reply({seen, rows}))
      return true
    })
  `,
    )
  await writeFile(
    join(dir, 'options.html'),
    '<!doctype html><title>Transfers</title><p>Transfer details</p>',
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const id = await d.page.evaluate(
    async ({ profileId, name }) => {
      const list = await window.arc.request('extensions', { op: 'add', profileId })
      return list.find((item) => item.name === name)!.id
    },
    { profileId, name },
  )
  return { id, options: await openSettings(d, profileId, id) }
}

const events = (p: Page) => p.evaluate(() => Reflect.get(window, 'transfers'))
const search = (p: Page, id?: number) =>
  p.evaluate((id) => chrome.downloads.search(id ? { id } : {}), id)

test('a download manager can pause, resume, cancel and erase a transfer from the real tray', async ({
  desktop: d,
}) => {
  await transfers(d, async () => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const bin = d.page.locator('.download-bin')
    await d.guestClick('#file')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await expect
      .poll(() => search(options))
      .toMatchObject([
        {
          state: 'in_progress',
          paused: false,
          mime: 'text/plain',
          filename: 'Guide.txt',
          totalBytes: 160000,
          bytesReceived: 64000,
          incognito: false,
        },
      ])
    const [{ id }] = await search(options)
    expect(id).toBeGreaterThan(0)
    await expect.poll(() => events(options)).toContainEqual(['created', expect.objectContaining({ id })])
    expect(await options.evaluate((id) => chrome.downloads.erase({ id }), id)).toEqual([])
    await options.evaluate((id) => chrome.downloads.pause(id), id)
    await expect(bin).toHaveAttribute('data-state', 'paused')
    expect(await search(options, id)).toMatchObject([{ paused: true, canResume: true }])
    await options.evaluate((id) => chrome.downloads.resume(id), id)
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    const result = await options.evaluate(async (id) => {
      await chrome.downloads.cancel(id)
      const rows = await chrome.downloads.search({ id })
      return { rows, erased: await chrome.downloads.erase({ id }) }
    }, id)
    expect(result).toMatchObject({
      rows: [{ id, state: 'interrupted', error: 'USER_CANCELED' }],
      erased: [id],
    })
    await expect.poll(() => events(options)).toContainEqual(['erased', id])
    expect(await events(options)).toContainEqual([
      'changed',
      expect.objectContaining({ id, paused: { previous: false, current: true } }),
    ])
    await expect(bin).toHaveCount(0)
    expect(await search(options)).toEqual([])
    await d.page.evaluate(() => window.arc.request('command', { id: 'downloads' }))
    await expect(d.page.locator('.library')).toBeVisible()
    await expect(d.page.locator('.library').getByText('Guide.txt')).toHaveCount(0)
  })
})

test('only an authorized Profile receives the download and erasing a row after restart leaves its file intact', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await manager(d, personal.id)
  const other = await manager(d, studio.id)
  const unrelated = await manager(d, personal.id, false)
  await d.guestClick('#file')
  await expect
    .poll(() => search(first.options))
    .toMatchObject([
      {
        state: 'complete',
        filename: 'Rome.txt',
        url: d.url + 'download',
        exists: true,
        fileSize: 14,
        bytesReceived: 14,
        referrer: '',
      },
    ])
  const [record] = await search(first.options)
  expect(JSON.stringify(record)).not.toContain(d.profile)
  expect(await search(other.options, record.id)).toEqual([])
  expect(await other.options.evaluate((id) => chrome.downloads.erase({ id }), record.id)).toEqual([])
  expect(await events(other.options)).toEqual([])
  expect(await events(unrelated.options)).toEqual([])
  expect(await search(first.options, record.id)).toHaveLength(1)
  await d.restart()
  await d.ready('Hotel de Russie')
  const restored = await openSettings(d, personal.id, first.id)
  expect(await search(restored, record.id)).toEqual([record])
  const result = await restored.evaluate(async (id) => {
    const no = await chrome.downloads.erase({ id, state: 'interrupted' })
    const yes = await new Promise<number[]>((resolve) => chrome.downloads.erase({ id }, resolve))
    return { no, yes }
  }, record.id)
  expect(result).toEqual({ no: [], yes: [record.id] })
  await expect.poll(() => events(restored)).toContainEqual(['erased', record.id])
  expect(await search(restored)).toEqual([])
  expect(await readFile(join(d.profile, 'Rome.txt'), 'utf8')).toBe('Travel journal')
})

test('Manifest V3 workers receive onCreated and can search the same transfer through a callback', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id, true, true)
    const request = (id: number) => options.evaluate((id) => chrome.runtime.sendMessage(id), id)
    expect(await request(123456)).toEqual({ seen: [], rows: [] })
    await d.guestClick('#file')
    await expect.poll(() => search(options)).toHaveLength(1)
    const [{ id }] = await search(options)
    await expect
      .poll(() => request(id))
      .toMatchObject({ seen: [id], rows: [{ id, filename: 'Guide.txt', state: 'in_progress' }] })
    finish()
    await expect
      .poll(() => request(id))
      .toMatchObject({ seen: [id], rows: [{ id, fileSize: 160000, state: 'complete' }] })
  })
})
