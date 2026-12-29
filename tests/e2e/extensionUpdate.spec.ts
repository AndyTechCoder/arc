import { DatabaseSync } from 'node:sqlite'
import { generateKeyPairSync } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { reportWorker, watchWorkers } from './reportWorker'
import { signedExtension } from '../../src/main/crx'
import { publisherID } from '../../src/main/verifyExtension'
import { focusNativeWindow } from './nativeMenu'
import { test, expect, type Desktop } from './browser'

type UpdateState = { response: string; requests: string[]; prompts: string[] }
type Fixtures = typeof globalThis & { testUpdate: UpdateState }

const manifest = (version: string, missing = false) => ({
  manifest_version: 3,
  name: 'Notebook',
  version,
  action: {},
  ...(!version.startsWith('1.') && { background: { service_worker: 'worker.js' } }),
  content_scripts: [{ matches: ['http://127.0.0.1/*'], js: [missing ? 'absent.js' : 'marker.js'] }],
  permissions: version.startsWith('1.') ? [] : ['storage'],
})
const contents = (version: string) => 'document.body.dataset.notebook="' + version + '"'
async function start(d: Desktop) {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = await d.app.evaluate(
    ({ session }, id) => session.fromPartition('persist:arc-' + id).getStoragePath()!,
    profileId,
  )
  // Chromium can return the storage path before its file thread creates
  // the directory on the first launch of a fresh Profile.
  const sandbox = await realpath(d.profile)
  await expect
    .poll(async () => (await realpath(base).catch(() => '')).startsWith(sandbox + '/'))
    .toBe(true)
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pub = key.publicKey.export({ type: 'spki', format: 'der' })
  const id = publisherID(pub)
  const root = join(base, 'Web Store Extensions', id)
  const old = join(root, '1.0.0_0')
  await mkdir(old, { recursive: true })
  await writeFile(
    join(old, 'manifest.json'),
    JSON.stringify({ ...manifest('1.0.0'), key: pub.toString('base64') }),
  )
  await writeFile(join(old, 'marker.js'), contents('1.0.0'))
  await d.restart()
  await d.app.evaluate(({ dialog }) => {
    const state: UpdateState = { response: '', requests: [], prompts: [] }
    ;(globalThis as Fixtures).testUpdate = state
    const original = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.hostname !== 'clients2.google.com') return original(input, init)
      state.requests.push(url.href)
      return new Response(Buffer.from(state.response, 'base64'))
    }
    dialog.showMessageBox = async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      state.prompts.push(options.message + ' ' + options.detail)
      return { response: 0, checkboxChecked: false }
    }
  })
  const stage = async (version: string, changes: { missing?: boolean; many?: boolean } = {}) => {
    const data = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          ...manifest(version, changes.missing),
          ...(changes.many && {
            host_permissions: Array.from(
              { length: 180 },
              (_, i) => 'https://update-' + String(i).padStart(3, '0') + '.example/*',
            ),
          }),
        }),
      ),
      'marker.js': strToU8(contents(version)),
      'worker.js': reportWorker,
    })
    const response = signedExtension(data, key.privateKey).toString('base64')
    await d.app.evaluate(
      (_electron, next) => {
        Object.assign((globalThis as Fixtures).testUpdate, next)
      },
      { response },
    )
  }
  const read = () =>
    d.app.evaluate(() => {
      const { requests, prompts } = (globalThis as Fixtures).testUpdate
      return { requests, prompts }
    })
  return { profileId, id, root, stage, read }
}
const updateReview = (d: Desktop) =>
  d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })

test('the Update button asks for new grants, installs a verified store update and restarts on its new version', async ({
  desktop: d,
}) => {
  const { id, profileId, root, stage, read } = await start(d)
  const reports = await watchWorkers(d, profileId)
  await stage('2.0.0', { many: true })
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  const card = web.getByRole('article', { name: 'Notebook' })
  await web.getByRole('switch', { name: 'Developer mode' }).click()
  await expect(card).toContainText('1.0.0')
  await expect(card.getByRole('button', { name: 'Reload' })).toHaveCount(0)
  const update = web.getByRole('button', { name: 'Update', exact: true })
  await update.click()
  const prompt = updateReview(d)
  const add = prompt.getByRole('button', { name: 'Update Extension' })
  await expect(prompt).toContainText('storage · Save extension data in this Profile')
  await expect(prompt).toContainText('https://update-179.example/*')
  await expect(prompt.getByRole('listitem')).toHaveCount(181)
  await expect(prompt).toContainText('1.0.0 → 2.0.0')
  await expect(prompt).toContainText(id)
  await expect(add).toBeEnabled()
  await d.page.keyboard.press('Escape')
  await expect(update).toBeEnabled()
  await expect(card).toContainText('1.0.0')
  const state = await read()
  expect(state.prompts).toEqual([])
  const url = new URL(state.requests[0])
  expect(url.origin).toBe('https://clients2.google.com')
  expect(new URLSearchParams(url.searchParams.get('x')!).get('id')).toBe(id)
  expect(url.href).not.toContain(d.url)
  await stage('2.0.0', { many: true })
  await update.click()
  await add.click()
  await expect(card).toContainText('2.0.0')
  await expect.poll(reports).toEqual([id + ' update 1.0.0'])
  expect(JSON.parse(await readFile(join(root, '2.0.0_0', 'manifest.json'), 'utf8')).version).toBe(
    '2.0.0',
  )
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('2.0.0')
})

test('disabling an extension in another window withdraws its pending permission review', async ({
  desktop: d,
}) => {
  const { id, profileId, root, stage } = await start(d)
  const opening = d.app.waitForEvent('window')
  const first = d.page
  await first.evaluate((url) => window.arc.request('openWindow', { mode: 'browser', url }), d.url)
  const other = await opening
  d.page = other
  await d.ready('Hotel de Russie')
  await d.open('arc://extensions')
  const enabled = other.getByRole('switch', { name: 'Enable Notebook' })
  await expect(enabled).toBeChecked()
  d.page = first
  await stage('2.0.0')
  await focusNativeWindow(d, d.page)
  const args = { id, profileId, manager: true }
  const checking = d.page.evaluate(
    (args) => window.arc.request('extensions', { ...args, op: 'update' }),
    args,
  )
  await expect(updateReview(d).getByRole('button', { name: 'Update Extension' })).toBeEnabled()
  await focusNativeWindow(d, other)
  await enabled.click()
  await expect(updateReview(d)).toHaveCount(0)
  await checking
  await expect(enabled).not.toBeChecked()
  const disabled = await other.evaluate(
    (args) => window.arc.request('extensions', { ...args, op: 'list' }),
    args,
  )
  expect(disabled).toMatchObject([{ id, disabled: true, version: '1.0.0' }])
  await expect(readFile(join(root, '2.0.0_0', 'manifest.json'))).rejects.toThrow()
})

test('a signed but unloadable package rolls back to the earlier working version, even after restart', async ({
  desktop: d,
}) => {
  const { stage, profileId, root } = await start(d)
  await stage('2.5.0', { missing: true })
  const result = expect(
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'update' }),
      profileId,
    ),
  ).rejects.toThrow('could not be installed')
  await updateReview(d).getByRole('button', { name: 'Update Extension' }).click()
  await result
  await expect(readFile(join(root, '2.5.0_0', 'manifest.json'))).rejects.toThrow()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('1.0.0')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('1.0.0')
})

test('automatic updates are opt-in per installed extension and retain the working version until more access is approved', async ({
  desktop: d,
}, info) => {
  const { root, stage, read } = await start(d)
  await stage('2.0.0')
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  const card = web.getByRole('article', { name: 'Notebook' })
  await card.getByRole('button', { name: 'Details' }).click()
  const toggle = web.getByRole('switch', { name: 'Automatic updates' })
  await expect(toggle).not.toBeChecked()
  expect(await read()).toEqual({ requests: [], prompts: [] })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(web.getByRole('status')).toContainText('Version 2.0.0 needs your approval')
  expect((await read()).requests).toHaveLength(1)
  expect((await read()).prompts).toEqual([])
  await expect(readFile(join(root, '2.0.0_0', 'manifest.json'))).rejects.toThrow()
  const review = web.getByRole('button', { name: 'Review update' })
  await review.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('extension-auto-review.png'))
  await web.getByRole('button', { name: 'Back to extensions' }).click()
  await card.getByRole('button', { name: 'Review update' }).click()
  await review.click()
  await expect(updateReview(d)).toContainText('storage · Save extension data in this Profile')
  await updateReview(d).getByRole('button', { name: 'Cancel' }).click()
  await expect(review).toBeEnabled()
  await expect(web.locator('[data-section="Version"]')).toContainText('1.0.0')
  await stage('2.0.0')
  await review.click()
  await updateReview(d).getByRole('button', { name: 'Update Extension' }).click()
  await expect(web.getByRole('status')).toContainText('Updated to 2.0.0')
  await expect(web.locator('[data-section="Version"]')).toContainText('2.0.0')
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await d.restart()
  const restored = d.page.locator('.web-extensions')
  await expect(restored.getByRole('switch', { name: 'Automatic updates' })).not.toBeChecked()
  await expect(restored.locator('[data-section="Version"]')).toContainText('2.0.0')
})

test('an opted-in store update with unchanged permissions is installed once, works on a real page and survives relaunch', async ({
  desktop: d,
}) => {
  const { profileId, id, stage, read } = await start(d)
  await stage('1.2.0')
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  await web.getByRole('button', { name: 'Details' }).click()
  const toggle = web.getByRole('switch', { name: 'Automatic updates' })
  await toggle.click()
  await expect(web.getByRole('status')).toContainText('Updated to 1.2.0')
  await expect(toggle).toBeChecked()
  expect((await read()).prompts).toEqual([])
  expect((await read()).requests).toHaveLength(1)
  await d.open()
  await d.ready('Hotel de Russie')
  const version = () => d.guest('document.body.dataset.notebook')
  await expect.poll(version).toBe('1.2.0')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(version).toBe('1.2.0')
  const list = () =>
    d.page.evaluate(
      async ({ profileId, id }) => {
        const extensions = await window.arc.request('extensions', {
          profileId,
          manager: true,
          op: 'list',
        })
        return extensions.find((item) => item.id === id)?.updates
      },
      { profileId, id },
    )
  await expect.poll(list).toMatchObject({ automatic: true, state: 'updated', version: '1.2.0' })
})

test('switching off automatic updates cancels a download and leaves no pending installation', async ({
  desktop: d,
}) => {
  const { stage, read } = await start(d)
  await stage('1.3.0')
  await d.app.evaluate(() => {
    const request = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (new URL(String(input)).hostname !== 'clients2.google.com') return request(input, init)
      ;(globalThis as Fixtures).testUpdate.requests.push('pending')
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            ;(globalThis as Fixtures).testUpdate.requests.push('aborted')
            reject(new Error('Stopped'))
          },
          { once: true },
        )
      })
    }
  })
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  await web.getByRole('button', { name: 'Details' }).click()
  const toggle = web.getByRole('switch', { name: 'Automatic updates' })
  await toggle.click()
  await expect.poll(async () => (await read()).requests).toEqual(['pending'])
  await expect(web.getByRole('status')).toContainText('Checking')
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect((await read()).requests).toEqual(['pending', 'aborted'])
  await expect(web.locator('[data-section="Version"]')).toContainText('1.0.0')
  await expect(web.getByRole('button', { name: 'Check for updates' })).toBeEnabled()
})

test('automatic checks honor the six-hour interval, pause while disabled and forget their settings at removal', async ({
  desktop: d,
}) => {
  const { stage, read, profileId, id } = await start(d)
  const action = (op: 'enableUpdates' | 'enable' | 'disable' | 'list' | 'remove') =>
    d.page.evaluate(
      async ({ op, profileId, id }) => {
        const list = await window.arc.request('extensions', { op, profileId, id, manager: true })
        return list.find((item) => item.id === id)
      },
      { op, profileId, id },
    )
  await stage('1.1.0')
  await action('enableUpdates')
  await expect
    .poll(() => action('list'))
    .toMatchObject({ version: '1.1.0', updates: { state: 'updated', automatic: true } })
  await action('disable')
  const early = await action('enable')
  expect(early?.updates?.automatic).toBe(true)
  expect((await read()).requests).toHaveLength(1)
  await action('disable')
  await stage('1.4.0')
  await d.app.evaluate(() => {
    const real = Date.now.bind(Date)
    Date.now = () => real() + 7 * 3600_000
  })
  const off = await action('list')
  expect(off?.disabled).toBe(true)
  expect(off?.updates?.automatic).toBe(true)
  expect((await read()).requests).toHaveLength(1)
  await action('enable')
  await expect
    .poll(() => action('list'))
    .toMatchObject({ version: '1.4.0', updates: { state: 'updated', automatic: true } })
  expect((await read()).requests).toHaveLength(2)
  await action('remove')
  expect(await action('list')).toBeUndefined()
  await d.restart()
  expect(await action('list')).toBeUndefined()
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    const row = db.prepare('SELECT value FROM prefs WHERE key=?').get('store-updates-' + profileId)
    expect(JSON.parse(row?.value as string)).toEqual({})
  } finally {
    db.close()
  }
})

test('an invalid package from an automatic check leaves the installed extension active and offers a retry', async ({
  desktop: d,
}) => {
  const { stage, read } = await start(d)
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  await web.getByRole('button', { name: 'Details' }).click()
  const toggle = web.getByRole('switch', { name: 'Automatic updates' })
  await toggle.click()
  await expect(web.getByRole('status')).toContainText('Couldn’t update')
  await expect(web.locator('[data-section="Version"]')).toContainText('1.0.0')
  await expect(toggle).toBeChecked()
  expect((await read()).requests).toHaveLength(1)
  await stage('1.3.0')
  await web.getByRole('button', { name: 'Check for updates' }).click()
  await expect(web.getByRole('status')).toContainText('Updated to 1.3.0')
  expect((await read()).requests).toHaveLength(2)
  expect((await read()).prompts).toEqual([])
})
