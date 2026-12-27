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

async function install(d: Desktop, profileId: string, permission = true) {
  const name = permission ? 'Reading size' : 'Plain text'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const version = (version: string) =>
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version,
        permissions: permission ? ['fontSettings'] : [],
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
      chrome.fontSettings.setFont({ genericFamily: 'serif', script: 'Hant', fontId: 'Test' }),
    ),
  ).rejects.toThrow(/Zyyy/)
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
