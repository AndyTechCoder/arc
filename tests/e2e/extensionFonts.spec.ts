import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'
import { family, sizes } from './fontSample'

function control(d: Desktop, profileId: string, id: string) {
  return (
    op:
      | 'options'
      | 'disable'
      | 'enable'
      | 'reload'
      | 'remove'
      | 'list'
      | 'grantFontSettings'
      | 'revokeFontSettings',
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
  await expect(page.getByText('Type controls')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}

async function install(d: Desktop, profileId: string, permission: boolean | 'optional' = true) {
  const name = permission === 'optional' ? 'Adapted type' : permission ? 'Reading size' : 'Plain text'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const version = (version: string) =>
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version,
        permissions: permission === true ? ['fontSettings'] : [],
        optional_permissions: permission === 'optional' ? ['fontSettings'] : [],
        options_ui: { page: 'options.html', open_in_tab: false },
        background: { service_worker: 'worker.js' },
      }),
    )
  await version('1.0')
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><title>Reading</title><p>Type controls</p>')
  await writeFile(
    join(dir, 'worker.js'),
    [
      'chrome.runtime.onMessage.addListener((message,_,reply)=>{',
      ' const f=chrome.fontSettings',
      ' if(!f){reply({absent:true});return}',
      ' const done=value=>reply({value,error:chrome.runtime.lastError?.message})',
      ' if(message.list)f.getFontList(list=>done(list?.length))',
      ' else if(message.set)f.setDefaultFontSize({pixelSize:message.set},()=>done(true))',
      ' else if(message.clear)f.clearDefaultFontSize(()=>done(true))',
      ' else f.getDefaultFontSize(done)',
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

test('fontSettings needs an explicit grant and changes new pages in just one Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const [personal, studio] = (await d.snapshot()).profiles
  const { id, page, change } = await install(d, personal.id)
  for (const request of [{}, { list: true }, { set: 24 }])
    expect(await worker(page, request)).toMatchObject({
      error: expect.stringMatching(/Allow font settings/),
    })
  await expect(page.evaluate(() => chrome.fontSettings.getFontList())).rejects.toThrow(
    /Allow font settings/,
  )
  await d.open('arc://extensions/?id=' + id)
  const grant = p.getByRole('switch', { name: 'Allow font settings' })
  await expect(grant).toHaveAttribute('aria-checked', 'false')
  await grant.click()
  await expect(grant).toHaveAttribute('aria-checked', 'true')
  expect(await worker(page, {})).toEqual({
    value: { pixelSize: 16, levelOfControl: 'controllable_by_this_extension' },
  })
  const installed = await page.evaluate(async (family) => {
    const fonts = await chrome.fontSettings.getFontList()
    return fonts.find((entry) => entry.fontId === family)
  }, family)
  expect(installed).toEqual({ fontId: family, displayName: family })
  await page.evaluate(() => {
    const changes: unknown[] = []
    Object.assign(window, { changes })
    chrome.fontSettings.onDefaultFontSizeChanged.addListener((value) => changes.push(value))
    chrome.fontSettings.onFontChanged.addListener((value) => changes.push(value))
  })
  expect(await worker(page, { set: 24 })).toEqual({ value: true })
  await page.evaluate(async (family) => {
    const api = chrome.fontSettings
    await api.setDefaultFixedFontSize({ pixelSize: 19 })
    await api.setMinimumFontSize({ pixelSize: 10 })
    await api.setFont({ genericFamily: 'standard', script: 'Zyyy', fontId: family })
  }, family)
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'changes')))
    .toEqual([
      { pixelSize: 24, levelOfControl: 'controlled_by_this_extension' },
      {
        fontId: family,
        script: 'Zyyy',
        genericFamily: 'standard',
        levelOfControl: 'controlled_by_this_extension',
      },
    ])
  await expect(p.getByText('4 saved settings.', { exact: false })).toBeVisible()
  await d.snap(info.outputPath('extension-font-settings.png'))
  expect((await d.snapshot()).profiles[0].pageFonts).toBeUndefined()
  expect(await control(d, studio.id, id)('list')).toEqual([])
  await d.open()
  await d.ready('Hotel de Russie')
  const custom = { regular: '24px', fixed: '19px', tiny: '10px', matches: true }
  expect(await sizes(d)).toEqual(custom)
  expect(await d.guest('typeof window.chrome?.fontSettings')).toBe('undefined')
  await d.guest('document.querySelector("input").value="Reading draft"')
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await sizes(d)).toMatchObject({ regular: '16px', fixed: '13px', tiny: '4px' })
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Hotel de Russie')
  await d.open('arc://settings/fonts')
  await p.getByRole('button', { name: 'Manage font settings for Reading size' }).click()
  await expect(grant).toHaveAttribute('aria-checked', 'true')
  await grant.click()
  await expect(grant).toHaveAttribute('aria-checked', 'false')
  await expect(page.evaluate(() => chrome.fontSettings.getDefaultFontSize())).rejects.toThrow(
    /Allow font settings/,
  )
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Reading draft')
  expect(await sizes(d)).toEqual(custom)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await sizes(d)).toMatchObject({ regular: '16px', fixed: '13px', tiny: '4px' })
  await change('grantFontSettings')
  expect(await worker(page, {})).toMatchObject({ value: { pixelSize: 16 } })
})

test('font overrides survive relaunch, pause when disabled and never pass to replacement packages', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { id, page, version, change } = await install(d, profile)
  const status = async () => (await change('list')).find((e) => e.id === id)
  await change('grantFontSettings')
  await worker(page, { set: 22 })
  expect(await status()).toMatchObject({ fontSettingCount: 1, fontSettingsAccess: true })
  await d.restart()
  expect(await status()).toMatchObject({ fontSettingCount: 1, fontSettingsAccess: true })
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await sizes(d)).toMatchObject({ regular: '22px', fixed: '13px' })
  await change('disable')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(await sizes(d)).toMatchObject({ regular: '16px', fixed: '13px' })
  await change('enable')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await sizes(d)).toMatchObject({ regular: '22px', fixed: '13px' })
  await version('2.0')
  await change('reload')
  expect(await status()).toMatchObject({ version: '2.0', fontSettingsAccess: false })
  await change('grantFontSettings')
  await change('remove')
  const again = await install(d, profile)
  expect(again.id).toBe(id)
  expect(await status()).toMatchObject({ fontSettingsAccess: false })
  const other = await install(d, profile, false)
  expect(await other.page.evaluate(() => typeof chrome.fontSettings)).toBe('undefined')
  expect(await worker(other.page, { get: true })).toEqual({ absent: true })
  await expect(other.change('grantFontSettings')).rejects.toThrow(/fontSettings/)
})

test('clearing one font setting reveals later Profile edits and notifies the extension', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { page, change } = await install(d, profile)
  await change('grantFontSettings')
  await worker(page, { set: 24 })
  await page.evaluate(() => {
    const changes: unknown[] = []
    Object.assign(window, { changes })
    chrome.fontSettings.onDefaultFontSizeChanged.addListener((value) => changes.push(value))
  })
  await d.open('arc://settings/appearance')
  const size = d.page.locator('.web-settings').getByRole('combobox', { name: 'Font size' })
  await size.selectOption('20')
  await expect.poll(async () => (await d.snapshot()).profiles[0].pageFonts?.size).toBe(20)
  expect(await worker(page, {})).toEqual({
    value: { pixelSize: 24, levelOfControl: 'controlled_by_this_extension' },
  })
  expect(await worker(page, { clear: true })).toEqual({ value: true })
  const changes = () => page.evaluate(() => Reflect.get(window, 'changes'))
  await expect
    .poll(changes)
    .toEqual([{ pixelSize: 20, levelOfControl: 'controllable_by_this_extension' }])
  await size.selectOption('12')
  await expect.poll(changes).toHaveLength(2)
  expect((await changes())[1]).toEqual({
    pixelSize: 12,
    levelOfControl: 'controllable_by_this_extension',
  })
  await expect(
    page.evaluate(() =>
      chrome.fontSettings.setFont({ genericFamily: 'serif', script: 'Zzzz', fontId: 'Test' }),
    ),
  ).rejects.toThrow(/Unknown font script/)
  await expect(
    page.evaluate(() => chrome.fontSettings.setMinimumFontSize({ pixelSize: -9 })),
  ).rejects.toThrow(/Unsupported font size/)
  await change('revokeFontSettings')
  await size.selectOption('16')
  await expect.poll(async () => (await d.snapshot()).profiles[0].pageFonts?.size).toBe(16)
  await expect(page.evaluate(() => chrome.fontSettings.getMinimumFontSize())).rejects.toThrow(
    /Allow font settings/,
  )
  expect(await changes()).toHaveLength(2)
})

test('optional font access and the settings it controls end together', async ({ desktop: d }, info) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { page, id, change } = await install(d, profile, 'optional')
  const fonts = { permissions: ['fontSettings'] }
  const current = () => page.evaluate((q) => chrome.permissions.contains(q), fonts)
  const ask = async (choice: string) => {
    const approval = page.evaluate((q) => chrome.permissions.request(q), fonts)
    const review = d.page.getByRole('dialog', { name: /Allow additional access/ })
    await expect(review).toContainText('List installed fonts and change the default fonts')
    await review.getByRole('button', { name: choice, exact: true }).click()
    return approval
  }
  expect(await current()).toBe(false)
  expect(await page.evaluate(() => typeof chrome.fontSettings?.getFontList)).toBe('function')
  await expect(page.evaluate(() => chrome.fontSettings.getFontList())).rejects.toThrow(/fontSettings/)
  expect(await worker(page, { set: 24 })).toMatchObject({ error: expect.stringMatching(/fontSettings/) })
  await expect(change('grantFontSettings')).rejects.toThrow(/fontSettings/)
  expect(await ask('Cancel')).toBe(false)
  expect(await current()).toBe(false)
  expect(await ask('Allow')).toBe(true)
  expect(await current()).toBe(true)
  expect((await worker(page, { list: true })).value).toBeGreaterThan(0)
  await worker(page, { set: 24 })
  expect(await page.evaluate(() => chrome.fontSettings.getDefaultFontSize())).toMatchObject({
    pixelSize: 24,
    levelOfControl: 'controlled_by_this_extension',
  })
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(await sizes(d)).toMatchObject({ regular: '24px', fixed: '13px' })
  await d.open('arc://extensions/?id=' + id)
  const toggle = d.page.getByRole('switch', { name: 'Allow font settings' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(d.page.getByText('1 saved setting.', { exact: false })).toBeVisible()
  await d.snap(info.outputPath('optional-fonts.png'))
  await toggle.click()
  await expect.poll(current).toBe(false)
  await expect(toggle).toHaveCount(0)
  expect(await worker(page, {})).toMatchObject({ error: expect.stringMatching(/fontSettings/) })
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  expect(await sizes(d)).toMatchObject({ regular: '16px', fixed: '13px' })
  expect(await ask('Allow')).toBe(true)
  expect(await page.evaluate(() => chrome.fontSettings.getDefaultFontSize())).toMatchObject({
    pixelSize: 16,
    levelOfControl: 'controllable_by_this_extension',
  })
  await worker(page, { set: 22 })
  expect(await page.evaluate((q) => chrome.permissions.remove(q), fonts)).toBe(true)
  expect(await current()).toBe(false)
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await sizes(d)).toMatchObject({ regular: '16px' })
})

test('two font extensions keep the most recent approval on top across both permission paths', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const required = await install(d, profile)
  await required.change('grantFontSettings')
  await worker(required.page, { set: 20 })
  const optional = await install(d, profile, 'optional')
  const ask = optional.page.evaluate(() => chrome.permissions.request({ permissions: ['fontSettings'] }))
  await d.page
    .getByRole('dialog', { name: /Allow additional access/ })
    .getByRole('button', { name: 'Allow', exact: true })
    .click()
  expect(await ask).toBe(true)
  const current = () => optional.page.evaluate(() => chrome.fontSettings.getDefaultFontSize())
  expect(await current()).toMatchObject({
    pixelSize: 20,
    levelOfControl: 'controlled_by_other_extensions',
  })
  await worker(optional.page, { set: 24 })
  expect(await current()).toMatchObject({
    pixelSize: 24,
    levelOfControl: 'controlled_by_this_extension',
  })
  await worker(required.page, { set: 22 })
  expect((await current()).pixelSize).toBe(24)
  await required.change('revokeFontSettings')
  await required.change('grantFontSettings')
  await worker(required.page, { set: 21 })
  expect(await current()).toMatchObject({
    pixelSize: 21,
    levelOfControl: 'controlled_by_other_extensions',
  })
  await required.change('revokeFontSettings')
  expect(await current()).toMatchObject({
    pixelSize: 24,
    levelOfControl: 'controlled_by_this_extension',
  })
  await optional.change('reload')
  const reopened = await options(d, profile, optional.id)
  expect(
    await reopened.evaluate(() => chrome.permissions.contains({ permissions: ['fontSettings'] })),
  ).toBe(false)
  expect(await worker(reopened, {})).toMatchObject({ error: expect.stringMatching(/fontSettings/) })
})

test('approving the same reader again cannot release a pending font list', async ({ desktop: d }) => {
  test.skip(process.platform !== 'linux', 'The font list is asynchronous on Linux.')
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  const { page } = await install(d, profile, 'optional')
  const fonts = { permissions: ['fontSettings'] }
  const approve = async () => {
    const approval = page.evaluate((q) => chrome.permissions.request(q), fonts)
    await d.page
      .getByRole('dialog', { name: /Allow additional access/ })
      .getByRole('button', { name: 'Allow', exact: true })
      .click()
    expect(await approval).toBe(true)
  }
  await approve()
  // Hold just this lookup. Use synthetic family names and restore the
  // system call as soon as the request has reached the main process.
  await d.app.evaluate(({ app }) => {
    const child = process.getBuiltinModule('node:child_process')!
    const original = child.execFile
    Reflect.set(child, 'execFile', (name: string, ...args: unknown[]) => {
      if (name !== '/usr/bin/fc-list') return Reflect.apply(original, child, [name, ...args])
      child.execFile = original
      const finish = args.at(-1) as (error: null, result: { stdout: string }) => void
      Reflect.set(app, 'resumeFonts', () => finish(null, { stdout: 'Specimen Sans\n' }))
    })
  })
  const pending = page.evaluate(() =>
    chrome.fontSettings.getFontList().then(
      () => 'released',
      (error: Error) => error.message,
    ),
  )
  await expect.poll(() => d.app.evaluate(({ app }) => Reflect.has(app, 'resumeFonts'))).toBe(true)
  expect(await page.evaluate((q) => chrome.permissions.remove(q), fonts)).toBe(true)
  await approve()
  await d.app.evaluate(({ app }) => {
    Reflect.get(app, 'resumeFonts')()
    Reflect.deleteProperty(app, 'resumeFonts')
  })
  expect(await pending).toContain('font permission changed')
  expect((await page.evaluate(() => chrome.fontSettings.getFontList())).length).toBeGreaterThan(0)
})
test('a font grant can change Cyrillic independently, remove its last choice and leave another Profile alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal] = (await d.snapshot()).profiles
  const { page, change, id } = await install(d, personal.id)
  const fontId = process.platform === 'darwin' ? 'Menlo' : 'DejaVu Sans Mono'
  const field = { genericFamily: 'serif', script: 'Cyrl' } as const
  const get = () => page.evaluate((field) => chrome.fontSettings.getFont(field), field)
  const events = () => page.evaluate(() => Reflect.get(window, 'fontChanges'))
  await expect(get()).rejects.toThrow(/Allow font settings/)
  await change('grantFontSettings')
  const baseline = await get()
  expect(baseline.levelOfControl).toBe('controllable_by_this_extension')
  const common = () => page.evaluate(() => chrome.fontSettings.getFont({ genericFamily: 'serif' }))
  const original = await common()
  await page.evaluate(
    async (details) => {
      const fontChanges: unknown[] = []
      Object.assign(window, { fontChanges })
      chrome.fontSettings.onFontChanged.addListener((value) => fontChanges.push(value))
      await chrome.fontSettings.setFont(details)
      await chrome.fontSettings.setFont(details)
    },
    { ...field, fontId },
  )
  const value = { fontId, levelOfControl: 'controlled_by_this_extension' }
  expect(await get()).toEqual(value)
  expect(await common()).toEqual(original)
  await expect.poll(events).toEqual([{ ...field, ...value }])
  expect((await change('list')).find((e) => e.id === id)).toMatchObject({ fontSettingCount: 1 })
  const widths = () =>
    d.guest<number[]>(`(()=>{
    const sample=document.createElement('span')
    sample.textContent='Wellington III iii WWW 300'
    sample.style.cssText='display:inline-block;font-size:30px;white-space:nowrap'
    document.body.append(sample)
    const widths=[['en','serif'],['ru','serif'],['en','"${fontId}"']].map(([lang,family])=>{
      sample.lang=lang
      sample.style.fontFamily=family
      return sample.getBoundingClientRect().width
    })
    sample.remove()
    return widths
  })()`)
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await widths()
  expect(first[0]).not.toBe(first[2])
  expect(first[1]).toBe(first[2])
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open(d.url + '?studio')
  await d.ready('A postcard from Rome')
  const other = await widths()
  expect(other[1]).not.toBe(other[2])
  await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.ready('Hotel de Russie')
  await page.evaluate((field) => chrome.fontSettings.clearFont(field), field)
  await expect.poll(events).toEqual([
    { ...field, ...value },
    { ...field, ...baseline },
  ])
  expect(await get()).toEqual(baseline)
  expect((await change('list')).find((e) => e.id === id)).toMatchObject({ fontSettingCount: 0 })
  expect((await d.snapshot()).profiles[0].pageFonts).toBeUndefined()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const fresh = await widths()
  expect(fresh[1]).not.toBe(fresh[2])
})
