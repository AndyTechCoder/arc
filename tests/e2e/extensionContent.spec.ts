import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

function control(d: Desktop, profileId: string, id: string) {
  return (
    op:
      | 'options'
      | 'enable'
      | 'disable'
      | 'reload'
      | 'remove'
      | 'grantSiteRules'
      | 'revokeSiteRules'
      | 'list',
  ) =>
    d.page.evaluate(
      ({ profileId, id, op }) => window.arc.request('extensions', { profileId, id, op, manager: true }),
      { profileId, id, op },
    )
}

async function options(d: Desktop, profileId: string, id: string) {
  const wait = d.app.waitForEvent('window')
  await control(d, profileId, id)('options')
  const page = await wait
  await expect(page.getByText('Site controls')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}

async function install(d: Desktop, profileId: string, permission: boolean | 'optional' = true) {
  const name = permission ? 'Focus timer' : 'Basic timer'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const version = (version: string) =>
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version,
        permissions: permission === true ? ['contentSettings'] : [],
        optional_permissions: permission === 'optional' ? ['contentSettings', 'tabs'] : undefined,
        options_ui: { page: 'options.html', open_in_tab: false },
        background: { service_worker: 'worker.js' },
      }),
    )
  await version('1.0')
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><title>Timer</title><p>Site controls</p>')
  await writeFile(
    join(dir, 'worker.js'),
    [
      'chrome.runtime.onMessage.addListener((message,_,reply)=>{',
      ' const api = chrome.contentSettings',
      ' if (!api) {reply({absent:true});return}',
      ' if (message.get) api.javascript.get({primaryUrl:message.get}, result=>reply({result,error:chrome.runtime.lastError?.message}))',
      ' else if (message.clear) api.javascript.clear({},()=>reply({cleared:true,error:chrome.runtime.lastError?.message}))',
      ' else api.javascript.set(message,()=>reply({updated:true,error:chrome.runtime.lastError?.message}))',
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
  return { id, change: control(d, profileId, id), version, page: await options(d, profileId, id) }
}

const worker = (page: Page, message: object) =>
  page.evaluate((m) => chrome.runtime.sendMessage(m), message)
const blocked = { primaryPattern: 'http://127.0.0.1:*/*', setting: 'block' }
const get = (page: Page, primaryUrl: string) =>
  page.evaluate(
    (primaryUrl) =>
      new Promise((resolve) => chrome.contentSettings.javascript.get({ primaryUrl }, resolve)),
    primaryUrl,
  )

test('contentSettings in a worker and its options page add a removable layer on one Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const p = d.page
  const { id, page, change } = await install(d, personal.id)
  const url = d.url + 'content-sample'
  expect(await worker(page, { get: url })).toMatchObject({
    error: expect.stringMatching(/Allow site restrictions/),
  })
  expect(await worker(page, blocked)).toMatchObject({
    error: expect.stringMatching(/Allow site restrictions/),
  })
  await d.open('arc://extensions/?id=' + id)
  const toggle = p.getByRole('switch', { name: 'Allow site restrictions' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await get(page, url)).toEqual({ setting: 'allow' })
  expect(await worker(page, blocked)).toEqual({ updated: true })
  await expect(p.getByText('1 saved rule.', { exact: false })).toBeVisible()
  expect(await get(page, url)).toEqual({ setting: 'block' })
  expect(await get(page, url.replace('127.0.0.1', 'localhost'))).toEqual({ setting: 'allow' })
  await d.snap(info.outputPath('site-rules-access.png'))
  const site = (profileId: string) =>
    p.evaluate(
      ({ profileId, origin }) => window.arc.request('siteRestrictions', { profileId, origin }),
      { profileId, origin: new URL(url).origin },
    )
  expect(await site(personal.id)).toEqual({ javascript: ['Focus timer'] })
  expect(await site(studio.id)).toEqual({})
  await d.open(url)
  await d.ready('Document rules')
  await expect
    .poll(() => d.guest('document.readyState === "complete" && (window.loads ?? [])'))
    .toEqual([])
  await d.open(siteSettingsEntry(new URL(url).origin).url)
  const js = p.locator('.ws-site-details').getByLabel('JavaScript', { exact: true })
  await expect(js).toBeDisabled()
  await expect(js).toHaveValue('deny')
  await expect(p.getByText('Blocked by Focus timer')).toBeVisible()
  expect(await worker(page, { clear: true })).toEqual({ cleared: true })
  await expect(js).toBeEnabled()
  await expect(js).toHaveValue('default')
  await js.selectOption('deny')
  expect(await worker(page, { get: url })).toEqual({ result: { setting: 'block' } })
  await worker(page, { ...blocked, setting: 'allow' })
  expect(await get(page, url)).toEqual({ setting: 'block' })
  await change('revokeSiteRules')
  expect(await worker(page, { get: url })).toMatchObject({
    error: expect.stringMatching(/Allow site restrictions/),
  })
  await expect(js).toHaveValue('deny')
  expect((await d.snapshot()).profiles[0].sites[new URL(url).origin]?.permissions).toEqual({
    javascript: 'deny',
  })
})

test('contentSettings quiets an existing page, leaves site grants alone and rejects unsupported scopes', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  await d.open()
  await d.ready('Hotel de Russie')
  const { change, page } = await install(d, profile.id)
  await change('grantSiteRules')
  const muted = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((w) => w.getURL() === url)?.audioMuted,
      d.url,
    )
  expect(await muted()).toBe(false)
  const read = () =>
    page.evaluate(async (primaryUrl) => {
      const api = chrome.contentSettings as unknown as Record<
        string,
        { get: (details: object) => Promise<{ setting: string }> }
      >
      const values: Record<string, string> = {}
      for (const name of ['javascript', 'images', 'notifications', 'camera', 'sound', 'popups'])
        values[name] = (await api[name].get({ primaryUrl })).setting
      return values
    }, d.url)
  const before = await read()
  expect(before).toEqual({
    javascript: 'allow',
    images: 'allow',
    notifications: 'ask',
    camera: 'ask',
    sound: 'allow',
    popups: 'block',
  })
  const result = await page.evaluate(async (primaryPattern) => {
    const api = chrome.contentSettings as unknown as Record<
      string,
      { set: (details: object) => Promise<void> }
    >
    const errors = []
    await api.sound.set({ primaryPattern, setting: 'block' })
    await api.notifications.set({ primaryPattern: '<all_urls>', setting: 'block' })
    for (const request of [
      api.camera.set({ primaryPattern, setting: 'allow' }),
      api.images.set({ primaryPattern, setting: 'block', scope: 'incognito_session_only' }),
      api.javascript.set({ primaryPattern: 'https://example.org/a/*', setting: 'block' }),
      api.images.set({ primaryPattern, secondaryPattern: 'https://example.org/*', setting: 'block' }),
    ]) {
      try {
        await request
      } catch (e) {
        errors.push(String(e))
      }
    }
    return errors
  }, blocked.primaryPattern)
  expect(result).toHaveLength(4)
  await expect.poll(muted).toBe(true)
  expect(await read()).toEqual({ ...before, notifications: 'block', sound: 'block' })
  expect((await d.snapshot()).profiles[0].sites[new URL(d.url).origin]).toBeUndefined()
  await change('revokeSiteRules')
  await expect.poll(muted).toBe(false)
  await change('grantSiteRules')
  expect(await read()).toEqual(before)
})

test('disabled extensions stop applying site rules and an update or removal revokes access', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { change, id, version, page } = await install(d, profile)
  const status = async () => (await change('list')).find((e) => e.id === id)
  await change('grantSiteRules')
  await worker(page, blocked)
  await change('disable')
  const site = () =>
    d.page.evaluate(
      ({ profileId, origin }) => window.arc.request('siteRestrictions', { profileId, origin }),
      { profileId: profile, origin: new URL(d.url).origin },
    )
  expect(await site()).toEqual({})
  await change('enable')
  expect(await site()).toEqual({ javascript: ['Focus timer'] })
  expect(await status()).toMatchObject({ siteRuleCount: 1, siteRulesAccess: true })
  await version('2.0')
  await change('reload')
  expect(await site()).toEqual({})
  expect(await status()).toMatchObject({ version: '2.0', siteRulesAccess: false })
  await change('grantSiteRules')
  await change('remove')
  const again = await install(d, profile)
  expect(again.id).toBe(id)
  expect(await status()).toMatchObject({ siteRulesAccess: false })
  const other = await install(d, profile, false)
  expect(await other.page.evaluate(() => typeof chrome.contentSettings)).toBe('undefined')
  expect(await worker(other.page, { get: d.url })).toEqual({ absent: true })
  await expect(other.change('grantSiteRules')).rejects.toThrow(/contentSettings/)
})

test('contentSettings survives a restart and an exact exemption cannot weaken the Profile default', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { id, change, page } = await install(d, profile)
  await change('grantSiteRules')
  expect(await worker(page, { primaryPattern: '<all_urls>', setting: 'block' })).toEqual({
    updated: true,
  })
  const url = d.url + 'content-sample'
  const primaryPattern = new URL(url).origin + '/*'
  expect(await worker(page, { primaryPattern, setting: 'allow' })).toEqual({ updated: true })
  expect(await get(page, url)).toEqual({ setting: 'allow' })
  await page.close()
  await d.restart()
  const restarted = await options(d, profile, id)
  expect(await get(restarted, url)).toEqual({ setting: 'allow' })
  expect(await get(restarted, url.replace('127.0.0.1', 'localhost'))).toEqual({ setting: 'block' })
  await d.open('arc://settings/content/javascript')
  const web = d.page.locator('.web-settings')
  await web.getByRole('radio', { name: 'Don’t allow sites to use JavaScript' }).check()
  expect(await get(restarted, url)).toEqual({ setting: 'block' })
  await change('revokeSiteRules')
  expect((await d.snapshot()).profiles[0].blockedPermissions).toContain('javascript')
  await d.open(url)
  await d.ready('Document rules')
  await expect
    .poll(() => d.guest('document.readyState === "complete" && (window.loads ?? [])'))
    .toEqual([])
})

test('optional contentSettings can be declined, granted and removed without changing user site permissions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const origin = new URL(d.url).origin
  await d.page.evaluate(async (origin) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      {
        op: 'add',
        path: ['profiles', 0, 'sites', origin],
        value: { permissions: { notifications: 'deny' } },
      },
    ])
  }, origin)
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.sites[origin]?.permissions).toEqual({ notifications: 'deny' })
  await d.open()
  await d.ready('Hotel de Russie')
  const { id, page, change } = await install(d, profile.id, 'optional')
  const permission = { permissions: ['contentSettings'] }
  const current = () => page.evaluate((q) => chrome.permissions.contains(q), permission)
  const ask = async (button: 'Allow' | 'Cancel', both = false) => {
    const choice = page.evaluate(
      (q) => chrome.permissions.request(q),
      both ? { permissions: ['contentSettings', 'tabs'] } : permission,
    )
    const review = d.page.getByRole('dialog', { name: /Allow additional access/ })
    await expect(review).toContainText('See site settings and block features')
    if (button === 'Cancel') await d.snap(info.outputPath('site-restrictions-offer.png'))
    await review.getByRole('button', { name: button, exact: true }).click()
    return choice
  }
  expect(await current()).toBe(false)
  expect(await worker(page, blocked)).toMatchObject({
    error: expect.stringMatching(/contentSettings permission/),
  })
  const denied = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        chrome.contentSettings.javascript.get({ primaryUrl: 'https://example.test/' }, () =>
          resolve(chrome.runtime.lastError?.message),
        )
      }),
  )
  expect(denied).toContain('contentSettings permission')
  await expect(change('grantSiteRules')).rejects.toThrow(/contentSettings/)
  expect(await ask('Cancel')).toBe(false)
  expect(await current()).toBe(false)
  expect(await ask('Allow', true)).toBe(true)
  expect(await current()).toBe(true)
  const restriction = await page.evaluate(async (url) => {
    const api = chrome.contentSettings.notifications as unknown as {
      set: (details: object) => Promise<void>
      get: (details: object) => Promise<{ setting: string }>
    }
    await api.set({ primaryPattern: '<all_urls>', setting: 'ask' })
    return (await api.get({ primaryUrl: url })).setting
  }, d.url)
  expect(restriction).toBe('block')
  const muted = () =>
    d.app.evaluate(
      ({ webContents }, url) =>
        webContents.getAllWebContents().find((w) => w.getURL() === url)?.audioMuted,
      d.url,
    )
  expect(await worker(page, blocked)).toEqual({ updated: true })
  await page.evaluate(async (details) => {
    const api = chrome.contentSettings as unknown as { sound: { set: (d: object) => Promise<void> } }
    await api.sound.set(details)
  }, blocked)
  await expect.poll(muted).toBe(true)
  expect(await get(page, d.url)).toEqual({ setting: 'block' })
  // Returning a different permission cannot restore or discard any rule.
  expect(await page.evaluate(() => chrome.permissions.remove({ permissions: ['tabs'] }))).toBe(true)
  expect(await get(page, d.url)).toEqual({ setting: 'block' })
  await d.open('arc://extensions/?id=' + id)
  const toggle = d.page.getByRole('switch', { name: 'Allow site restrictions' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(d.page.getByText('3 saved rules.', { exact: false })).toBeVisible()
  await toggle.click()
  await expect.poll(current).toBe(false)
  await expect.poll(muted).toBe(false)
  await expect(toggle).toHaveCount(0)
  expect(await worker(page, { get: d.url })).toMatchObject({
    error: expect.stringMatching(/contentSettings permission/),
  })
  expect(await ask('Allow')).toBe(true)
  expect(await get(page, d.url)).toEqual({ setting: 'allow' })
  expect(await worker(page, blocked)).toEqual({ updated: true })
  expect(await page.evaluate((q) => chrome.permissions.remove(q), permission)).toBe(true)
  await expect(toggle).toHaveCount(0)
  const after = (await d.snapshot()).profiles[0]
  expect(after.sites[origin]?.permissions).toEqual(profile.sites[origin].permissions)
})

test('reloading an unpacked extension drops the optional site grant and its rules', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { id, page, change } = await install(d, profile, 'optional')
  const answer = page.evaluate(() => chrome.permissions.request({ permissions: ['contentSettings'] }))
  await d.page
    .getByRole('dialog', { name: /Allow additional access/ })
    .getByRole('button', { name: 'Allow', exact: true })
    .click()
  expect(await answer).toBe(true)
  await worker(page, blocked)
  const site = () =>
    d.page.evaluate(
      ({ profileId, origin }) => window.arc.request('siteRestrictions', { profileId, origin }),
      { profileId: profile, origin: new URL(d.url).origin },
    )
  expect(await site()).toEqual({ javascript: ['Focus timer'] })
  await change('reload')
  expect(await site()).toEqual({})
  const fresh = await options(d, profile, id)
  expect(
    await fresh.evaluate(() => chrome.permissions.contains({ permissions: ['contentSettings'] })),
  ).toBe(false)
  expect(await worker(fresh, blocked)).toMatchObject({
    error: expect.stringMatching(/contentSettings permission/),
  })
})
