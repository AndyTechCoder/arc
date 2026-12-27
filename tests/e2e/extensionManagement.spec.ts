import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'

const worker = [
  'const changes=[]',
  'chrome.management.onInstalled.addListener(item=>changes.push(["installed",item.id,item.enabled]))',
  'chrome.management.onUninstalled.addListener(id=>changes.push(["uninstalled",id]))',
  'chrome.runtime.onMessage.addListener((m,s,reply)=>{',
  ' if(m==="events"){reply(changes);return}',
  ' if(m==="all"){chrome.management.getAll(reply);return true}',
  ' chrome.management.get(m,item=>reply({item,error:chrome.runtime.lastError?.message}));return true',
  '})',
].join('\n')
async function add(d: Desktop, profileId: string, name: string, manager = false) {
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const simple = name === 'Simple cards'
  const manifest = {
    manifest_version: 3,
    name,
    version: '2.0.4',
    ...(simple
      ? { icons: { 16: 'cards.png', 32: 'cards.png' } }
      : {
          short_name: 'Cards',
          description: 'Pin a test card',
          version_name: '2.0 (Sample)',
          homepage_url: 'https://cards.invalid/index.html',
          options_ui: { page: 'options.html', open_in_tab: false },
        }),
    permissions: manager ? ['management'] : ['activeTab', 'tabs', 'storage', 'unlimitedStorage'],
    host_permissions: ['https://example.org/*', 'http://*.localhost/jobs/*'],
    optional_permissions: ['alarms'],
    content_scripts: [{ matches: ['https://garden.example/*'], js: ['leaf.js'] }],
    ...(manager && { background: { service_worker: 'worker.js' } }),
  }
  if (simple) {
    await writeFile(
      join(dir, 'cards.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    )
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><p>Studio cards</p>')
  await writeFile(join(dir, 'leaf.js'), '')
  if (manager) await writeFile(join(dir, 'worker.js'), worker)
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  return d.page.evaluate(
    async ({ profileId, name }) =>
      (await window.arc.request('extensions', { profileId, op: 'add' })).find((i) => i.name === name)!
        .id,
    { profileId, name },
  )
}

const change = (
  d: Desktop,
  profileId: string,
  id: string,
  op: 'options' | 'disable' | 'enable' | 'remove' | 'list',
) =>
  d.page.evaluate(
    ({ op, profileId, id }) => window.arc.request('extensions', { op, profileId, id, manager: true }),
    { op, profileId, id },
  )
async function options(d: Desktop, profileId: string, id: string) {
  const after = d.app.waitForEvent('window')
  await change(d, profileId, id, 'options')
  const page = await after
  await expect(page.getByText('Studio cards')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}
const send = (page: Page, value: string) =>
  page.evaluate((value) => chrome.runtime.sendMessage(value), value)
const get = (page: Page, id: string) => page.evaluate((id) => chrome.management.get(id), id)
const all = (page: Page) => page.evaluate(() => chrome.management.getAll())

test('management lists disabled items only for the requesting Profile without exposing disk paths or waking them', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [profile, studio] = (await d.snapshot()).profiles
  const other = await add(d, studio.id, 'Private studio')
  await change(d, studio.id, other, 'disable')
  const target = await add(d, profile.id, 'Paper planes')
  const basic = await options(d, profile.id, target)
  expect(
    await basic.evaluate(() => [typeof chrome.management.getAll, typeof chrome.management.get]),
  ).toEqual(['undefined', 'undefined'])
  expect((await basic.evaluate(() => chrome.management.getSelf())).id).toBe(target)
  await basic.close()
  const manager = await add(d, profile.id, 'Desk manager', true)
  const page = await options(d, profile.id, manager)
  const before = await get(page, target)
  expect(before.enabled).toBe(true)
  expect(await send(page, target)).toEqual({ item: before })
  await change(d, profile.id, target, 'disable')
  const disabled = { ...before, enabled: false, disabledReason: 'unknown', mayEnable: true }
  expect(await get(page, target)).toEqual(disabled)
  expect(await send(page, target)).toEqual({ item: disabled })
  expect(disabled.hostPermissions).toEqual(['http://*.localhost/*', 'https://example.org/*'])
  expect((await all(page)).map((row) => row.id).sort()).toEqual([manager, target].sort())
  expect(await send(page, 'all')).toEqual(await all(page))
  expect(JSON.stringify(await all(page))).not.toContain(d.profile)
  await expect(get(page, other)).rejects.toThrow(/find extension/)
  expect((await send(page, other)).error).toContain(other)
  expect(await send(page, 'events')).toEqual([])
  await page.close()
  await d.restart()
  const next = await options(d, profile.id, manager)
  expect(await get(next, target)).toEqual(disabled)
  expect((await change(d, profile.id, target, 'list')).find((row) => row.id === target)?.disabled).toBe(
    true,
  )
  await change(d, profile.id, target, 'enable')
  expect(await get(next, target)).toEqual(before)
  expect((await all(next)).filter((item) => item.id === target)).toHaveLength(1)
  await next.close()
})

test('management installation events follow real package changes in worker and options, independently of enabling', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const manager = await add(d, profile, 'Desk manager', true)
  const page = await options(d, profile, manager)
  await page.evaluate(() => {
    const events: string[] = []
    Object.assign(window, { observed: events })
    const removed = () => events.push('removed listener')
    chrome.management.onInstalled.addListener(removed)
    chrome.management.onInstalled.removeListener(removed)
    chrome.management.onInstalled.addListener((e) => events.push('installed ' + e.name))
    chrome.management.onUninstalled.addListener((id) => events.push('uninstalled ' + id))
    chrome.management.onEnabled.addListener((e) => events.push('enabled ' + e.name))
    chrome.management.onDisabled.addListener((e) => events.push('disabled ' + e.name))
  })
  const observed = () => page.evaluate(() => Reflect.get(window, 'observed'))
  expect(await send(page, 'events')).toEqual([])
  const target = await add(d, profile, 'Paper planes')
  await expect.poll(observed).toEqual(['enabled Paper planes', 'installed Paper planes'])
  await expect.poll(() => send(page, 'events')).toEqual([['installed', target, true]])
  await change(d, profile, target, 'disable')
  await change(d, profile, target, 'enable')
  await change(d, profile, target, 'disable')
  await change(d, profile, target, 'remove')
  await expect
    .poll(observed)
    .toEqual([
      'enabled Paper planes',
      'installed Paper planes',
      'disabled Paper planes',
      'enabled Paper planes',
      'disabled Paper planes',
      'uninstalled ' + target,
    ])
  await expect
    .poll(() => send(page, 'events'))
    .toEqual([
      ['installed', target, true],
      ['uninstalled', target],
    ])
  await expect(get(page, target)).rejects.toThrow(/find extension/)
  await page.close()
})

test('management preserves omitted manifest labels and public icon URLs across disable', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const target = await add(d, profile, 'Simple cards')
  const manager = await add(d, profile, 'Desk manager', true)
  const page = await options(d, profile, manager)
  const before = await get(page, target)
  expect(before.icons?.map((i) => i.size)).toEqual([16, 32])
  expect(before.homepageUrl).toBe('')
  await change(d, profile, target, 'disable')
  expect(await get(page, target)).toEqual({
    ...before,
    enabled: false,
    disabledReason: 'unknown',
    mayEnable: true,
  })
  await page.close()
})
