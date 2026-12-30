import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile, writeFile, symlink, lstat, rename, readdir, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { test, expect, mod } from './browser'
import { addStudioProfile } from './studio'
import { transfers } from './transfers'

test('a document that arrives while a download is in progress keeps its name and bytes', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    await d.guestClick('#file')
    const bin = d.page.locator('.download-bin')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    const existing = join(d.profile, 'Guide.txt')
    const draft = join(d.profile, 'Draft.txt')
    await writeFile(draft, 'A draft from another window', { flag: 'wx' })
    await rename(draft, existing)
    finish()
    const rows = () =>
      d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)
    await expect
      .poll(async () => (await rows()).map((f) => f.state), { timeout: 25000 })
      .toEqual(['completed'])
    const [saved] = await rows()
    expect(saved.name).toBe('Guide (1).txt')
    expect(await readFile(existing, 'utf8')).toBe('A draft from another window')
    expect(await readFile(saved.path, 'utf8')).toBe('A'.repeat(64000) + 'B'.repeat(96000))
    await expect(bin).toHaveAttribute('data-file', 'Guide (1).txt')
  })
})

test('an automatic download leaves a dangling file shortcut and an existing partial download alone', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const link = join(d.profile, 'Guide.txt')
    const partial = join(d.profile, 'Guide (1).txt.crdownload')
    await symlink(join(d.profile, 'Later.txt'), link)
    await writeFile(partial, 'An unfinished file')
    await d.guestClick('#file')
    const bin = d.page.locator('.download-bin')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    finish()
    await expect(bin).toHaveAttribute('data-file', 'Guide (2).txt')
    expect((await lstat(link)).isSymbolicLink()).toBe(true)
    expect(await readFile(partial, 'utf8')).toBe('An unfinished file')
    expect((await lstat(join(d.profile, 'Guide (2).txt'))).size).toBe(160000)
  })
})

test.use({ mapSecureFixture: true })

test('overlapping HTTP archive downloads keep both first transfers and their Profile across restart', async ({
  desktop: d,
}) => {
  test.slow()
  const photos = (letter: string) =>
    zipSync({ 'Guide.txt': strToU8(letter.repeat(192000)) }, { level: 0 })
  const files = [photos('A'), photos('B')]
  let first: ServerResponse | undefined
  const server = createServer((req, res) => {
    if (req.url !== '/Guide.zip') {
      res.writeHead(404)
      res.end()
      return
    }
    const file = files[first ? 1 : 0]
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename=Guide.zip',
      'Content-Length': file.byteLength,
    })
    if (first) res.end(file)
    else {
      first = res
      res.write(file.slice(0, 64000))
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    await addStudioProfile(d)
    const { profiles } = await d.snapshot()
    const ids = profiles.map((p) => p.id)
    await d.app.evaluate(
      async ({ app, session }, { folder, ids }) => {
        app.setPath('downloads', folder)
        for (const id of ids)
          await session.fromPartition('persist:arc-' + id).setProxy({
            mode: 'fixed_servers',
            proxyRules: '127.0.0.1:1',
            proxyBypassRules: 'openwrt',
          })
      },
      { folder: d.profile, ids },
    )
    const link = 'http://openwrt:' + (server.address() as AddressInfo).port + '/Guide.zip'
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        const warning = args.at(-1) as Electron.MessageBoxOptions
        if (
          warning.message !== 'Insecure download blocked' ||
          warning.cancelId !== 0 ||
          warning.defaultId !== 0 ||
          !warning.detail?.includes('openwrt') ||
          !warning.detail.includes('Guide.zip') ||
          warning.buttons?.[1] !== 'Download insecure file'
        )
          return { response: 0, checkboxChecked: false }
        return { response: 1, checkboxChecked: false }
      }
    })
    const download = async () => {
      await d.open(d.url.replace('127.0.0.1', 'openwrt'))
      await d.ready('Hotel de Russie')
      await d.guest('document.querySelector("#file").href=' + JSON.stringify(link))
      await d.guestClick('#file')
      const bin = d.page.locator('.download-bin')
      await expect(bin).toHaveAttribute('data-state', 'blocked')
      const id = await bin.getAttribute('data-download-id')
      // Review without opening the hover tray. Leaving that tray
      // acknowledges a completed item and consumes its badge.
      await d.page.evaluate((id) => window.arc.request('download', { op: 'review', id }), id!)
      await expect(bin).not.toHaveAttribute('data-state', 'blocked')
    }
    const rows = () =>
      d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)
    const filesByProfile = async () => {
      const list = await rows()
      return ids.map((id) => list.find((f) => f.profileId === id))
    }
    await download()
    await expect
      .poll(filesByProfile)
      .toMatchObject([{ name: 'Guide.zip', bytes: 64000, state: 'progressing' }, undefined])
    // Once the initiating tab is gone, completion must still belong to
    // the original Profile, even while Work is saving a different copy.
    const source = (await d.snapshot()).spaces[0].activeId!
    await d.page.keyboard.press(mod + '+w')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today).not.toContain(source)
    await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
    await download()
    await expect.poll(filesByProfile, { timeout: 25000 }).toMatchObject([
      { name: 'Guide.zip', state: 'progressing' },
      { name: 'Guide (1).zip', state: 'completed' },
    ])
    const bin = d.page.locator('.download-bin')
    await expect(bin).toHaveAttribute('data-file', 'Guide (1).zip')
    first!.end(files[0].slice(64000))
    await expect.poll(async () => (await rows()).filter((f) => f.state === 'completed')).toHaveLength(2)
    const saved = await filesByProfile()
    expect(new Set(saved.map((f) => f?.id)).size).toBe(2)
    for (const [index, row] of saved.entries()) {
      expect(row?.bytes).toBe(files[index].byteLength)
      expect(row?.path).toBe(join(d.profile, row!.name))
      expect(await readFile(row!.path)).toEqual(Buffer.from(files[index]))
    }
    await expect(bin).toHaveAttribute('data-file', 'Guide (1).zip')
    await d.restart()
    expect((await filesByProfile()).map((f) => f?.id)).toEqual(saved.map((f) => f?.id))
    await d.page.getByRole('button', { name: 'Library', exact: true }).hover()
    await expect(d.page.locator('.file-label strong')).toHaveText(['Guide (1).zip'])
    await d.page.mouse.move(400, 200)
    await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
    await d.page.getByRole('button', { name: 'Library', exact: true }).hover()
    await expect(d.page.locator('.file-label strong')).toHaveText(['Guide.zip'])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('two Profiles can save the same long name without losing the extension or either file', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const { profiles } = await d.snapshot()
  await d.app.evaluate(({ app }, folder) => app.setPath('downloads', folder), d.profile)
  const name = 'Trip '.repeat(50) + '1.txt'
  const save = async (label: string, index: number) => {
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(`(() => {
      const file = document.querySelector('#file')
      file.href = URL.createObjectURL(new Blob([${JSON.stringify(label)}], {type:'text/plain'}))
      file.download = ${JSON.stringify(name)}
    })()`)
    await d.guestClick('#file')
    const row = () =>
      d.page.evaluate(
        async (id) =>
          (await window.arc.request('bootstrap', undefined)).downloads.find(
            (item) => item.profileId === id,
          ),
        profiles[index].id,
      )
    await expect.poll(async () => (await row())?.state).toBe('completed')
    return (await row())!
  }
  const first = await save('Personal pages', 0)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const second = await save('Studio pages', 1)
  expect(first.name).toBe(name)
  expect(second.name).toMatch(/^Trip .{180,} \(1\)\.txt$/)
  expect(await readFile(first.path, 'utf8')).toBe('Personal pages')
  expect(await readFile(second.path, 'utf8')).toBe('Studio pages')
  expect(first.id).not.toBe(second.id)
  await expect
    .poll(async () => (await readdir(d.profile)).filter((file) => file.startsWith('.arc-download-')))
    .toEqual([])
})

test('cancelling Other preserves Ask every time and custom Downloads folders can still reset', async ({
  desktop: d,
}) => {
  await d.skip()
  const original = join(d.profile, 'System Downloads')
  const custom = join(d.profile, 'Team Downloads')
  await mkdir(original)
  await mkdir(custom)
  await d.app.evaluate(({ app }, path) => app.setPath('downloads', path), original)
  const opened = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await opened
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  const select = settings.getByLabel('Download location')
  const initial = select.locator('option[value="location"]')
  const reset = select.locator('option[value="reset"]')
  await expect(initial).toHaveAttribute('title', original)
  await expect(reset).toHaveCount(0)
  await select.selectOption('ask')
  const ask = () => d.snapshot().then((data) => data.profiles[0].askDownload)
  await expect.poll(ask).toBe(true)
  const other = async (choice: string) => {
    await d.app.evaluate(({ dialog }, path) => {
      Reflect.deleteProperty(globalThis, 'directoryPrompt')
      dialog.showOpenDialog = async (...args: unknown[]) => {
        Reflect.set(globalThis, 'directoryPrompt', (args.at(-1) as Electron.OpenDialogOptions).title)
        return { canceled: !path, filePaths: path ? [path] : [] }
      }
    }, choice)
    await select.selectOption('other')
    await expect
      .poll(() => d.app.evaluate(() => Reflect.get(globalThis, 'directoryPrompt')))
      .toBe('Save downloads to')
    await settings.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))),
    )
  }
  await other('')
  await expect(select).toHaveValue('ask')
  expect(await ask()).toBe(true)
  await other(custom)
  await expect(initial).toHaveAttribute('title', custom)
  await expect.poll(ask).toBe(false)
  await expect(reset).toHaveCount(1)
  await select.selectOption('reset')
  await expect(initial).toHaveAttribute('title', original)
  await expect(reset).toHaveCount(0)
})
