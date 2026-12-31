import type { Page } from 'playwright'
import { chmod, mkdir, readFile, writeFile, readdir, realpath, rename } from 'node:fs/promises'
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

async function manager(
  d: Desktop,
  profileId: string,
  allowed: boolean | 'optional' = true,
  worker: boolean | 'naming' = false,
  opening: boolean | 'optional' = false,
  name = allowed ? 'Transfer manager' : 'Notes',
  ui?: 'shelf' | 'ui' | 'optional',
) {
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0',
    permissions: [
      ...(allowed === true ? ['downloads'] : []),
      ...(opening === true ? ['downloads.open'] : []),
      ...(ui === 'shelf' || ui === 'ui' ? ['downloads.' + ui] : []),
    ],
    optional_permissions: [
      ...(allowed === 'optional' ? ['downloads'] : []),
      ...(opening === 'optional' ? ['downloads.open'] : []),
      ...(ui === 'optional' ? ['downloads.ui'] : []),
    ],
    options_ui: { page: 'options.html', open_in_tab: false },
    background: worker ? { service_worker: 'worker.js' } : undefined,
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  if (worker)
    await writeFile(
      join(dir, 'worker.js'),
      `
    const seen = []
    const changes = []
    chrome.downloads.onCreated.addListener(item => seen.push(item.id))
    chrome.downloads.onChanged.addListener(item => changes.push(item))
    if (${worker === 'naming'}) {
      chrome.downloads.onDeterminingFilename.addListener((item,suggest)=>{
        chrome.downloads.search({id:item.id},rows=>{
          if(rows.length===1 && rows[0].filename==='' && seen.includes(item.id))
            suggest({filename:'Suggested.txt',conflictAction:'prompt'})
          else suggest()
        })
        return true
      })
    }
    chrome.runtime.onMessage.addListener((id, _, reply) => {
      if (id?.permissions) chrome.permissions.request(id).then(reply)
      else if (typeof id?.enabled === 'boolean')
        chrome.downloads.setUiOptions({enabled:id.enabled},(...args)=>reply([args,chrome.runtime.lastError?.message??null]))
      else if (id === 'changes') reply(changes)
      else if (id === 'folder') { chrome.downloads.showDefaultFolder(); reply('shown') }
      else if (id?.trash) chrome.downloads.removeFile(id.trash, (...args)=>reply([args,chrome.runtime.lastError?.message??null]))
      else if (id?.open) chrome.downloads.open(id.open,()=>reply(chrome.runtime.lastError?.message??'opened'))
      else if (id?.icon) chrome.downloads.getFileIcon(id.icon, {size:16}, reply)
      else if (id?.url) chrome.downloads.download(id, value => reply(value))
      else chrome.downloads.search({ id }, rows => reply({seen, rows}))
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

function checkIcon(url: string, size: number) {
  expect(url).toMatch(/^data:image\/png;base64,/)
  const png = Buffer.from(url.split(',')[1], 'base64')
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size])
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
    await expect(options.evaluate((id) => chrome.downloads.removeFile(id), id)).rejects.toThrow(
      'Download must be complete',
    )
    await expect(options.evaluate((id) => chrome.downloads.acceptDanger(id), id)).rejects.toThrow(
      'Download must be dangerous',
    )
    const icons = await options.evaluate(
      async (id) => ({
        direct: await chrome.downloads.getFileIcon(id),
        callback: await new Promise<string>((resolve) => chrome.downloads.getFileIcon(id, resolve)),
        small: await chrome.downloads.getFileIcon(id, { size: 16 }),
      }),
      id,
    )
    checkIcon(icons.direct, 32)
    checkIcon(icons.small, 16)
    expect(icons.callback).toEqual(icons.direct)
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
    await expect(options.evaluate((id) => chrome.downloads.getFileIcon(id), id)).rejects.toThrow(
      /No such download/,
    )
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
  const failure = await other.options.evaluate(
    (id) =>
      new Promise((resolve) =>
        chrome.downloads.getFileIcon(id, (url) => {
          resolve([url ?? null, chrome.runtime.lastError?.message])
        }),
      ),
    record.id,
  )
  expect(failure).toEqual([null, expect.stringContaining('No such download')])
  expect(await other.options.evaluate((id) => chrome.downloads.erase({ id }), record.id)).toEqual([])
  expect(await events(other.options)).toEqual([])
  expect(await events(unrelated.options)).toEqual([])
  expect(await search(first.options, record.id)).toHaveLength(1)
  await d.restart()
  await d.ready('Hotel de Russie')
  const restored = await openSettings(d, personal.id, first.id)
  expect(await search(restored, record.id)).toEqual([record])
  checkIcon(await restored.evaluate((id) => chrome.downloads.getFileIcon(id), record.id), 32)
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
    const icon = await options.evaluate((id) => chrome.runtime.sendMessage({ icon: id }), id)
    checkIcon(icon, 16)
    finish()
    await expect
      .poll(() => request(id))
      .toMatchObject({ seen: [id], rows: [{ id, fileSize: 160000, state: 'complete' }] })
  })
})

test('a worker gets a real tray ID only after the user picks a file, with no transfer before approval', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { id: extensionId, options } = await manager(
      d,
      (await d.snapshot()).profiles[0].id,
      true,
      true,
    )
    const url = await d.guest<string>('document.querySelector("#file").href')
    const output = join(d.profile, 'Rome in winter.txt')
    await d.app.evaluate(({ dialog }, output) => {
      dialog.showSaveDialog = async (_, options?: Electron.SaveDialogOptions) => {
        Reflect.set(globalThis, 'ask', options)
        return new Promise((resolve) =>
          Reflect.set(globalThis, 'allowDownload', () => resolve({ canceled: false, filePath: output })),
        )
      }
    }, output)
    const result = options.evaluate(
      (url) => chrome.runtime.sendMessage({ url, filename: 'Italy.txt', saveAs: false }),
      url,
    )
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'ask')))
      .toMatchObject({
        defaultPath: join(d.profile, 'Italy.txt'),
        message: expect.stringContaining(new URL(url).origin + ' requested by “Transfer manager”'),
      })
    expect(requests()).toBe(0)
    expect(await search(options)).toEqual([])
    await d.app.evaluate(() => Reflect.get(globalThis, 'allowDownload')())
    const id = await result
    expect(id).toBeGreaterThan(0)
    expect(requests()).toBe(1)
    await expect
      .poll(() => search(options, id))
      .toMatchObject([
        {
          id,
          byExtensionId: extensionId,
          byExtensionName: 'Transfer manager',
          filename: 'Rome in winter.txt',
          state: 'in_progress',
          url,
          bytesReceived: 64000,
        },
      ])
    await expect(d.page.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    await expect.poll(() => events(options)).toContainEqual(['created', expect.objectContaining({ id })])
    await options.evaluate((id) => chrome.downloads.pause(id), id)
    await expect(d.page.locator('.download-bin')).toHaveAttribute('data-state', 'paused')
    await options.evaluate((id) => chrome.downloads.resume(id), id)
    finish()
    await expect
      .poll(() => search(options, id))
      .toMatchObject([{ state: 'complete', fileSize: 160000, exists: true }])
    expect(await readFile(output, 'utf8')).toBe('A'.repeat(64000) + 'B'.repeat(96000))
    expect(requests()).toBe(1)
    await d.ready('Hotel de Russie')
  })
})

test('declining an extension download leaves no request, file, event or approval for a later tab', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const url = await d.guest<string>('document.querySelector("#file").href')
    await d.app.evaluate(({ dialog }) => {
      let count = 0
      dialog.showSaveDialog = async () => {
        Reflect.set(globalThis, 'asks', ++count)
        return { canceled: true, filePath: '' }
      }
    })
    const start = (filename: string) =>
      options.evaluate(
        async ({ url, filename }) => {
          try {
            return await chrome.downloads.download({ url, filename })
          } catch {
            return 'declined'
          }
        },
        { url, filename },
      )
    expect(await start('../not-here.txt')).toBe('declined')
    expect(await start('Italy.txt')).toBe('declined')
    expect(await d.app.evaluate(() => Reflect.get(globalThis, 'asks'))).toBe(1)
    expect(requests()).toBe(0)
    expect(await search(options)).toEqual([])
    expect(await events(options)).toEqual([])
    await d.guestClick('#file')
    await expect.poll(() => search(options)).toMatchObject([{ filename: 'Guide.txt' }])
    finish()
    await expect.poll(() => search(options)).toMatchObject([{ state: 'complete', exists: true }])
    expect(requests()).toBe(1)
  })
})

test('a same-URL page download cannot use a pending extension Save panel and replacement needs the chosen file', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  const { options, id: extensionId } = await manager(d, (await d.snapshot()).profiles[0].id)
  const output = join(d.profile, 'Chosen.txt')
  await writeFile(output, 'Prior text')
  await d.app.evaluate(({ dialog }, output) => {
    dialog.showSaveDialog = async () =>
      new Promise((resolve) => {
        Reflect.set(globalThis, 'saveRequested', () => resolve({ canceled: false, filePath: output }))
      })
  }, output)
  const url = d.url + 'download'
  const result = options.evaluate((url) => chrome.downloads.download({ url, saveAs: true }), url)
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'saveRequested')))
    .toBe('function')
  await d.guestClick('#file')
  await expect.poll(() => search(options)).toMatchObject([{ filename: 'Rome.txt', state: 'complete' }])
  expect((await search(options))[0].byExtensionId).toBeUndefined()
  expect(await readFile(output, 'utf8')).toBe('Prior text')
  await d.app.evaluate(() => Reflect.get(globalThis, 'saveRequested')())
  const id = await result
  await expect
    .poll(() => search(options, id))
    .toMatchObject([{ filename: 'Chosen.txt', state: 'complete', byExtensionId: extensionId }])
  expect(await readFile(output, 'utf8')).toBe('Travel journal')
  expect(await readFile(join(d.profile, 'Rome.txt'), 'utf8')).toBe('Travel journal')
  expect(await search(options)).toHaveLength(2)
})

test('an extension cannot publish a file from a different origin after the user approves the original host', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
  const output = join(d.profile, 'Stay.txt')
  await writeFile(output, 'Keep this text')
  await d.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, output)
  const result = await options.evaluate(async (url) => {
    try {
      return await chrome.downloads.download({ url })
    } catch {
      return 'declined'
    }
  }, d.url + 'little-redirect')
  expect(result).toBe('declined')
  expect(await readFile(output, 'utf8')).toBe('Keep this text')
  expect(await search(options)).toEqual([])
})

test('deleting download history notifies the manager once and leaves a live transfer running', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const profileId = (await d.snapshot()).profiles[0].id
    const { options } = await manager(d, profileId)
    await d.guestClick('#file')
    await expect
      .poll(() => search(options))
      .toMatchObject([{ state: 'in_progress', bytesReceived: 64000 }])
    const [{ id }] = await search(options)
    const remove = () =>
      d.page.evaluate(
        (profileId) => window.arc.request('clear', { profileId, kinds: ['downloads'] }),
        profileId,
      )
    await remove()
    expect(await search(options, id)).toMatchObject([{ state: 'in_progress' }])
    finish()
    await expect.poll(() => search(options, id)).toMatchObject([{ state: 'complete', fileSize: 160000 }])
    await remove()
    await remove()
    await expect
      .poll(async () => (await events(options)).filter(([kind]: [string]) => kind === 'erased'))
      .toEqual([['erased', id]])
    expect(await search(options, id)).toEqual([])
    expect((await readFile(join(d.profile, 'Guide.txt'))).length).toBe(160000)
  })
})

async function optionalManager(d: Desktop) {
  const { options } = await manager(d, (await d.snapshot()).profiles[0].id, 'optional', true)
  const grant = { permissions: ['downloads'] }
  const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Transfer manager”?' })
  const review = async (choice: 'Allow' | 'Cancel') => {
    const pending = options.evaluate((grant) => chrome.runtime.sendMessage(grant), grant)
    await expect(sheet).toContainText('downloads ·')
    await expect(sheet).toContainText('Imported downloads stay private')
    if (choice === 'Cancel') await d.snap(test.info().outputPath('optional-downloads.png'))
    await sheet.getByRole('button', { name: choice, exact: true }).click()
    expect(await pending).toBe(choice === 'Allow')
  }
  const remove = async () => {
    expect(await options.evaluate((grant) => chrome.permissions.remove(grant), grant)).toBe(true)
  }
  return { options, review, remove }
}

test('optional downloads start after review and stop reporting to both the page and worker on removal', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const { options, review, remove } = await optionalManager(d)
    const worker = (id: number) => options.evaluate((id) => chrome.runtime.sendMessage(id), id)
    await expect(search(options)).rejects.toThrow(/downloads permission/i)
    await review('Cancel')
    await expect(search(options)).rejects.toThrow(/downloads permission/i)
    await review('Allow')
    expect(await search(options)).toEqual([])
    await d.guestClick('#file')
    await expect.poll(() => search(options)).toHaveLength(1)
    const [{ id }] = await search(options)
    await expect
      .poll(() => worker(id))
      .toMatchObject({ seen: [id], rows: [{ id, filename: 'Guide.txt' }] })
    await expect.poll(() => events(options)).toContainEqual(['created', expect.objectContaining({ id })])
    await remove()
    await expect(options.evaluate((id) => chrome.downloads.cancel(id), id)).rejects.toThrow(
      /downloads permission/i,
    )
    await expect(options.evaluate((id) => chrome.downloads.getFileIcon(id), id)).rejects.toThrow(
      /downloads permission/i,
    )
    const changes = () => options.evaluate(() => chrome.runtime.sendMessage('changes'))
    const priorWorker = await changes()
    const prior = await events(options)
    finish()
    await expect(d.page.locator('.download-bin')).toHaveAttribute('data-state', 'completed')
    expect(await events(options)).toEqual(prior)
    expect(await worker(id)).toEqual({ seen: [id] })
    expect(await changes()).toEqual(priorWorker)
    await review('Allow')
    await expect.poll(() => worker(id)).toMatchObject({ seen: [id], rows: [{ id, state: 'complete' }] })
    await expect(options.evaluate((id) => chrome.downloads.erase({ id }), id)).resolves.toEqual([id])
    await expect.poll(() => events(options)).toContainEqual(['erased', id])
    expect(await readFile(join(d.profile, 'Guide.txt'), 'utf8')).toHaveLength(160000)
  })
})

test('restoring optional access cannot revive a Save sheet from a previous download grant', async ({
  desktop: d,
}) => {
  await transfers(d, async (_, requests) => {
    const { options, review, remove } = await optionalManager(d)
    await review('Allow')
    const url = await d.guest<string>('document.querySelector("#file").href')
    const output = join(d.profile, 'Former.txt')
    await d.app.evaluate(({ dialog }, output) => {
      dialog.showSaveDialog = async () =>
        new Promise((resolve) =>
          Reflect.set(globalThis, 'acceptOldFile', () => resolve({ canceled: false, filePath: output })),
        )
    }, output)
    const pending = options.evaluate(
      (url) => chrome.downloads.download({ url }).catch((e) => e.message),
      url,
    )
    await expect.poll(() => d.app.evaluate(() => Reflect.has(globalThis, 'acceptOldFile'))).toBe(true)
    await remove()
    await review('Allow')
    await d.app.evaluate(() => Reflect.get(globalThis, 'acceptOldFile')())
    expect(await pending).toMatch(/cancelled|permission/i)
    expect(requests()).toBe(0)
    expect(await events(options)).toEqual([])
    expect(await search(options)).toEqual([])
  })
})

test('download managers reveal only the original file and selected Profile folder', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  await d.app.evaluate(({ app, shell }, dir) => {
    app.setPath('downloads', dir)
    const actions: string[][] = []
    Reflect.set(globalThis, 'testReveals', actions)
    shell.showItemInFolder = (path) => {
      actions.push(['show', path])
    }
    shell.openPath = async (path) => {
      actions.push(['folder', path])
      return ''
    }
  }, d.profile)
  const actions = () => d.app.evaluate(() => Reflect.get(globalThis, 'testReveals') as string[][])
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await manager(d, personal.id, true, true)
  const other = await manager(d, studio.id)
  await first.options.evaluate(() => {
    chrome.downloads.onChanged.addListener((delta) => {
      if (delta.state?.current === 'complete') chrome.downloads.show(delta.id)
    })
  })
  await d.guestClick('#file')
  const file = join(d.profile, 'Rome.txt')
  await expect.poll(actions).toEqual([['show', file]])
  const [row] = await search(first.options)
  expect(JSON.stringify(row)).not.toContain(d.profile)
  expect(
    await first.options.evaluate(() => {
      const show = chrome.downloads.show
      return [[-1], [0.25], [2147483648], [1, () => {}]].map((args) => {
        try {
          return typeof Reflect.apply(show, chrome.downloads, args)
        } catch (error) {
          return error instanceof TypeError
        }
      })
    }),
  ).toEqual(['undefined', true, true, true])
  const chosen = join(d.profile, 'City guides')
  await mkdir(chosen)
  await d.app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, chosen)
  await d.page.evaluate(
    (profileId) => window.arc.request('chooseDownloadPath', { profileId }),
    personal.id,
  )
  await other.options.evaluate((id) => {
    chrome.downloads.show(id)
    chrome.downloads.showDefaultFolder()
  }, row.id)
  await expect(other.options.evaluate((id) => chrome.downloads.removeFile(id), row.id)).rejects.toThrow(
    'Invalid downloadId',
  )
  const absent = ['changed', { id: row.id, exists: { previous: true, current: false } }]
  const restored = ['changed', { id: row.id, exists: { previous: false, current: true } }]
  const availability = async () =>
    (await events(first.options)).filter(
      (event: unknown[]) =>
        Array.isArray(event) &&
        event[0] === 'changed' &&
        Object.keys(event[1] as object).length === 2 &&
        Object.hasOwn(event[1] as object, 'exists'),
    )
  await rename(file, file + '.moved')
  await Promise.all([search(first.options), search(first.options, row.id)])
  await expect.poll(availability).toEqual([absent])
  await rename(file + '.moved', file)
  expect(await search(first.options)).toMatchObject([{ exists: true }])
  await expect.poll(availability).toEqual([absent, restored])
  await writeFile(file, 'A new document')
  await expect.poll(() => search(first.options)).toMatchObject([{ exists: false }])
  await expect.poll(availability).toEqual([absent, restored, absent])
  expect(await events(other.options)).toEqual([])
  expect(await first.options.evaluate((id) => chrome.downloads.show(id), row.id)).toBeUndefined()
  // The reveal methods return immediately. Poll a call through the worker
  // as a barrier and ensure neither blocked request reached the OS.
  await expect
    .poll(async () => {
      if ((await actions()).length === 1)
        await first.options.evaluate(() => chrome.runtime.sendMessage('folder'))
      return (await actions()).length
    })
    .toBe(2)
  expect(await actions()).toEqual([
    ['show', file],
    ['folder', chosen],
  ])
})

async function openFileQuestion(
  d: Desktop,
  opening: boolean | 'optional' = true,
  optionalDownloads = false,
) {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  const { options } = await manager(d, profile, optionalDownloads ? 'optional' : true, true, opening)
  if (optionalDownloads) {
    const pending = options.evaluate(() => chrome.runtime.sendMessage({ permissions: ['downloads'] }))
    const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Transfer manager”?' })
    await expect(sheet).toContainText('ask to move a file to the Trash')
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
    expect(await pending).toBe(true)
  }
  await d.app.evaluate(({ dialog, shell }) => {
    const opened: string[] = []
    const trashed: string[] = []
    const prompts: Electron.MessageBoxOptions[] = []
    Reflect.set(globalThis, 'fileQuestions', { opened, trashed, prompts })
    // Exercise the system boundary without using the Mac's Trash. The test
    // moves only its own synthetic download within the temporary profile.
    shell.trashItem = async (path) => {
      trashed.push(path)
      const ok = await new Promise<boolean>((resolve) => Reflect.set(globalThis, 'finishTrash', resolve))
      if (!ok) throw Error('Trash unavailable for ' + path)
    }
    shell.openPath = async (path) => {
      opened.push(path)
      return ''
    }
    dialog.showMessageBox = async (
      owner: Electron.BaseWindow | Electron.MessageBoxOptions,
      params?: Electron.MessageBoxOptions,
    ) => {
      prompts.push(params ?? (owner as Electron.MessageBoxOptions))
      const response = await new Promise<number>((resolve) =>
        Reflect.set(globalThis, 'decideOpen', resolve),
      )
      return { response, checkboxChecked: false }
    }
  })
  const results = () =>
    d.app.evaluate(
      () =>
        Reflect.get(globalThis, 'fileQuestions') as {
          opened: string[]
          trashed: string[]
          prompts: Electron.MessageBoxOptions[]
        },
    )
  const answer = async (n: number, response: number) => {
    await expect.poll(async () => (await results()).prompts).toHaveLength(n)
    await d.app.evaluate((_, a) => {
      ;(Reflect.get(globalThis, 'decideOpen') as (n: number) => void)(a)
    }, response)
  }
  await d.guestClick('#file')
  await expect.poll(() => search(options)).toMatchObject([{ filename: 'Rome.txt', exists: true }])
  const [{ id }] = await search(options)
  const click = async () => {
    await focusNativeWindow(d, options)
    await options.getByText('Transfer details').click()
  }
  // The installed Chrome types still describe open as void. Current
  // Chrome returns a Promise, or invokes a callback with runtime.lastError.
  const worker = () => options.evaluate((open) => chrome.runtime.sendMessage({ open }), id)
  const page = () =>
    options.evaluate(async (id) => {
      const open = chrome.downloads.open as unknown as (id: number) => Promise<void>
      return open(id).then(
        () => 'opened',
        (e) => String(e.message),
      )
    }, id)
  return { id, options, click, page, worker, results, answer, path: join(d.profile, 'Rome.txt') }
}

test('a download needs a fresh action and a one-time decision before opening in its default app', async ({
  desktop: d,
}) => {
  const file = await openFileQuestion(d)
  expect(await file.page()).toMatch(/user gesture/)
  await file.click()
  const cancel = file.worker()
  await file.answer(1, 0)
  expect(await cancel).toMatch(/cancelled/)
  expect(await file.worker()).toMatch(/user gesture/)
  expect(await file.results()).toMatchObject({
    prompts: [
      {
        message: 'Allow “Transfer manager” to open “Rome.txt”?',
        detail: 'This file from ' + new URL(d.url).origin + ' will open in its default app.',
        buttons: ['Cancel', 'Open Once'],
        cancelId: 0,
        defaultId: 0,
      },
    ],
    opened: [],
  })
  await file.click()
  const approve = file.page()
  await file.answer(2, 1)
  expect(await approve).toBe('opened')
  expect(await file.page()).toMatch(/user gesture/)
  await chmod(file.path, 0o700)
  await file.click()
  expect(await file.page()).toMatch(/can’t be opened/)
  await chmod(file.path, 0o600)
  // Deliver the key through the native input route. DevTools' synthetic
  // key dispatch can bypass the browser's before-input-event.
  const window = await d.app.browserWindow(file.options)
  try {
    await window.evaluate(({ webContents }) => {
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
    })
  } finally {
    await window.dispose()
  }
  const replaced = file.worker()
  await expect.poll(async () => (await file.results()).prompts).toHaveLength(3)
  await writeFile(file.path, 'A new document')
  await file.answer(3, 1)
  expect(await replaced).toMatch(/can’t be opened/)
  expect((await file.results()).opened).toEqual([file.path])
})

test('downloads.open is independent from downloads and a revoked grant closes the request', async ({
  desktop: d,
}) => {
  const file = await openFileQuestion(d, 'optional')
  const permission = { permissions: ['downloads.open'] }
  await file.click()
  expect(await file.page()).toMatch(/downloads.open permission/)
  await focusNativeWindow(d, d.page)
  const review = file.options.evaluate((p) => chrome.runtime.sendMessage(p), permission)
  const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Transfer manager”?' })
  await expect(sheet).toContainText('downloads.open · Ask you to open')
  await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await review).toBe(true)
  expect(await file.page()).toMatch(/user gesture/)
  await file.click()
  const pending = file.worker()
  await expect.poll(async () => (await file.results()).prompts).toHaveLength(1)
  expect(await file.options.evaluate((p) => chrome.permissions.remove(p), permission)).toBe(true)
  await file.answer(1, 1)
  expect(await pending).toMatch(/can’t be opened/)
  expect(await search(file.options)).toMatchObject([{ filename: 'Rome.txt', exists: true }])
  expect((await file.results()).opened).toEqual([])
})

test('downloads.removeFile asks once, moves only the chosen file and keeps its history', async ({
  desktop: d,
}) => {
  const file = await openFileQuestion(d, false)
  const { id, options, path } = file
  const trash = () => options.evaluate((trash) => chrome.runtime.sendMessage({ trash }), id)
  const done = (ok: boolean) =>
    d.app.evaluate((_, ok) => {
      ;(Reflect.get(globalThis, 'finishTrash') as (ok: boolean) => void)(ok)
    }, ok)
  expect(await trash()).toEqual([[], expect.stringMatching(/user gesture/)])
  await expect(options.evaluate((id) => chrome.downloads.acceptDanger(id), id)).rejects.toThrow(
    'Download must be in progress',
  )
  await expect(options.evaluate((id) => chrome.downloads.removeFile(id + 1), id)).rejects.toThrow(
    'Invalid downloadId',
  )
  expect(
    await options.evaluate(() => {
      const remove = chrome.downloads.removeFile
      return [[1.5], [2147483648], [1, 'ok'], [1, () => {}, 1]].map((args) => {
        try {
          return typeof Reflect.apply(remove, chrome.downloads, args)
        } catch (error) {
          return error instanceof TypeError
        }
      })
    }),
  ).toEqual([true, true, true, true])
  await file.click()
  const cancel = trash()
  await file.answer(1, 0)
  expect(await cancel).toEqual([[], 'Removal cancelled.'])
  expect(await trash()).toEqual([[], expect.stringMatching(/user gesture/)])
  expect(await file.results()).toMatchObject({
    prompts: [
      {
        type: 'warning',
        message: 'Allow “Transfer manager” to move “Rome.txt” to the Trash?',
        detail: expect.stringContaining(new URL(d.url).origin),
        buttons: ['Cancel', 'Move to Trash'],
        cancelId: 0,
        defaultId: 0,
      },
    ],
    opened: [],
    trashed: [],
  })
  expect((await file.results()).prompts[0].detail).toContain(path)

  await file.click()
  const fail = options.evaluate(
    (id) =>
      chrome.downloads.removeFile(id).then(
        () => 'success',
        (e) => e.message,
      ),
    id,
  )
  await file.answer(2, 1)
  await expect.poll(async () => (await file.results()).trashed).toEqual([path])
  await done(false)
  expect(await fail).toBe('Unable to remove file')
  expect(await search(options)).toMatchObject([{ id, exists: true }])
  const content = await readFile(path)
  await file.click()
  const approved = trash()
  await file.answer(3, 1)
  await expect.poll(async () => (await file.results()).trashed).toEqual([path, path])
  const saved = join(d.profile, 'Moved.txt')
  await rename(path, saved)
  await done(true)
  expect(await approved).toEqual([[], null])
  expect(await readFile(saved)).toEqual(content)
  const delta = { id, exists: { previous: true, current: false } }
  await expect.poll(() => events(options)).toContainEqual(['changed', delta])
  expect(await options.evaluate(() => chrome.runtime.sendMessage('changes'))).toContainEqual(delta)
  expect(await search(options)).toMatchObject([{ id, state: 'complete', exists: false }])
  expect(await options.evaluate(() => chrome.downloads.search({ exists: true }))).toEqual([])
  expect(await events(options)).not.toContainEqual(['erased', id])
  await file.click()
  expect(await trash()).toEqual([[], 'Unable to remove file'])
  expect((await file.results()).prompts).toHaveLength(3)
  expect(await options.evaluate((id) => chrome.downloads.erase({ id, exists: false }), id)).toEqual([id])
  await expect.poll(() => events(options)).toContainEqual(['erased', id])
  expect(await readFile(saved)).toEqual(content)
})

test('downloads.removeFile cannot reuse an open action, a changed document or a withdrawn grant', async ({
  desktop: d,
}) => {
  const file = await openFileQuestion(d, true, true)
  const { id, options } = file
  const trash = () => options.evaluate((trash) => chrome.runtime.sendMessage({ trash }), id)
  await file.click()
  const open = file.worker()
  await file.answer(1, 0)
  expect(await open).toMatch(/cancelled/)
  expect(await trash()).toEqual([[], expect.stringMatching(/user gesture/)])
  await file.click()
  const edited = trash()
  await expect.poll(async () => (await file.results()).prompts).toHaveLength(2)
  const inFolder = file.path + '.original'
  await rename(file.path, inFolder)
  await writeFile(file.path, 'My new document')
  await file.answer(2, 1)
  expect(await edited).toEqual([[], 'Unable to remove file'])
  expect(await readFile(file.path, 'utf8')).toBe('My new document')
  await rename(file.path, file.path + '.new')
  await rename(inFolder, file.path)
  await file.click()
  const denied = trash()
  await expect.poll(async () => (await file.results()).prompts).toHaveLength(3)
  expect(await options.evaluate(() => chrome.permissions.remove({ permissions: ['downloads'] }))).toBe(
    true,
  )
  await file.answer(3, 1)
  expect(await denied).toEqual([[], 'Unable to remove file'])
  expect(await trash()).toEqual([[], expect.stringMatching(/downloads permission/)])
  expect(await file.results()).toMatchObject({ opened: [], trashed: [] })
  expect((await readFile(file.path)).length).toBeGreaterThan(0)
})

test('a filename listener sees the original name before an automatic download and the first suggestion wins', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const received = join(d.profile, 'Lecture.txt')
    await writeFile(received, 'original')
    const registered = await options.evaluate(() => {
      const event = chrome.downloads.onDeterminingFilename
      const first: Parameters<typeof event.addListener>[0] = (item, suggest) => {
        Reflect.get(window, 'transfers').push(['proposed', item])
        suggest({ filename: 'Lecture.txt' })
        suggest({ filename: 'Later.txt' })
      }
      event.addListener(first)
      return [event.hasListeners(), event.hasListener(first)]
    })
    expect(registered).toEqual([true, true])
    await d.guestClick('#file')
    await expect
      .poll(() => events(options), { timeout: 5000 })
      .toContainEqual(['proposed', expect.objectContaining({ filename: 'Guide.txt' })])
    await expect
      .poll(() => search(options))
      .toMatchObject([{ filename: 'Lecture (1).txt', state: 'in_progress' }])
    const [{ id }] = await search(options)
    expect(await events(options)).toMatchObject([
      ['created', { id, filename: '', state: 'in_progress' }],
      ['proposed', { id, filename: 'Guide.txt', mime: 'text/plain', exists: true }],
      ['changed', { id, filename: { previous: '', current: 'Lecture (1).txt' } }],
    ])
    finish()
    await expect
      .poll(() => search(options, id))
      .toMatchObject([{ state: 'complete', filename: 'Lecture (1).txt' }])
    expect(requests()).toBe(1)
    expect(await readFile(received, 'utf8')).toBe('original')
    expect((await readFile(join(d.profile, 'Lecture (1).txt'))).length).toBe(160000)
    expect(JSON.stringify(await events(options))).not.toContain(d.profile)
    expect((await events(options)).filter(([name]: string[]) => name === 'created')).toHaveLength(1)
  })
})

test('a background filename suggestion waits for the Save sheet and the user’s name wins, even after the response finishes', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id, true, 'naming')
    const output = join(d.profile, 'My name.txt')
    await d.app.evaluate(({ dialog }, output) => {
      dialog.showSaveDialog = async (_, options?: Electron.SaveDialogOptions) => {
        Reflect.set(globalThis, 'question', options)
        return new Promise((resolve) =>
          Reflect.set(globalThis, 'approveSave', () => resolve({ canceled: false, filePath: output })),
        )
      }
    }, output)
    await d.guestClick('#file')
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'question')))
      .toMatchObject({
        defaultPath: join(d.profile, 'Suggested.txt'),
        message: 'Filename suggested by Transfer manager',
      })
    finish()
    const [{ id }] = await search(options)
    expect(await search(options, id)).toMatchObject([{ filename: '', state: 'in_progress' }])
    for (const file of ['Suggested.txt', 'Guide.txt', 'My name.txt'])
      await expect(readFile(join(d.profile, file))).rejects.toMatchObject({ code: 'ENOENT' })
    await d.app.evaluate(() => Reflect.get(globalThis, 'approveSave')())
    await expect
      .poll(() => search(options, id))
      .toMatchObject([{ id, filename: 'My name.txt', state: 'complete' }])
    expect((await readFile(output)).length).toBe(160000)
    expect(requests()).toBe(1)
    expect((await events(options)).filter(([name]: string[]) => name === 'created')).toHaveLength(1)
  })
})

test('withdrawing downloads while a filename is pending invalidates delayed replies and restores the server name', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options, review, remove } = await optionalManager(d)
    await options.evaluate(() => {
      chrome.downloads.onDeterminingFilename.addListener((_, suggest) => {
        Reflect.set(window, 'lateName', () => suggest({ filename: 'Delayed.txt' }))
        return true
      })
    })
    await review('Allow')
    await d.guestClick('#file')
    await expect.poll(() => options.evaluate(() => Reflect.has(window, 'lateName'))).toBe(true)
    const [{ id }] = await search(options)
    await remove()
    await options.evaluate(() => Reflect.get(window, 'lateName')())
    finish()
    await expect
      .poll(async () =>
        readFile(join(d.profile, 'Guide.txt')).then(
          (f) => f.length,
          () => 0,
        ),
      )
      .toBe(160000)
    await review('Allow')
    await expect
      .poll(() => search(options, id))
      .toMatchObject([{ id, filename: 'Guide.txt', state: 'complete' }])
    await expect(readFile(join(d.profile, 'Delayed.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(requests()).toBe(1)
  })
})

test('a silent download listener releases the server name and can unsubscribe', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const ready = await options.evaluate(() => {
      const event = chrome.downloads.onDeterminingFilename
      const first = () => {
        event.removeListener(first)
        Reflect.set(window, 'detached', !event.hasListeners() && !event.hasListener(first))
      }
      event.addListener(first)
      try {
        event.addListener(() => {})
      } catch (e) {
        return String(e)
      }
      return ''
    })
    expect(ready).toContain('Too many listeners')
    await d.guestClick('#file')
    await expect.poll(() => options.evaluate(() => Reflect.get(window, 'detached'))).toBe(true)
    finish()
    await expect
      .poll(() => search(options))
      .toMatchObject([{ filename: 'Guide.txt', state: 'complete' }])
  })
})

test('a canceled filename suggestion has no destination and cannot publish its bytes on a late reply', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    await options.evaluate(() => {
      chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
        Reflect.set(window, 'cancelNaming', async () => {
          await chrome.downloads.cancel(item.id)
          suggest({ filename: 'Late file.txt' })
        })
        return true
      })
    })
    await d.guestClick('#file')
    await expect.poll(() => options.evaluate(() => Reflect.has(window, 'cancelNaming'))).toBe(true)
    finish()
    const [{ id }] = await search(options)
    await options.evaluate(() => Reflect.get(window, 'cancelNaming')())
    await expect
      .poll(() => events(options))
      .toContainEqual([
        'changed',
        expect.objectContaining({ id, error: expect.objectContaining({ current: 'USER_CANCELED' }) }),
      ])
    expect(await search(options, id)).toEqual([])
    for (const file of ['Guide.txt', 'Late file.txt'])
      await expect(readFile(join(d.profile, file))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(requests()).toBe(1)
  })
})

test('the most recently loaded download manager wins even when an older extension answers last', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const profile = (await d.snapshot()).profiles[0].id
    const install = async (name: string) => {
      const { options } = await manager(d, profile, true, false, false, name)
      await options.evaluate((name) => {
        chrome.downloads.onDeterminingFilename.addListener((_, suggest) => {
          if (name === 'Earlier') {
            Reflect.set(window, 'release', () => suggest({ filename: 'Earlier.txt' }))
            return true
          }
          suggest({ filename: 'Recent.txt' })
          Reflect.set(window, 'sent', true)
          return false
        })
      }, name)
      return options
    }
    const earlier = await install('Earlier')
    const recent = await install('Recent')
    await d.guestClick('#file')
    await expect.poll(() => recent.evaluate(() => Reflect.get(window, 'sent'))).toBe(true)
    await expect.poll(() => earlier.evaluate(() => Reflect.has(window, 'release'))).toBe(true)
    const [{ id }] = await search(earlier)
    expect(await search(recent, id)).toMatchObject([{ filename: '', state: 'in_progress' }])
    finish()
    await earlier.evaluate(() => Reflect.get(window, 'release')())
    for (const manager of [earlier, recent]) {
      await expect
        .poll(() => search(manager, id))
        .toMatchObject([{ id, filename: 'Recent.txt', state: 'complete' }])
      expect((await events(manager)).filter(([name]: string[]) => name === 'created')).toHaveLength(1)
    }
    expect(requests()).toBe(1)
    await expect(readFile(join(d.profile, 'Earlier.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

test('an extension overwrite hint requires a native decision and declining keeps the original file', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const earlier = join(d.profile, 'Existing.txt')
    await writeFile(earlier, 'Original file')
    await options.evaluate(() => {
      chrome.downloads.onDeterminingFilename.addListener((_, suggest) => {
        suggest({ filename: 'Existing.txt', conflictAction: 'overwrite' })
      })
    })
    await d.app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async (_, options?: Electron.SaveDialogOptions) => {
        Reflect.set(globalThis, 'question', options)
        return new Promise((resolve) =>
          Reflect.set(globalThis, 'dismissFile', () => resolve({ canceled: true, filePath: '' })),
        )
      }
    })
    await d.guestClick('#file')
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'question')))
      .toMatchObject({
        defaultPath: join(d.profile, 'Existing (1).txt'),
        message: 'Filename suggested by Transfer manager',
      })
    finish()
    const [{ id }] = await search(options)
    await d.app.evaluate(() => Reflect.get(globalThis, 'dismissFile')())
    await expect.poll(() => search(options, id)).toEqual([])
    expect(await readFile(earlier, 'utf8')).toBe('Original file')
    for (const name of ['Guide.txt', 'Existing (1).txt'])
      await expect(readFile(join(d.profile, name))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(requests()).toBe(1)
  })
})

test('an extension can suggest subfolders, with no transfer or new default without approval', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const url = await d.guest<string>('document.querySelector("#file").href')
    const root = await realpath(d.profile)
    const folder = join(root, 'Travel', 'Rome 2026')
    const file = join(folder, 'Image.txt')
    await mkdir(join(root, 'Travel'))
    await d.app.evaluate(({ dialog }) => {
      const questions: Electron.MessageBoxOptions[] = []
      const saves: Electron.SaveDialogOptions[] = []
      Reflect.set(globalThis, 'reviews', { questions, saves })
      dialog.showMessageBox = async (_win, options?: Electron.MessageBoxOptions) => {
        questions.push(options!)
        return { response: questions.length === 1 ? 0 : 1, checkboxChecked: false }
      }
      dialog.showSaveDialog = async (_win, options?: Electron.SaveDialogOptions) => {
        saves.push(options!)
        const allow = saves.length === 2
        return { canceled: !allow, filePath: allow ? options!.defaultPath! : '' }
      }
    })
    const start = (filename = 'Travel/Rome 2026/Image.txt') =>
      options.evaluate(
        async ({ url, filename }) => {
          try {
            return await chrome.downloads.download({ url, filename })
          } catch {
            return 'cancelled'
          }
        },
        { url, filename },
      )
    const reviews = () => d.app.evaluate(() => Reflect.get(globalThis, 'reviews'))
    expect(await start()).toBe('cancelled')
    expect(await readdir(join(root, 'Travel'))).toEqual([])
    expect(await reviews()).toMatchObject({
      questions: [
        {
          message: 'Create folders for this download?',
          detail: expect.stringContaining('Travel / Rome 2026'),
          defaultId: 0,
          cancelId: 0,
        },
      ],
      saves: [],
    })
    expect((await reviews()).questions[0].detail).toContain(
      new URL(url).origin + ' requested by “Transfer manager”',
    )
    expect(await start()).toBe('cancelled')
    expect((await reviews()).saves[0].defaultPath).toBe(file)
    expect(await readdir(join(root, 'Travel'))).toEqual([])
    expect(requests()).toBe(0)
    await mkdir(folder)
    await writeFile(file, 'Keep')
    const id = await start()
    expect(id).toBeGreaterThan(0)
    if (typeof id !== 'number') throw Error('Missing download')
    expect(requests()).toBe(1)
    finish()
    const output = join(folder, 'Image (1).txt')
    await expect
      .poll(() => search(options, id))
      .toMatchObject([{ filename: 'Image (1).txt', state: 'complete' }])
    expect(await readFile(file, 'utf8')).toBe('Keep')
    expect(await readFile(output, 'utf8')).toBe('A'.repeat(64000) + 'B'.repeat(96000))
    expect(JSON.stringify(await events(options))).not.toContain('Rome 2026')
    expect(await start('Another.txt')).toBe('cancelled')
    const { questions, saves } = await reviews()
    expect(questions).toHaveLength(2)
    expect(saves.map((item: Electron.SaveDialogOptions) => item.defaultPath)).toEqual([
      file,
      output,
      join(d.profile, 'Another.txt'),
    ])
    expect(requests()).toBe(1)
  })
})

test('changing a suggested parent folder after approval cannot redirect the incoming file', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const url = await d.guest<string>('document.querySelector("#file").href')
    const root = await realpath(d.profile)
    const folder = join(root, 'Photos')
    const held = join(root, 'Held')
    await mkdir(folder)
    await d.app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async (_win, options?: Electron.SaveDialogOptions) => ({
        canceled: false,
        filePath: options!.defaultPath!,
      })
    })
    const id = await options.evaluate(
      (url) => chrome.downloads.download({ url, filename: 'Photos/Spring.txt' }),
      url,
    )
    expect(requests()).toBe(1)
    await rename(folder, held)
    await mkdir(folder)
    finish()
    await expect.poll(() => search(options, id)).toMatchObject([{ state: 'interrupted' }])
    expect(await readdir(folder)).toEqual([])
    expect(await readdir(held)).toEqual([])
  })
})

test('the user picks the file when an extension suggests replacement in a subfolder', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = await realpath(d.profile)
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), root)
  await d.open()
  await d.ready('Hotel de Russie')
  const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
  const output = join(root, 'Holiday', 'Outline.txt')
  await d.app.evaluate(({ dialog }) => {
    const confirmed: Electron.SaveDialogOptions[] = []
    Reflect.set(globalThis, 'filesAsked', confirmed)
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    dialog.showSaveDialog = async (_win, opts?: Electron.SaveDialogOptions) => {
      confirmed.push(opts!)
      const cancel = confirmed.length === 2
      return { canceled: cancel, filePath: cancel ? '' : opts!.defaultPath! }
    }
  })
  const start = () =>
    options.evaluate(async (url) => {
      try {
        return await chrome.downloads.download({
          url,
          filename: 'Holiday/Outline.txt',
          conflictAction: 'overwrite',
          saveAs: false,
        })
      } catch {
        return 'cancelled'
      }
    }, d.url + 'download')
  const first = await start()
  expect(first).toBeGreaterThan(0)
  await expect
    .poll(() => search(options, Number(first)))
    .toMatchObject([{ filename: 'Outline.txt', state: 'complete' }])
  expect(await readFile(output, 'utf8')).toBe('Travel journal')
  await writeFile(output, 'Keep my edits')
  expect(await start()).toBe('cancelled')
  expect(await readFile(output, 'utf8')).toBe('Keep my edits')
  expect(await search(options)).toHaveLength(1)
  const replacement = await start()
  expect(replacement).toBeGreaterThan(0)
  await expect
    .poll(() => search(options, Number(replacement)))
    .toMatchObject([{ filename: 'Outline.txt', state: 'complete' }])
  expect(await readFile(output, 'utf8')).toBe('Travel journal')
  expect(await readdir(join(root, 'Holiday'))).toEqual(['Outline.txt'])
  const choices: Electron.SaveDialogOptions[] = await d.app.evaluate(() =>
    Reflect.get(globalThis, 'filesAsked'),
  )
  expect(choices.map((c) => c.defaultPath)).toEqual([output, output, output])
  for (const choice of choices) {
    expect(choice.message).toContain('Transfer manager')
    expect(choice.message).toContain('replace')
    expect(choice.properties).toContain('showOverwriteConfirmation')
  }
})

test('page downloads honor a manager’s subfolder only after saving, and keep local directories private', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish, requests) => {
    const { options } = await manager(d, (await d.snapshot()).profiles[0].id)
    const root = await realpath(d.profile)
    const folder = join(root, 'Lectures', 'Art 50%')
    await d.app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async (_win, opts?: Electron.SaveDialogOptions) => {
        Reflect.set(globalThis, 'nestedChoice', opts)
        return new Promise((resolve) =>
          Reflect.set(globalThis, 'saveNested', () =>
            resolve({ canceled: false, filePath: opts!.defaultPath! }),
          ),
        )
      }
    })
    await options.evaluate(() => {
      chrome.downloads.onDeterminingFilename.addListener((_, suggest) => {
        suggest({ filename: 'Lectures/Art 50%/Sketch.txt', conflictAction: 'uniquify' })
      })
    })
    await d.guestClick('#file')
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'nestedChoice')))
      .toMatchObject({
        defaultPath: join(folder, 'Sketch.txt'),
        message: 'Filename suggested by Transfer manager',
      })
    finish()
    // The server can finish while the native picker still owns the file.
    expect(await readdir(folder)).toEqual([])
    await d.app.evaluate(() => Reflect.get(globalThis, 'saveNested')())
    await expect
      .poll(() => search(options))
      .toMatchObject([{ filename: 'Sketch.txt', state: 'complete' }])
    expect((await readFile(join(folder, 'Sketch.txt'))).length).toBe(160000)
    expect(requests()).toBe(1)
    const all = JSON.stringify(await events(options))
    expect(all).not.toContain('Lectures')
    expect(all).not.toContain(d.profile)
  })
})

test('revoking a download manager while its proposed folders await approval leaves the disk unchanged', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const { options, review, remove } = await optionalManager(d)
    await options.evaluate(() => {
      chrome.downloads.onDeterminingFilename.addListener((_, suggest) => {
        suggest({ filename: 'Reading/Itinerary.txt' })
      })
    })
    await review('Allow')
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () =>
        new Promise((resolve) =>
          Reflect.set(globalThis, 'approveFolders', () =>
            resolve({ response: 1, checkboxChecked: false }),
          ),
        )
      dialog.showSaveDialog = async () => {
        Reflect.set(globalThis, 'staleSave', true)
        return { canceled: true, filePath: '' }
      }
    })
    await d.guestClick('#file')
    await expect.poll(() => d.app.evaluate(() => Reflect.has(globalThis, 'approveFolders'))).toBe(true)
    await remove()
    finish()
    await d.app.evaluate(() => Reflect.get(globalThis, 'approveFolders')())
    await review('Allow')
    await expect.poll(() => search(options)).toEqual([])
    expect(await d.app.evaluate(() => Reflect.has(globalThis, 'staleSave'))).toBe(false)
    expect((await readdir(d.profile)).includes('Reading')).toBe(false)
  })
})

const downloadUI = (p: Page, enabled: boolean) =>
  p.evaluate((enabled) => chrome.downloads.setUiOptions({ enabled }), enabled)

const workerUI = (p: Page, enabled: boolean) =>
  p.evaluate((enabled) => chrome.runtime.sendMessage({ enabled }), enabled)

test('download UI control is shared by managers but never hides the Library or resumes an old grant', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const p = d.page
    const profileId = (await d.snapshot()).profiles[0].id
    const first = await manager(d, profileId, true, true, false, 'Transfer manager', 'optional')
    const second = await manager(d, profileId, true, true, false, 'Second manager', 'ui')
    const bin = p.locator('.download-bin')
    const grant = { permissions: ['downloads.ui'] }
    const denied = 'downloads.setUiOptions requires the "downloads.ui" permission'
    await expect(downloadUI(first.options, false)).rejects.toThrow(denied)
    expect(await workerUI(first.options, false)).toEqual([[], denied])
    const review = async () => {
      const answer = first.options.evaluate((p) => chrome.runtime.sendMessage(p), grant)
      const sheet = p.getByRole('dialog', { name: 'Allow additional access for “Transfer manager”?' })
      await expect(sheet).toContainText(
        'downloads.ui · Hide automatic download progress and previews in this Profile',
      )
      await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
      expect(await answer).toBe(true)
    }
    await review()
    await d.guestClick('#file')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    expect(await workerUI(first.options, false)).toEqual([[], null])
    await expect(bin).toHaveCount(0)
    await downloadUI(second.options, false)
    await expect(downloadUI(first.options, true)).rejects.toThrow(
      'Another extension has disabled the download UI',
    )
    await expect(bin).toHaveCount(0)
    await downloadUI(second.options, true)
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await downloadUI(first.options, false)
    await expect(bin).toHaveCount(0)
    expect(
      await first.options.evaluate((permissions) => chrome.permissions.remove(permissions), grant),
    ).toBe(true)
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await review()
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await downloadUI(second.options, false)
    await expect(bin).toHaveCount(0)
    await p.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { op: 'disable', id, profileId }),
      { profileId, id: second.id },
    )
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await downloadUI(first.options, false)
    await expect(bin).toHaveCount(0)
    finish()
    await expect
      .poll(() => search(first.options))
      .toMatchObject([{ state: 'complete', filename: 'Guide.txt' }])
    await expect(bin).toHaveCount(0)
    await p.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(p.getByRole('button', { name: /^Guide\.txt Download from / })).toBeVisible()
    expect(await readFile(join(d.profile, 'Guide.txt'), 'utf8')).toHaveLength(160000)
  })
})

test('the legacy download shelf uses the same Profile hold while downloads.ui and downloads remain separate', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const p = d.page
    const profileId = (await d.snapshot()).profiles[0].id
    const legacy = await manager(d, profileId, true, true, false, 'Classic manager', 'shelf')
    const modern = await manager(d, profileId, 'optional', true, false, 'Modern manager', 'ui')
    await expect(downloadUI(legacy.options, false)).rejects.toThrow('downloads.ui')
    await expect(downloadUI(modern.options, false)).rejects.toThrow('downloads permission')
    expect(
      await legacy.options.evaluate(() => {
        const bad: unknown[] = []
        for (const opts of [{}, { enabled: 4 }, { enabled: false, other: true }]) {
          try {
            chrome.downloads.setUiOptions(opts as chrome.downloads.UiOptions)
          } catch (e) {
            bad.push(e instanceof TypeError)
          }
        }
        return bad
      }),
    ).toEqual([true, true, true])
    const quiet = () =>
      p.evaluate(async () => (await window.arc.request('bootstrap', undefined)).quietDownloadProfiles)
    expect(await quiet()).toEqual([])
    expect(await legacy.options.evaluate(() => chrome.downloads.setShelfEnabled(false))).toBeUndefined()
    await expect.poll(quiet).toEqual([profileId])
    await d.guestClick('#file')
    await expect
      .poll(() => search(legacy.options))
      .toMatchObject([{ state: 'in_progress', filename: 'Guide.txt' }])
    await expect(p.locator('.download-bin,.download-flight')).toHaveCount(0)
    await legacy.options.evaluate(() => chrome.downloads.setShelfEnabled(true))
    await expect(p.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    finish()
    await expect.poll(() => search(legacy.options)).toMatchObject([{ state: 'complete' }])
  })
})

test.describe('manager presentation settings', () => {
  test.use({ mapSecureFixture: true })

  test('a hidden download indicator is local to one Profile and keeps blocked files visible', async ({
    desktop: d,
  }) => {
    await d.skip()
    await addStudioProfile(d)
    const p = d.page
    const [personal, studio] = (await d.snapshot()).profiles
    await d.app.evaluate(
      async ({ app, session }, { profile, dir }) => {
        app.setPath('downloads', dir)
        app.setPath('temp', dir)
        await session.fromPartition('persist:arc-' + profile).setProxy({
          mode: 'fixed_servers',
          proxyRules: '127.0.0.1:1',
          proxyBypassRules: 'openwrt',
        })
      },
      { profile: personal.id, dir: d.profile },
    )
    await d.open(d.url.replace('127.0.0.1', 'openwrt'))
    await d.ready('Hotel de Russie')
    const own = await manager(d, personal.id, true, false, false, 'Transfer manager', 'ui')
    const other = await manager(d, studio.id, true, false, false, 'Transfer manager', 'ui')
    await downloadUI(other.options, false)
    const quiet = () =>
      p.evaluate(async () => (await window.arc.request('bootstrap', undefined)).quietDownloadProfiles)
    expect(await quiet()).toEqual([studio.id])
    const bin = p.locator('.download-bin')
    await d.guestClick('#file')
    await expect(bin).toHaveAttribute('data-state', 'completed')
    await expect(bin).toHaveAttribute('data-file', 'Rome.txt')
    await downloadUI(own.options, false)
    await expect(bin).toHaveCount(0)
    await downloadUI(other.options, true)
    expect(await quiet()).toEqual([personal.id])
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.MessageBoxOptions
        Reflect.set(globalThis, 'reviewed', options.message)
        return { response: 0, checkboxChecked: false }
      }
    })
    await d.guest(`Object.assign(document.querySelector('#file'),{
      download:'Maps.zip', href:URL.createObjectURL(new Blob(['sample'],{type:'application/zip'}))
    });void 0`)
    await d.guestClick('#file')
    await expect(bin).toHaveAttribute('data-state', 'blocked')
    await downloadUI(own.options, true)
    await downloadUI(own.options, false)
    await expect(bin).toBeVisible()
    await p.getByRole('button', { name: 'Library', exact: true }).hover()
    const warning = p.getByRole('button', { name: 'Maps.zip, Insecure download blocked' })
    await expect(warning).toBeVisible()
    await warning.click()
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'reviewed')))
      .toBe('Insecure download blocked')
    await expect(bin).toHaveCount(0)
    expect(await readdir(d.profile)).not.toContain('Maps.zip')
    await expect
      .poll(() => search(own.options))
      .toMatchObject([{ filename: 'Rome.txt', state: 'complete' }])
  })
})
