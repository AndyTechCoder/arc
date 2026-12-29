import { generateKeyPairSync } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { publisherID } from '../../src/main/verifyExtension'
import { test, expect, type Desktop } from './browser'
import { installNotebook } from './notebook'
import { addStudioProfile } from './studio'
import { focusNativeWindow } from './nativeMenu'

const background = `
  const log = []
  chrome.permissions.onAdded.addListener(change=>log.push(['added',change]))
  chrome.permissions.onRemoved.addListener(change=>log.push(['removed',change]))
  chrome.runtime.onMessage.addListener((op,_sender,send)=>{
    if(op==='log'){ send(log);return }
    const query = op==='list'?chrome.permissions.getAll():op==='titles'?
      chrome.tabs.query({}).then(tabs=>tabs.map(tab=>tab.title||null)):
      chrome.permissions.contains({permissions:['tabs']})
    query.then(send, e=>send({error:e.message}))
    return true
  })
`
async function reader(d: Desktop, optional = ['tabs']) {
  await d.skip()
  const page = await installNotebook(d, {
    search: ['storage'],
    optional,
    worker: background,
    openPage: true,
  })
  await focusNativeWindow(d, d.page)
  return page
}

test('returning optional tabs access removes it for both the extension page and its worker', async ({
  desktop: d,
}) => {
  const page = await reader(d)
  const permission = { permissions: ['tabs'] }
  const state = () =>
    page.evaluate(
      async (grant) => ({
        all: await chrome.permissions.getAll(),
        worker: await chrome.runtime.sendMessage('list'),
        granted: await chrome.permissions.contains(grant),
        inWorker: await chrome.runtime.sendMessage('check'),
        titles: await chrome.runtime.sendMessage('titles'),
      }),
      permission,
    )
  const before = await state()
  expect(before).toMatchObject({
    all: { permissions: ['storage'], origins: [] },
    granted: false,
    inWorker: false,
    titles: [null],
  })
  const request = page.evaluate((grant) => chrome.permissions.request(grant), permission)
  const prompt = review(d)
  await expect(prompt).toContainText('See the titles, addresses and icons of open tabs')
  const allow = prompt.getByRole('button', { name: 'Allow', exact: true })
  await expect(allow).toBeEnabled()
  await d.page.keyboard.press('Enter')
  await expect(prompt).toBeVisible()
  await allow.click()
  const result = await request
  const during = await state()
  const removed = await page.evaluate((grant) => chrome.permissions.remove(grant), permission)
  const after = await state()
  expect(result).toBe(true)
  expect(removed).toBe(true)
  expect(after).toEqual(before)
  expect(during).toMatchObject({
    granted: true,
    inWorker: true,
    all: { permissions: ['storage', 'tabs'] },
  })
  expect(during.titles).toContain('Hotel de Russie')
  const delta = { permissions: ['tabs'], origins: [] }
  await expect
    .poll(() => page.evaluate(() => chrome.runtime.sendMessage('log')))
    .toEqual([
      ['added', delta],
      ['removed', delta],
    ])
})

const review = (d: Desktop) =>
  d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
const tabs = { permissions: ['tabs'] }
test('only supported and declared access can open a review and declining leaves the same permissions', async ({
  desktop: d,
}) => {
  const page = await reader(d, ['tabs', 'webNavigation', 'scripting'])
  const request = (p: chrome.permissions.Permissions) =>
    page.evaluate((grant) => chrome.permissions.request(grant), p)
  expect(await request({ permissions: ['storage'] })).toBe(true)
  expect(await request({ permissions: ['tabs', 'activeTab'] })).toBe(false)
  expect(await request({ permissions: ['tabs', 'scripting'] })).toBe(false)
  expect(await request({ origins: ['<all_urls>'] })).toBe(false)
  expect(await page.evaluate(() => chrome.permissions.remove({ permissions: ['storage'] }))).toBe(false)
  expect(await page.evaluate(() => chrome.permissions.contains({ permissions: ['storage'] }))).toBe(true)
  await expect(review(d)).toHaveCount(0)
  const pending = request({ permissions: ['storage', 'tabs', 'tabs', 'webNavigation'] })
  await expect(review(d).getByRole('listitem')).toHaveCount(2)
  await expect(review(d)).toContainText('unpacked extension')
  await expect(review(d).locator('.sheet-source')).toContainText('Unpacked extension · 1.0')
  await expect(review(d)).not.toContainText('Chrome Web Store')
  expect(await request({ permissions: ['tabs'] })).toBe(false)
  await review(d).getByRole('button', { name: 'Cancel' }).click()
  expect(await pending).toBe(false)
  expect(await page.evaluate(() => chrome.runtime.sendMessage('list'))).toEqual({
    permissions: ['storage'],
    origins: [],
  })
  expect(await page.evaluate(() => chrome.runtime.sendMessage('log'))).toEqual([])
})

test('optional frame queries and host tab details follow separate grants and a user can take them back', async ({
  desktop: d,
}, info) => {
  const page = await reader(d, ['tabs', 'webNavigation'])
  const id = await page.evaluate(() => chrome.runtime.id)
  const frames = () =>
    page.evaluate(async () => {
      const [tab] = await chrome.tabs.query({})
      const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id! })
      return frames?.map((frame) => frame.url)
    })
  expect(await frames()).toEqual([])
  const paths = await page.evaluateHandle(() => {
    const list: string[] = []
    chrome.webNavigation.onCommitted.addListener((details) => {
      if (details.frameId === 0) list.push(details.url)
    })
    return list
  })
  await d.guest('location.reload()')
  await d.ready('Hotel de Russie')
  expect(await paths.jsonValue()).toEqual([])
  const request = page.evaluate(() =>
    chrome.permissions.request({ permissions: ['tabs', 'webNavigation'] }),
  )
  await expect(review(d)).toContainText('webNavigation')
  await d.snap(info.outputPath('optional-access.png'))
  await review(d).getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await request).toBe(true)
  expect(await frames()).toContain(d.url)
  expect(await page.evaluate((grant) => chrome.permissions.remove(grant), tabs)).toBe(true)
  expect(await page.evaluate(() => chrome.runtime.sendMessage('titles'))).toEqual([null])
  expect(await frames()).toContain(d.url)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await expect.poll(() => paths.jsonValue()).toContain(d.url + 'elsewhere')
  await d.open('arc://extensions/?id=' + id)
  const remove = d.page.getByRole('button', { name: 'Remove optional access' })
  await expect(remove).toBeVisible()
  await expect(d.page.locator('[data-section="Optional permissions"]')).toContainText('webNavigation')
  await remove.click()
  await expect(remove).toHaveCount(0)
  expect(await frames()).toEqual([])
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(await paths.jsonValue()).not.toContain(d.url + 'next')
  await paths.dispose()
  const changes = () => page.evaluate(() => chrome.runtime.sendMessage('log'))
  await expect.poll(changes).toEqual([
    ['added', { permissions: ['tabs', 'webNavigation'], origins: [] }],
    ['removed', { permissions: ['tabs'], origins: [] }],
    ['removed', { permissions: ['webNavigation'], origins: [] }],
  ])
})

test('disabling a reader in another browser window withdraws its optional access request', async ({
  desktop: d,
}) => {
  const page = await reader(d)
  const first = d.page
  const opening = d.app.waitForEvent('window')
  await first.evaluate((url) => window.arc.request('openWindow', { mode: 'browser', url }), d.url)
  const other = await opening
  d.page = other
  await d.ready('Hotel de Russie')
  await d.open('arc://extensions')
  const enabled = other.getByRole('switch', { name: 'Enable Notebook' })
  await expect(enabled).toBeChecked()
  d.page = first
  await focusNativeWindow(d, first)
  const pending = page.evaluate((grant) => chrome.permissions.request(grant), tabs).catch(() => false)
  const prompt = review(d)
  await expect(prompt.getByRole('button', { name: 'Allow', exact: true })).toBeEnabled()
  await focusNativeWindow(d, other)
  await enabled.click()
  await expect(prompt).toHaveCount(0)
  await expect(enabled).not.toBeChecked()
  expect(await pending).toBeFalsy()
  await enabled.click()
  await expect(enabled).toBeChecked()
  await expect(other.getByRole('button', { name: 'Remove optional access' })).toHaveCount(0)
})

test('a managed grant follows a Profile restart but never a changed version or a rollback', async ({
  desktop: d,
}) => {
  test.slow()
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = await d.app.evaluate(
    ({ session }, id) => session.fromPartition('persist:arc-' + id).getStoragePath()!,
    profileId,
  )
  const pub = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
    type: 'spki',
    format: 'der',
  })
  const id = publisherID(pub)
  const root = join(base, 'Web Store Extensions', id, '1.0.0_0')
  await mkdir(root, { recursive: true })
  const version = async (version: string) =>
    writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        key: pub.toString('base64'),
        name: 'Notebook',
        version,
        permissions: ['storage'],
        optional_permissions: ['tabs'],
        options_ui: { page: 'options.html', open_in_tab: false },
      }),
    )
  await version('1.0.0')
  await writeFile(join(root, 'options.html'), '<!doctype html><p>Notebook ready</p>')
  async function restart(expected: string) {
    await d.restart()
    await d.open()
    await d.ready('Hotel de Russie')
    const after = d.app.waitForEvent('window')
    await d.page.evaluate((args) => window.arc.request('extensions', { ...args, op: 'options' }), {
      id,
      profileId,
    })
    const options = await after
    await expect(options.getByText('Notebook ready')).toBeVisible()
    expect(await options.evaluate(() => chrome.runtime.getManifest().version)).toBe(expected)
    await focusNativeWindow(d, d.page)
    return options
  }
  const page = await restart('1.0.0')
  const request = page.evaluate((grant) => chrome.permissions.request(grant), tabs)
  await expect(review(d)).toContainText('Manage Extensions')
  await expect(review(d).locator('.sheet-source')).toContainText('Chrome Web Store · 1.0.0')
  await review(d).getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await request).toBe(true)
  const state = async (version: string) =>
    (await restart(version)).evaluate((grant) => chrome.permissions.contains(grant), tabs)
  expect(await state('1.0.0')).toBe(true)
  const change = (op: 'disable' | 'enable' | 'revokeOptional') =>
    d.page.evaluate(
      ({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId, manager: true }),
      { op, id, profileId },
    )
  const saved = async (op: Parameters<typeof change>[0]) =>
    (await change(op)).find((item) => item.id === id)?.optionalPermissions
  expect(await saved('disable')).toEqual(['tabs'])
  expect(await saved('revokeOptional')).toEqual([])
  expect(await saved('enable')).toEqual([])
  const enabled = await restart('1.0.0')
  expect(await enabled.evaluate((grant) => chrome.permissions.contains(grant), tabs)).toBe(false)
  const second = enabled.evaluate((grant) => chrome.permissions.request(grant), tabs)
  await review(d).getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await second).toBe(true)
  await version('1.0.1')
  expect(await state('1.0.1')).toBe(false)
  await version('1.0.0')
  expect(await state('1.0.0')).toBe(false)
})

test('optional access belongs to one Profile even with the same extension in both', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const page = await installNotebook(d, {
    search: ['storage'],
    optional: ['tabs'],
    worker: background,
    openPage: true,
  })
  const id = await page.evaluate(() => chrome.runtime.id)
  await focusNativeWindow(d, d.page)
  const decision = page.evaluate((grant) => chrome.permissions.request(grant), tabs)
  await expect(review(d).locator('.sheet-profile')).toContainText(personal.name)
  await review(d).getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await decision).toBe(true)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const opening = d.app.waitForEvent('window')
  // The dialog mock from installNotebook chooses the very same unpacked folder.
  await d.page.evaluate(
    async ({ profileId, id }) => {
      await window.arc.request('extensions', { op: 'add', profileId })
      await window.arc.request('extensions', { op: 'options', profileId, id })
    },
    { profileId: studio.id, id },
  )
  const other = await opening
  await expect(other.getByText('Notebook settings')).toBeVisible()
  expect(await other.evaluate(() => chrome.runtime.id)).toBe(id)
  expect(await other.evaluate((grant) => chrome.permissions.contains(grant), tabs)).toBe(false)
  expect(await other.evaluate(() => chrome.runtime.sendMessage('titles'))).toEqual([null])
  expect(await page.evaluate(() => chrome.runtime.sendMessage('titles'))).toEqual(['Hotel de Russie'])
  expect(await other.evaluate(() => chrome.runtime.sendMessage('log'))).toEqual([])
})

test('an extension options window can request access, and reloading its developer directory clears it', async ({
  desktop: d,
}) => {
  await d.skip()
  const options = await installNotebook(d, { search: ['storage'], optional: ['tabs'], openPage: true })
  const id = await options.evaluate(() => chrome.runtime.id)
  const profileId = (await d.snapshot()).profiles[0].id
  await focusNativeWindow(d, options)
  const request = options.evaluate((grant) => chrome.permissions.request(grant), tabs)
  await review(d).getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await request).toBe(true)
  await options.close()
  const list = await d.page.evaluate(
    ({ profileId, id }) =>
      window.arc.request('extensions', { op: 'reload', manager: true, profileId, id }),
    { profileId, id },
  )
  expect(list.find((item) => item.id === id)?.optionalPermissions).toEqual([])
})
