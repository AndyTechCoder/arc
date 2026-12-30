import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function prepare(d: Desktop) {
  const files = join(d.profile, 'Received')
  const temp = join(d.profile, 'Temporary')
  await mkdir(files)
  await mkdir(temp)
  await d.skip()
  await d.app.evaluate(
    ({ app }, { files, temp }) => {
      app.setPath('downloads', files)
      app.setPath('temp', temp)
    },
    { files, temp },
  )
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`window.batch = names => {
    for(const [index,name] of names.entries()){
      const a = document.createElement('a')
      a.download=name
      a.href=URL.createObjectURL(new Blob(['Postcard '+index]))
      a.click()
    }
  };void 0`)
  return {
    files,
    temp,
    received: async () => (await readdir(files)).sort(),
    waiting: async () => (await readdir(temp)).filter((name) => name.startsWith('arc-pending-')).length,
    downloads: () =>
      d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads),
    prompt: d.page.locator('.permission'),
    origin: new URL(d.url).origin,
  }
}

test('one click starting three downloads gets one site prompt and preserves the exact generated files', async ({
  desktop: d,
}, info) => {
  const { files, received, waiting, downloads, prompt, origin } = await prepare(d)
  await d.guest(`document.querySelector('#file').onclick = event => {
    event.preventDefault()
    batch(['One.txt','Two.txt','Three.txt'])
  };void 0`)
  await d.guestClick('#file')
  await expect(prompt).toContainText('download multiple files')
  await expect.poll(waiting).toBe(2)
  await expect.poll(received).toEqual(['One.txt'])
  expect((await downloads()).map((f) => f.name)).toEqual(['One.txt'])
  await d.snap(info.outputPath('multiple-downloads.png'))
  await prompt.getByRole('button', { name: 'Allow' }).click()
  await expect.poll(received).toEqual(['One.txt', 'Three.txt', 'Two.txt'])
  await expect.poll(waiting).toBe(0)
  await expect
    .poll(async () => (await downloads()).filter((f) => f.state === 'completed').length)
    .toBe(3)
  for (const [index, file] of ['One.txt', 'Two.txt', 'Three.txt'].entries())
    expect(await readFile(join(files, file), 'utf8')).toBe('Postcard ' + index)
  expect((await d.snapshot()).profiles[0].sites[origin].permissions?.['automatic-downloads']).toBe(
    'allow',
  )
  await d.guest('batch(["One.txt","Two.txt"])')
  await expect.poll(received).toHaveLength(5)
  await expect(prompt).toHaveCount(0)
})

test('Not Now and navigation discard waiting items, and a fresh click still works', async ({
  desktop: d,
}) => {
  const { received, waiting, downloads, prompt, origin } = await prepare(d)
  await d.guest('batch(["City.txt","Sea.txt"])')
  await expect(prompt).toContainText('download multiple files')
  await expect.poll(waiting).toBe(1)
  await prompt.getByRole('button', { name: 'Not Now' }).click()
  await expect.poll(waiting).toBe(0)
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await d.guestClick('#file')
  await expect.poll(received).toEqual(['City.txt', 'Rome.txt'])
  await d.guest('batch(["Evening.txt"])')
  await expect(prompt).toContainText('download multiple files')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect.poll(waiting).toBe(0)
  await expect(prompt).toHaveCount(0)
  expect((await downloads()).map((f) => f.name).sort()).toEqual(['City.txt', 'Rome.txt'])
  await expect.poll(received).toEqual(['City.txt', 'Rome.txt'])
})

test('Allow Once keeps both files without replacing a preexisting download or granting future batches', async ({
  desktop: d,
}) => {
  const { files, received, waiting, prompt, origin } = await prepare(d)
  await writeFile(join(files, 'Travel.txt'), 'Personal notes')
  await d.guest('batch(["Travel.txt","Travel.txt"])')
  await expect.poll(waiting).toBe(1)
  await pick(d, prompt.getByLabel('Permission options'), ['Allow Once'], false, 'left')
  await expect.poll(received).toEqual(['Travel (1).txt', 'Travel (2).txt', 'Travel.txt'])
  expect(await readFile(join(files, 'Travel.txt'), 'utf8')).toBe('Personal notes')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await d.guest('batch(["Map.txt"])')
  await expect(prompt).toContainText('download multiple files')
  await pick(d, prompt.getByLabel('Permission options'), ['Block'], false, 'left')
  await expect.poll(waiting).toBe(0)
  await d.app.evaluate(({ webContents }, url) => {
    const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    guest.session.once('will-download', (event) =>
      Reflect.set(globalThis, 'downloadBlocked', event.defaultPrevented),
    )
  }, d.url)
  await d.guest('batch(["Blocked.txt"])')
  await expect.poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'downloadBlocked'))).toBe(true)
  // macOS may still have an unnamed staging file when will-download
  // returns. Require it to disappear, and check every surviving name.
  await expect.poll(received).toEqual(['Travel (1).txt', 'Travel (2).txt', 'Travel.txt'])
  await expect(prompt).toHaveCount(0)
  await d.open('arc://settings/content/automaticDownloads')
  const settings = d.page.locator('.web-settings')
  await expect(settings.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(
    /^Not allowed to /,
  )
  await settings
    .getByRole('radio', { name: "Don't allow sites to automatically download multiple files" })
    .check()
  expect((await d.snapshot()).profiles[0].blockedPermissions).toContain('automatic-downloads')
  await settings.getByLabel('More actions for ' + origin).click()
  await settings.getByRole('menuitem', { name: 'Allow' }).click()
  await expect(settings.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(
    /^Allowed to /,
  )
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await d.ready('Hotel de Russie')
  await d.guest('batch(["Museum.txt","Itinerary.txt"])')
  await expect.poll(received).toHaveLength(5)
  await expect(prompt).toHaveCount(0)
})

test('approving a slow second attachment continues the original POST and saves its exact response', async ({
  desktop: d,
}) => {
  const { files, received, waiting, downloads, prompt } = await prepare(d)
  const requests: string[] = []
  let stream: ServerResponse | undefined
  const server = createServer((req, res) => {
    requests.push(req.method + ' ' + req.url)
    stream = res
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      'Content-Length': 160000,
      'Content-Disposition': 'attachment; filename=Guide.txt',
    })
    res.write('A'.repeat(64000))
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    await d.guest('batch(["Cover.txt"])')
    await expect.poll(received).toEqual(['Cover.txt'])
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/booking'
    await d.guest(`const order = document.createElement('form')
      order.method='POST'
      order.action=${JSON.stringify(url)}
      document.body.append(order)
      order.submit()`)
    await expect(prompt).toContainText('download multiple files')
    await expect.poll(waiting).toBe(1)
    await expect.poll(received).toEqual(['Cover.txt'])
    await prompt.getByRole('button', { name: 'Allow' }).click()
    const state = async () => (await downloads()).find((f) => f.name === 'Guide.txt')?.state
    await expect.poll(state).toBe('progressing')
    stream!.end('B'.repeat(96000))
    await expect.poll(state).toBe('completed')
    await expect.poll(waiting).toBe(0)
    expect(await readFile(join(files, 'Guide.txt'), 'utf8')).toBe('A'.repeat(64000) + 'B'.repeat(96000))
    expect(requests).toEqual(['POST /booking'])
    await d.ready('Hotel de Russie')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('Ask where to save serializes the approved batch, honors cancellation and keeps the selected name', async ({
  desktop: d,
}) => {
  const { files, received, waiting, downloads, prompt } = await prepare(d)
  // Start with an ordinary download, then enable Ask where to save.
  await d.guest('batch(["Hotel.txt"])')
  await expect.poll(received).toEqual(['Hotel.txt'])
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'askDownload'], value: true }])
  })
  await d.app.evaluate(({ dialog }, dir) => {
    const seen: string[] = []
    Object.assign(globalThis, { saveDialogs: seen })
    let active = false
    dialog.showSaveDialog = async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.SaveDialogOptions
      if (active) seen.push('overlap')
      active = true
      seen.push(options.defaultPath!)
      await new Promise<void>((resolve) => setImmediate(resolve))
      active = false
      return { canceled: seen.length === 1, filePath: dir + '/Selected.txt' }
    }
  }, files)
  await d.guest('batch(["First.txt","Second.txt"])')
  await expect.poll(waiting).toBe(2)
  const panels = () => d.app.evaluate(() => Reflect.get(globalThis, 'saveDialogs') as string[])
  expect(await panels()).toEqual([])
  await prompt.getByRole('button', { name: 'Allow' }).click()
  await expect.poll(waiting).toBe(0)
  expect((await panels()).sort()).toEqual([join(files, 'First.txt'), join(files, 'Second.txt')])
  await expect.poll(received).toEqual(['Hotel.txt', 'Selected.txt'])
  expect((await downloads()).map((f) => f.name).sort()).toEqual(['Hotel.txt', 'Selected.txt'])
})

test('discard download when navigation starts during target selection', async ({ desktop: d }) => {
  const { waiting, prompt, received } = await prepare(d)
  const profile = (await d.snapshot()).profiles[0].id
  // Trigger main-frame navigation during will-download, before Chromium's
  // file task has necessarily finished creating its private directory.
  await d.app.evaluate(
    ({ session }, { profile, url }) => {
      const ses = session.fromPartition('persist:arc-' + profile)
      let n = 0
      ses.on('will-download', (_e, item, guest) => {
        if (item.getFilename() === 'pending.txt') {
          const target = url + 'next?round=' + ++n
          setImmediate(() => {
            void guest.loadURL(target)
          })
        }
      })
    },
    { profile, url: d.url },
  )
  for (let i = 1; i <= 4; i++) {
    await d.guest(`(() => {
      for(const filename of ['first.txt','pending.txt']){
        const a=document.createElement('a')
        a.download=filename
        a.href=URL.createObjectURL(new Blob(['Postcard']))
        a.click()
      }
    })()`)
    await expect.poll(() => d.guest('location.search').catch(() => undefined)).toBe('?round=' + i)
    await expect(prompt).toHaveCount(0)
    await expect.poll(waiting).toBe(0)
    expect(await received()).not.toContain('pending.txt')
  }
})

test('a confirmed Save dialog supplies the next Chromium suggestion across restart', async ({
  desktop: d,
}) => {
  const { files, downloads } = await prepare(d)
  const project = join(d.profile, 'Travel')
  await mkdir(project)
  const id = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'askDownload'], value: true }])
  })
  await expect.poll(async () => (await d.snapshot()).profiles[0].askDownload).toBe(true)
  const next = async (choice: string) => {
    // Listen after the browser assigned the suggestion. Replace only the
    // native Save sheet's choice and let Chromium write the real file.
    await d.app.evaluate(
      ({ session, app }, { id, files, choice }) => {
        app.setPath('downloads', files)
        const ses = session.fromPartition('persist:arc-' + id)
        Reflect.deleteProperty(globalThis, 'saveSuggestion')
        ses.once('will-download', (_, item) => {
          Reflect.set(globalThis, 'saveSuggestion', item.getSaveDialogOptions().defaultPath)
          item.setSavePath(choice)
        })
      },
      { id, files, choice },
    )
    await d.guestClick('#file')
    await expect
      .poll(async () => (await downloads()).find((f) => f.path === choice)?.state)
      .toBe('completed')
    return d.app.evaluate(() => Reflect.get(globalThis, 'saveSuggestion'))
  }
  const first = join(project, 'April.txt')
  expect(await next(first)).toBe(join(files, 'Rome.txt'))
  await d.restart()
  await d.ready('Hotel de Russie')
  const second = join(project, 'May.txt')
  expect(await next(second)).toBe(join(project, 'Rome.txt'))
  expect(await readFile(first, 'utf8')).toEqual(await readFile(second, 'utf8'))
  expect(await readdir(files)).toEqual([])
})

test('queued Save dialogs start in the last confirmed folder even when another sheet is cancelled', async ({
  desktop: d,
}) => {
  const { files, prompt, waiting, received } = await prepare(d)
  const project = join(d.profile, 'Travel')
  await mkdir(project)
  await d.guest('batch(["Hotel.txt"])')
  await expect.poll(received).toEqual(['Hotel.txt'])
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'askDownload'], value: true }])
  })
  await d.app.evaluate(
    ({ dialog }, { project, files }) => {
      const seen: string[] = []
      Reflect.set(globalThis, 'saveDialogs', seen)
      dialog.showSaveDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.SaveDialogOptions
        seen.push(options.defaultPath!)
        return {
          canceled: seen.length === 2,
          filePath:
            seen.length === 2 ? files + '/Discard.txt' : project + '/Selected-' + seen.length + '.txt',
        }
      }
    },
    { project, files },
  )
  await d.guest('batch(["First.txt","Second.txt","Third.txt"])')
  await expect.poll(waiting).toBe(3)
  await prompt.getByRole('button', { name: 'Allow' }).click()
  await expect.poll(waiting).toBe(0)
  const seen = await d.app.evaluate(() => Reflect.get(globalThis, 'saveDialogs') as string[])
  expect(seen.map((name) => name.slice(0, name.lastIndexOf('/')))).toEqual([files, project, project])
  expect(await readdir(project).then((names) => names.sort())).toEqual([
    'Selected-1.txt',
    'Selected-3.txt',
  ])
  expect(await received()).toEqual(['Hotel.txt'])
})
