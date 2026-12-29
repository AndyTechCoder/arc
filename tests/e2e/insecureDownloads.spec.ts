import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { pick } from './nativeMenu'

test.use({ mapSecureFixture: true })

type WarningLog = {
  dialogs: Electron.MessageBoxOptions[]
  paths: string[]
  keep: boolean
  save: boolean
}

async function prepare(d: Desktop) {
  const files = join(d.profile, 'Saved')
  const temp = join(d.profile, 'Temporary')
  await mkdir(files)
  await mkdir(temp)
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  await d.app.evaluate(
    async ({ app, session, dialog }, { files, temp, profile }) => {
      app.setPath('downloads', files)
      app.setPath('temp', temp)
      await session.fromPartition('persist:arc-' + profile).setProxy({
        mode: 'fixed_servers',
        proxyRules: '127.0.0.1:1',
        proxyBypassRules: 'openwrt',
      })
      const log: WarningLog = { dialogs: [], paths: [], keep: false, save: false }
      Object.assign(globalThis, { downloadLog: log })
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.MessageBoxOptions
        log.dialogs.push(options)
        return { response: log.keep ? 1 : 0, checkboxChecked: false }
      }
      dialog.showSaveDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.SaveDialogOptions
        log.paths.push(options.defaultPath!)
        return { canceled: !log.save, filePath: log.save ? files + '/Chosen.zip' : '' }
      }
    },
    { files, temp, profile: profile.id },
  )
  await d.open(d.url.replace('127.0.0.1', 'openwrt'))
  await d.ready('Hotel de Russie')
  return {
    files,
    profile,
    received: async () => (await readdir(files)).sort(),
    waiting: async () => (await readdir(temp)).filter((name) => name.startsWith('arc-pending-')).length,
    log: (change: Partial<WarningLog> = {}) =>
      d.app.evaluate(
        (_, delta) =>
          Object.assign(
            (globalThis as typeof globalThis & { downloadLog: WarningLog }).downloadLog,
            delta,
          ),
        change,
      ),
    downloads: () =>
      d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads),
    click: async (name: string) => {
      const type = name.endsWith('.mp4') ? 'video/mp4' : 'application/zip'
      await d.guest(
        "Object.assign(document.querySelector('#file'), { download: " +
          JSON.stringify(name) +
          ", href: URL.createObjectURL(new Blob(['Only these bytes'], {type: " +
          JSON.stringify(type) +
          '})) });void 0',
      )
      await d.guestClick('#file')
    },
  }
}

test('an insecure attachment stays private until review, and Discard removes its pending file', async ({
  desktop: d,
}, info) => {
  const { click, received, waiting, downloads, log } = await prepare(d)
  const p = d.page
  await click('Maps.zip')
  await expect.poll(downloads).toMatchObject([{ name: 'Maps.zip', state: 'blocked', path: '' }])
  const [blocked] = await downloads()
  await expect.poll(waiting).toBe(1)
  await p.evaluate(async (id) => {
    for (const op of ['resume', 'pause', 'toggleOpen', 'remove', 'open', 'drag', 'show'] as const)
      await window.arc.request('download', { id, op })
  }, blocked.id)
  expect((await downloads())[0]).toEqual(blocked)
  expect(await received()).toEqual([])
  const library = p.getByRole('button', { name: 'Library', exact: true })
  await library.hover()
  const label = p.locator('.file-label')
  await expect(label).toHaveAccessibleName('Maps.zip, Insecure download blocked')
  const description = label.locator('.connection-warning')
  await expect(description).toHaveText('Download blocked')
  expect(await description.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(label).toHaveAttribute('draggable', 'false')
  await expect(label).not.toHaveAttribute('aria-pressed', /.+/)
  await d.snap(info.outputPath('download-blocked-tray.png'))
  await label.click()
  await expect.poll(downloads).toEqual([])
  expect((await log()).dialogs).toMatchObject([
    {
      message: 'Insecure download blocked',
      type: 'warning',
      defaultId: 0,
      cancelId: 0,
      buttons: ['Discard', 'Download insecure file'],
    },
  ])
  await expect.poll(waiting).toBe(0)
  expect(await received()).toEqual([])
  await click('Second.zip')
  await expect.poll(downloads).toMatchObject([{ name: 'Second.zip', state: 'blocked' }])
  await library.click()
  const row = p.locator('.download-row')
  await expect(row).toContainText('Insecure download blocked')
  await row.hover()
  await expect(row.getByRole('button', { name: 'Review insecure download…' })).toBeVisible()
  await expect(row.getByRole('button', { name: 'Pause' })).toHaveCount(0)
  await d.snap(info.outputPath('download-blocked-library.png'))
  await row.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect.poll(waiting).toBe(0)
  expect((await log()).dialogs).toHaveLength(1)
  expect(await received()).toEqual([])
})

test('Keep releases only the reviewed file, keeps new neighbors intact and leaves ordinary MP4 alone', async ({
  desktop: d,
}) => {
  const { files, click, waiting, downloads, log, profile } = await prepare(d)
  await click('Tour.mp4')
  await expect.poll(downloads).toMatchObject([{ name: 'Tour.mp4', state: 'completed' }])
  await click('Tour.zip')
  await expect.poll(downloads).toMatchObject([{ name: 'Tour.zip', state: 'blocked' }, {}])
  await writeFile(join(files, 'Tour.zip'), 'Already here')
  await log({ keep: true })
  await d.page.getByRole('button', { name: 'Library', exact: true }).click()
  const row = d.page.locator('.download-row').filter({ hasText: 'Tour.zip' })
  await pick(d, row, ['Download insecure file…'])
  await expect
    .poll(downloads)
    .toMatchObject([{ name: 'Tour (1).zip', state: 'completed', insecure: true }, {}])
  await expect(d.page.locator('.download-row').filter({ hasText: 'Tour (1).zip' })).toContainText(
    'Downloaded insecure file',
  )
  const { dialogs, paths } = await log()
  expect(dialogs).toHaveLength(1)
  expect(dialogs[0].detail).toContain('openwrt')
  expect(dialogs[0].detail).toContain(profile.name)
  expect(dialogs[0].detail).toContain('Tour.zip')
  expect(paths).toEqual([])
  expect(await readFile(join(files, 'Tour.zip'), 'utf8')).toBe('Already here')
  expect(await readFile(join(files, 'Tour (1).zip'), 'utf8')).toBe('Only these bytes')
  expect(await readFile(join(files, 'Tour.mp4'), 'utf8')).toBe('Only these bytes')
  await expect.poll(waiting).toBe(0)
})

test('the Save sheet follows the warning and cancelling either never publishes the file', async ({
  desktop: d,
}) => {
  const { files, click, waiting, downloads, log, received } = await prepare(d)
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'askDownload'], value: true }])
  })
  const review = async (keep: boolean, save: boolean) => {
    await log({ keep, save })
    await click('Guide.zip')
    await expect.poll(downloads).toMatchObject([{ state: 'blocked', path: '' }])
    const [item] = await downloads()
    await d.page.evaluate((id) => window.arc.request('download', { id, op: 'review' }), item.id)
    await expect.poll(waiting).toBe(0)
  }
  await review(false, true)
  expect((await log()).paths).toEqual([])
  expect(await received()).toEqual([])
  await review(true, false)
  expect((await log()).paths).toEqual([join(files, 'Guide.zip')])
  expect(await received()).toEqual([])
  await review(true, true)
  expect((await log()).dialogs).toHaveLength(3)
  expect(await received()).toEqual(['Chosen.zip'])
  expect(await readFile(join(files, 'Chosen.zip'), 'utf8')).toBe('Only these bytes')
})

test('a Profile with no Spaces stays available until its pending download is resolved', async ({
  desktop: d,
}) => {
  const { click, waiting, downloads, profile } = await prepare(d)
  await click('Maps.zip')
  await expect.poll(downloads).toMatchObject([{ name: 'Maps.zip', state: 'blocked' }])
  const [file] = await downloads()
  await d.page.evaluate(async () => {
    const { data, revision } = await window.arc.request('bootstrap', undefined)
    const fresh = { ...data.profiles[0], id: crypto.randomUUID(), name: 'Studio', favorites: [] }
    window.arc.commit(revision, [
      { op: 'add', path: ['profiles', 1], value: fresh },
      ...data.spaces.map((_, index) => ({
        op: 'replace' as const,
        path: ['spaces', index, 'profileId'],
        value: fresh.id,
      })),
    ])
  })
  await expect
    .poll(async () => (await d.snapshot()).spaces.some((s) => s.profileId === profile.id))
    .toBe(false)
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: profile.name + ' — 0 Spaces' }).click()
  const remove = settings.getByRole('button', { name: 'Delete Profile', exact: true })
  await expect(remove).toBeDisabled()
  await expect(remove).toHaveAttribute('title', /downloads/i)
  expect(await settings.evaluate((id) => window.arc.request('deleteProfile', id), profile.id)).toBe(
    false,
  )
  expect((await downloads())[0]).toEqual(file)
  await d.page.evaluate((id) => window.arc.request('download', { id, op: 'cancel' }), file.id)
  await expect.poll(waiting).toBe(0)
  await expect(remove).toBeEnabled()
})
