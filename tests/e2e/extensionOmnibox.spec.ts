import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'

const control = (
  d: Desktop,
  profileId: string,
  id: string,
  op: 'disable' | 'options' | 'enable' | 'remove' | 'reload' | 'list',
) =>
  d.page.evaluate(
    ({ profileId, id, op }) => window.arc.request('extensions', { profileId, id, op, manager: true }),
    { profileId, id, op },
  )

async function options(d: Desktop, profileId: string, id: string) {
  const wait = d.app.waitForEvent('window')
  await control(d, profileId, id, 'options')
  const page = await wait
  await expect(page.getByText('Lookup settings')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}

async function install(
  d: Desktop,
  keyword: string | undefined = 'museum',
  name = 'Art index',
  slow = false,
) {
  const profileId = (await d.snapshot()).profiles[0].id
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const version = async (version: string) =>
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version,
        omnibox: keyword ? { keyword } : undefined,
        options_ui: { page: 'options.html', open_in_tab: false },
        background: { service_worker: 'worker.js' },
      }),
    )
  await version('1.0')
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><p>Lookup settings</p>')
  await writeFile(
    join(dir, 'worker.js'),
    [
      'const api=chrome.omnibox, events=[]',
      'let later,opened',
      'function register(){if(!api)return',
      ' api.onInputStarted.addListener(()=>events.push(["start"]))',
      ' api.onInputChanged.addListener((text,suggest)=>{',
      '   events.push(["change",text])',
      '   if (text==="old"){ later=suggest;return }',
      '   if(!text)return',
      '   suggest([{content:"postcard",description:"<match>Rome</match> <dim>at the <url>museum</url></dim>",deletable:true},',
      '     {content:"untrusted",description:"<img src=outside>"},',
      '     {content:"detail",description:"Art &amp; design"}])',
      '   if (later)later([{content:"late",description:"Late answer"}])',
      ' })',
      ' api.onInputEntered.addListener((value,mode)=>{',
      '   events.push(["enter",value,mode])',
      '   if(value==="postcard")chrome.tabs.create({url:' +
        JSON.stringify(d.url + 'postcard') +
        ',active:mode!=="newBackgroundTab"}).then(t=>{opened=t.id})',
      ' })',
      ' api.onInputCancelled.addListener(()=>events.push(["cancel"]))',
      ' api.onDeleteSuggestion.addListener(value=>events.push(["delete",value]))',
      '}',
      slow ? 'setTimeout(register, 1500)' : 'register()',
      'chrome.runtime.onMessage.addListener((message,_,reply)=>{',
      ' if(message==="events"){ reply({events,available:!!api}); return }',
      ' if(message==="opened"){ reply(opened||null);return }',
      ' if(message==="version"){ reply(chrome.runtime.getManifest().version); return }',
      ' api.setDefaultSuggestion({description:"Search for <match>%s</match> on paper"},()=>reply(chrome.runtime.lastError?.message||"ok"))',
      ' return true',
      '})',
    ].join('\n'),
  )
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const { id } = await d.page.evaluate(
    async ({ profileId, name }) =>
      (await window.arc.request('extensions', { profileId, op: 'add' })).find(
        (item) => item.name === name,
      )!,
    { profileId, name },
  )
  const page = await options(d, profileId, id)
  return { page, id, profileId, version }
}

const read = (page: Page) =>
  page.evaluate(
    async () =>
      (await chrome.runtime.sendMessage('events')) as { events: string[][]; available: boolean },
  )
const events = async (page: Page) => (await read(page)).events
const open = async (d: Desktop, key = 'museum', address = false) => {
  const p = d.page
  await p.keyboard.press(mod + (address ? '+l' : '+t'))
  const field = p.locator('.command input')
  await field.fill(key)
  await expect(p.locator('.extension-hint')).toBeVisible()
  await field.press('Tab')
  await expect(p.locator('.command .scope')).toHaveText('Art index')
  await expect(field).toHaveValue('')
  return field
}

test('a keyword worker receives only explicit scoped edits, handles a stale callback and opens its chosen result', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const { page } = await install(d)
  expect(await read(page)).toEqual({ events: [], available: true })
  expect(await page.evaluate(() => chrome.runtime.sendMessage('default'))).toBe('ok')
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('muse')
  await expect(p.locator('.extension-hint')).toHaveCount(0)
  await field.fill('MUSEUM')
  const hint = p.locator('.extension-hint')
  await expect(hint).toHaveText('Art indexTab')
  await field.press('Space')
  await field.type('outside')
  await expect(hint).toHaveCount(0)
  expect(await events(page)).toEqual([])
  await field.fill('museum')
  await hint.click()
  await expect(p.locator('.scope')).toHaveText('Art index')
  const rows = p.locator('.command .result')
  await expect(rows).toHaveText(['Search for on paper'])
  await field.fill('old')
  await expect.poll(() => events(page)).toContainEqual(['change', 'old'])
  await field.fill('print')
  await expect(rows).toHaveText(['Search for print on paper', 'Rome at the museum', 'Art & design'])
  await expect(rows.nth(1).locator('.keyword-url.keyword-dim')).toHaveText('museum')
  await expect(rows.first().locator('.keyword-match')).toHaveText('print')
  await d.snap(info.outputPath('extension-keyword.png'))
  await field.press('ArrowDown')
  await expect(field).toHaveValue('postcard')
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  expect(await events(page)).toEqual([
    ['start'],
    ['change', ''],
    ['change', 'old'],
    ['change', 'print'],
    ['enter', 'postcard', 'newForegroundTab'],
  ])
})

test('the keyword worker only receives committed text and keeps its last suggestions after a cancelled composition', async ({
  desktop: d,
}) => {
  await d.skip()
  const { page } = await install(d)
  const field = await open(d)
  await expect(field).toBeFocused()
  const cdp = await d.page.context().newCDPSession(d.page)
  try {
    const compose = (text: string) =>
      cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    const rows = d.page.locator('.command .result')
    await compose('びじゅつかん')
    await expect(field).toHaveValue('びじゅつかん')
    await compose('美術館')
    await expect(field).toHaveValue('美術館')
    await cdp.send('Input.insertText', { text: '美術館' })
    await expect(rows).toHaveCount(3)
    const changes = [['start'], ['change', ''], ['change', '美術館']]
    await expect.poll(() => events(page)).toEqual(changes)
    await compose('の')
    await expect(field).toHaveValue('美術館の')
    // A click on a draft must not submit the worker's previous query.
    await rows.first().click()
    await expect(field).toHaveValue('美術館の')
    expect(await events(page)).toEqual(changes)
    await compose('')
    await expect(field).toHaveValue('美術館')
    await expect(rows).toHaveCount(3)
    await field.press('Enter')
    await expect.poll(() => events(page)).toEqual([...changes, ['enter', '美術館', 'newForegroundTab']])
  } finally {
    await cdp.detach()
  }
})

test('keyword deletion, cancellation, address edits and background submissions use the active session', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const { page } = await install(d)
  const field = await open(d, 'museum', true)
  await field.fill('ink')
  const rows = p.locator('.command .result')
  await expect(rows).toHaveCount(3)
  await field.press('ArrowDown')
  await field.press(mod + '+Alt+Backspace')
  await expect(rows).toHaveText(['ink', 'Art & design'])
  await expect.poll(() => events(page)).toContainEqual(['delete', 'postcard'])
  await field.press('Shift+Enter')
  await expect(p.locator('.command')).toHaveCount(0)
  await expect.poll(() => events(page)).toContainEqual(['enter', 'ink', 'currentTab'])
  await open(d)
  await field.fill('blue')
  await expect(rows).toHaveCount(3)
  await field.press('ArrowDown')
  await field.press(mod + '+Enter')
  await expect.poll(() => events(page)).toContainEqual(['enter', 'postcard', 'newBackgroundTab'])
  await expect.poll(() => page.evaluate(() => chrome.runtime.sendMessage('opened'))).toBeGreaterThan(0)
  await expect(field).toHaveValue('')
  await expect(p.locator('.command .scope')).toBeVisible()
  await expect.poll(() => d.guest('document.title')).toBe('Hotel de Russie')
  await field.press('Backspace')
  await expect(field).toHaveValue('museum')
  await expect.poll(async () => (await events(page)).filter((e) => e[0] === 'cancel')).toHaveLength(1)
})

test('keyword labels survive restarts, live page suggestions stay inert and disabling the extension dismisses scoped input', async ({
  desktop: d,
}) => {
  await d.skip()
  const { page, profileId, id, version } = await install(d)
  const setInDocument = (page: Page) =>
    page.evaluate(async () => {
      await chrome.omnibox.setDefaultSuggestion({ description: 'Look up <dim>%s</dim>' })
      return typeof chrome.omnibox.onInputChanged?.addListener
    })
  expect(await setInDocument(page)).toBe('function')
  await d.restart()
  const p = d.page
  const restarted = await options(d, profileId, id)
  await restarted.evaluate(() => {
    chrome.omnibox.onInputChanged.addListener((text, suggest) => {
      if (text === 'old')
        suggest([{ description: '&lt;img&gt; <url>Paper</url>', content: 'paper', deletable: true }])
    })
  })
  const field = await open(d)
  await field.fill('old')
  const rows = p.locator('.command .result')
  await expect(rows).toHaveText(['Look up old', '<img> Paper'])
  await expect(rows.locator('img')).toHaveCount(0)
  await rows.nth(1).hover()
  await p.getByRole('button', { name: 'Delete Suggestion' }).click()
  await expect(rows).toHaveCount(1)
  await expect.poll(() => events(restarted)).toContainEqual(['delete', 'paper'])
  await field.fill('unsubmitted')
  await control(d, profileId, id, 'disable')
  await expect(p.locator('.command')).toHaveCount(0)
  expect(JSON.stringify(await d.snapshot())).not.toContain('unsubmitted')
  await control(d, profileId, id, 'enable')
  await version('2.0')
  await control(d, profileId, id, 'reload')
  await options(d, profileId, id)
  await open(d)
  await field.fill('ink')
  await expect(rows).toHaveText(['ink', 'Rome at the museum', 'Art & design'])
  await control(d, profileId, id, 'remove')
  await expect(p.locator('.command')).toHaveCount(0)
})

test('the extension keyword follows a Profile, leaves a Site Search intact and cannot be invoked in Incognito', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const { id, page, profileId } = await install(d)
  const other = await install(d, 'github.com', 'Other index')
  const empty = await install(d, '', 'No keyword')
  expect(await read(empty.page)).toEqual({ available: false, events: [] })
  expect(await empty.page.evaluate(() => typeof chrome.omnibox)).toBe('undefined')
  await d.open('arc://extensions/?id=' + id)
  await expect(p.getByText('Command Bar shortcut')).toBeVisible()
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('github.com')
  await expect(p.locator('.extension-hint')).toHaveCount(0)
  await expect(p.locator('.site-hint')).toContainText('GitHub')
  await field.press('Tab')
  await field.fill('do not share')
  await field.press('Escape')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  expect(await events(other.page)).toEqual([])
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  const [item] = (await control(d, profileId, id, 'list')).filter((e) => e.id === id)
  const launch = (win: Page) =>
    win.evaluate(
      ({ id, profileId, path, version }) =>
        window.arc.request('keywordInput', {
          key: crypto.randomUUID(),
          id,
          profileId,
          path,
          version,
          op: 'start',
          keyword: 'museum',
        }),
      { profileId, id, path: item.path, version: item.version },
    )
  expect(await launch(p)).toBe(false)
  await p.keyboard.press(mod + '+t')
  await field.fill('museum')
  await expect(p.locator('.extension-hint')).toHaveCount(0)
  const next = d.app.waitForEvent('window')
  await p.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  const privatePage = await next
  await expect(privatePage.locator('.app')).toBeVisible()
  expect(await launch(privatePage)).toBe(false)
  expect(await events(page)).toEqual([])
})

test('a keyword worker accepts the first query after a cold launch without opening an extension page', async ({
  desktop: d,
}) => {
  await d.skip()
  const { profileId, id } = await install(d)
  await d.restart()
  const field = await open(d)
  await field.fill('brush')
  const rows = d.page.locator('.command .result')
  await expect(rows).toHaveText(['brush', 'Rome at the museum', 'Art & design'])
  await field.press('Escape')
  await expect(d.page.locator('.command .scope')).toHaveCount(0)
  await expect(field).toHaveValue('')
  await field.fill('a private search')
  await field.press('Escape')
  const page = await options(d, profileId, id)
  await expect
    .poll(() => events(page))
    .toEqual([['start'], ['change', ''], ['change', 'brush'], ['cancel']])
})

test('a late keyword worker receives the changes that arrived during registration in order', async ({
  desktop: d,
}) => {
  await d.skip()
  const { profileId, id } = await install(d, 'museum', 'Art index', true)
  await d.restart()
  const field = await open(d)
  await field.fill('brush')
  await expect(d.page.locator('.command .result')).toHaveText([
    'brush',
    'Rome at the museum',
    'Art & design',
  ])
  await field.press('Escape')
  const page = await options(d, profileId, id)
  await expect
    .poll(() => events(page))
    .toEqual([['start'], ['change', ''], ['change', 'brush'], ['cancel']])
})

test('rapid keyword reactivation keeps the current worker after an immediate folder update', async ({
  desktop: d,
}) => {
  await d.skip()
  const { id, profileId, version } = await install(d)
  for (const next of ['2.0', '3.0', '4.0']) {
    await control(d, profileId, id, 'disable')
    await control(d, profileId, id, 'enable')
    await version(next)
    await control(d, profileId, id, 'reload')
    // No extension UI or probe should have to wake the worker before a
    // keyword edit. The initial text and subsequent query arrive once.
    const field = await open(d)
    await field.fill('ink')
    await expect(d.page.locator('.command .result')).toHaveText([
      'ink',
      'Rome at the museum',
      'Art & design',
    ])
    await field.press('Escape')
    await field.press('Escape')
    const page = await options(d, profileId, id)
    expect(await page.evaluate(() => chrome.runtime.sendMessage('version'))).toBe(next)
    await expect
      .poll(() => events(page))
      .toEqual([['start'], ['change', ''], ['change', 'ink'], ['cancel']])
  }
})
