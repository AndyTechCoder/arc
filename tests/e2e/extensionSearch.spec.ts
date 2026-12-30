import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { addStudioProfile } from './studio'
import { pick } from './nativeMenu'

const title = 'Garden Finder'
const template = 'https://find.example/search?q={searchTerms}&from=desktop'

async function reviewer(d: Desktop, answers: number[]) {
  await d.app.evaluate(({ dialog }, answers) => {
    const reviews: Electron.MessageBoxOptions[] = []
    Reflect.set(globalThis, 'enginePrompts', reviews)
    dialog.showMessageBox = async (
      owner: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      reviews.push(options ?? (owner as Electron.MessageBoxOptions))
      return { response: answers.shift() ?? 0, checkboxChecked: false }
    }
  }, answers)
  return () =>
    d.app.evaluate(() => Reflect.get(globalThis, 'enginePrompts') as Electron.MessageBoxOptions[])
}

async function install(d: Desktop) {
  const { id: profileId } = (await d.snapshot()).profiles[0]
  const folder = join(d.profile, 'extension-search')
  await mkdir(folder, { recursive: true })
  const save = (url: string) =>
    writeFile(
      join(folder, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: title,
        version: '1.0',
        chrome_settings_overrides: {
          homepage: 'https://unrelated.example/',
          search_provider: {
            name: 'Garden',
            keyword: 'find.example',
            search_url: url,
            suggest_url: 'https://type.example/?q={searchTerms}',
            encoding: 'UTF-8',
            is_default: true,
          },
        },
      }),
    )
  await save(template)
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, folder)
  const item = await d.page.evaluate(
    async ({ profileId, title }) => {
      const installed = await window.arc.request('extensions', { profileId, op: 'add' })
      return installed.find((item) => item.name === title)
    },
    { profileId, title },
  )
  expect(item?.searchOverride).toEqual({
    name: 'Garden',
    template: template.replace('{searchTerms}', '%s'),
  })
  const id = item!.id
  const run = (
    op: 'list' | 'grantSearch' | 'revokeSearch' | 'disable' | 'enable' | 'reload' | 'remove',
  ) =>
    d.page.evaluate((args) => window.arc.request('extensions', args), {
      profileId,
      id,
      op,
      manager: true,
    })
  return { profileId, id, run, save }
}

test('the extension search destination requires consent and a Profile can change its mind', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const { profileId, id, run } = await install(d)
  const p = d.page
  const read = async () => (await d.snapshot()).profiles[0]
  expect((await read()).extensionSearch).toBeUndefined()
  await d.open('arc://extensions/?id=' + id)
  const toggle = p.getByRole('switch', { name: 'Use as default search engine' })
  await expect(toggle).not.toBeChecked()
  const prompts = await reviewer(d, [0, 1, 0, 1])
  await toggle.click()
  await expect.poll(async () => (await prompts()).length).toBe(1)
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()
  expect((await prompts())[0].detail).toContain('https://find.example')
  await toggle.click()
  await expect(toggle).toBeChecked()
  expect((await read()).extensionSearch?.id).toBe(id)
  expect((await d.snapshot()).profiles[1].extensionSearch).toBeUndefined()
  await toggle.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('extension-search-details.png'))
  await d.open('arc://settings/search')
  const settings = p.locator('.web-settings')
  await expect(settings.getByText('Controlled by Garden Finder', { exact: false })).toBeVisible()
  await expect(
    settings.getByRole('switch', { name: 'Include search engine suggestions' }),
  ).toBeDisabled()
  await settings.getByRole('button', { name: 'Change', exact: true }).click()
  await settings.getByRole('radio', { name: 'Bing' }).check()
  await settings.getByRole('button', { name: 'Set as default' }).click()
  await expect.poll(async () => (await prompts()).length).toBe(3)
  expect((await prompts())[2].message).toContain(title)
  expect((await prompts())[2].detail).toContain('https://www.bing.com')
  expect((await read()).extensionSearch?.id).toBe(id)
  expect((await run('list')).find((e) => e.id === id)?.disabled).toBeFalsy()
  await d.app.evaluate(({ session }, profileId) => {
    const ses = session.fromPartition('persist:arc-' + profileId)
    const calls: string[] = []
    Reflect.set(ses, 'searchCalls', calls)
    ses.protocol.handle('https', (req) => {
      calls.push(req.url)
      return new Response('<title>Garden results</title>', { headers: { 'Content-Type': 'text/html' } })
    })
  }, profileId)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('rome in autumn')
  await expect(p.locator('.result.selected')).toHaveAttribute('aria-description', 'Search Garden')
  await field.press('Enter')
  await d.ready('Garden results')
  expect(await d.guest('location.href')).toBe(
    'https://find.example/search?q=rome%20in%20autumn&from=desktop',
  )
  const calls = await d.app.evaluate(
    ({ session }, profileId) =>
      Reflect.get(session.fromPartition('persist:arc-' + profileId), 'searchCalls') as string[],
    profileId,
  )
  expect(calls.filter((s) => /google|type\.example|unrelated\.example/.test(s))).toEqual([])
  const opened = d.app.waitForEvent('window')
  await p.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }))
  const prefs = await opened
  const choice = prefs.getByLabel('Search engine', { exact: true })
  await expect(choice).toHaveValue('extension:' + id)
  await choice.selectOption('DuckDuckGo')
  await expect(choice).toHaveValue('DuckDuckGo')
  await expect.poll(async () => (await read()).engine).toBe('DuckDuckGo')
  expect((await read()).extensionSearch).toBeUndefined()
  expect((await run('list')).find((e) => e.id === id)?.disabled).toBe(true)
  await prefs.close()
})

test('an unchanged extension search survives restart and never follows a changed template', async ({
  desktop: d,
}) => {
  await d.skip()
  const { id, run, save } = await install(d)
  const binding = async () => (await d.snapshot()).profiles[0].extensionSearch
  await run('grantSearch')
  expect((await binding())?.id).toBe(id)
  await d.restart()
  await run('list')
  expect((await binding())?.id).toBe(id)
  await reviewer(d, [1, 1, 1])
  await run('reload')
  expect((await binding())?.id).toBe(id)
  await save('https://find.example/new?q={searchTerms}')
  await run('reload')
  expect(await binding()).toBeUndefined()
  await run('grantSearch')
  expect((await binding())?.template).toBe('https://find.example/new?q=%s')
  await run('revokeSearch')
  expect(await binding()).toBeUndefined()
  await run('grantSearch')
  await run('disable')
  expect(await binding()).toBeUndefined()
  await run('enable')
  expect(await binding()).toBeUndefined()
  await run('grantSearch')
  await run('remove')
  expect(await binding()).toBeUndefined()
})

test('the previous Site Search stays available while a search extension is in control', async ({
  desktop: d,
}) => {
  await d.skip()
  const { id, run } = await install(d)
  const {
    searches: [site],
  } = (await d.snapshot()).profiles[0]
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  const action = web.getByRole('button', {
    name: 'More actions for ' + site.name + ' (' + site.keyword + ')',
  })
  const selected = web.getByText(site.name + ' (Default)')
  await pick(d, action, ['Make default'], false, 'left')
  await expect(selected).toBeVisible()
  await run('grantSearch')
  const previous = web.getByText(site.name + ' (Previous default)')
  await expect(previous).toBeVisible()
  const cancel = await reviewer(d, [0, 1])
  await web.getByRole('button', { name: 'Change', exact: true }).click()
  await web.getByRole('radio', { name: /Previous default/ }).check()
  await web.getByRole('button', { name: 'Set as default' }).click()
  await expect.poll(async () => (await cancel()).length).toBe(1)
  expect((await cancel())[0].detail).toContain(new URL(site.template).origin)
  await expect(previous).toBeVisible()
  await run('revokeSearch')
  await expect(selected).toBeVisible()
  await run('grantSearch')
  const prompts = await reviewer(d, [1])
  await pick(d, action, ['Make default'], false, 'left')
  await expect(selected).toBeVisible()
  expect((await prompts())[0].detail).toContain(new URL(site.template).origin)
  expect((await run('list')).find((e) => e.id === id)?.disabled).toBe(true)
  expect((await d.snapshot()).profiles[0].defaultSearchId).toBe(site.id)
})

test('reloading a provider while a search change is open invalidates the approval', async ({
  desktop: d,
}) => {
  await d.skip()
  const { run, save } = await install(d)
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () =>
      new Promise((resolve) => {
        Reflect.set(globalThis, 'answerEngine', () => resolve({ response: 1, checkboxChecked: false }))
      })
  })
  const pending = run('grantSearch').then(
    () => '',
    (err) => String(err),
  )
  await expect.poll(() => d.app.evaluate(() => Reflect.has(globalThis, 'answerEngine'))).toBe(true)
  await save('https://new-site.example/?q={searchTerms}')
  await run('reload')
  await d.app.evaluate(() => Reflect.get(globalThis, 'answerEngine')())
  expect(await pending).toContain('changed')
  expect((await d.snapshot()).profiles[0].extensionSearch).toBeUndefined()
  expect((await run('list'))[0].searchOverride?.template).toBe('https://new-site.example/?q=%s')
})

test('an extension can offer a localized GET and changing its fields cancels the old approval', async ({
  desktop: d,
}) => {
  await d.skip()
  const { id, run, save } = await install(d)
  const binding = async () => (await d.snapshot()).profiles[0].extensionSearch
  const language = await d.app.evaluate(({ app }) => app.getLocale())
  const localized =
    'https://find.example/web?hl={language?}&q={searchTerms?}&n={count}&p={startPage?}&enc={inputEncoding}'
  const expected = 'https://find.example/web?hl=' + language + '&q=%s&n=10&p=&enc=UTF-8'
  await save(localized)
  await run('reload')
  expect((await run('list')).find((e) => e.id === id)?.searchOverride?.template).toBe(expected)
  expect(await binding()).toBeUndefined()
  const prompts = await reviewer(d, [1])
  await run('grantSearch')
  expect((await prompts())[0].detail).toContain('https://find.example')
  expect((await binding())?.template).toBe(expected)
  await d.restart()
  expect((await binding())?.template).toBe(expected)
  await save(localized.replace('{count}', '{count?}'))
  await run('reload')
  expect(await binding()).toBeUndefined()
  expect((await run('list')).find((e) => e.id === id)?.searchOverride?.template).toBe(
    expected.replace('n=10', 'n='),
  )
})
