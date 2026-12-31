import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab, combine } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, mod, primary } from './browser'

test('Return in the current address refreshes the same pinned pane without appending a history entry', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toHaveLength(0)
  const { activeId } = (await d.snapshot()).spaces[0]
  const before = await d.guest('[location.href, history.length]')
  await d.guest('window.beforeRefresh = true')
  await d.guestKey('L', [primary])
  const field = p.locator('.command [role="combobox"]')
  await expect(field).toHaveValue(d.url + 'next')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect
    .poll(() => d.guest('performance.getEntriesByType("navigation")[0]?.type').catch(() => ''))
    .toBe('reload')
  expect(await d.guest('[location.href, history.length]')).toEqual(before)
  expect(await d.guest('window.beforeRefresh === undefined')).toBe(true)
  expect((await d.snapshot()).spaces[0]).toMatchObject({ activeId, today: [] })
})

test('untouched addresses use the local starter rows, and Return refreshes the selected pane alone', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace('blank')
  const space = data.spaces[0]
  space.theme = { ...emptyTheme, appearance: 'dark' }
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  const pos = { spaceId: space.id, zone: 'today' as const }
  const left = openTab(data, d.url + '#Reading', pos, 'Reading')
  const right = openTab(data, d.url + 'next#Rome', pos, 'Rome')
  expect(combine(data, left.id, right.id, 'horizontal', false, space.id)).toBe(true)
  left.activePage = left.pages[0].id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const panes = p.locator('.page-frame.visible.split')
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value='Keep this draft'; document.title='Reading'")
  await panes.last().locator('.toolbar-url').click()
  await p.keyboard.press('Escape')
  await d.ready('Italian Gardens')
  await d.guest("document.title='Rome'; window.beforeRefresh=true")
  await d.guestKey('L', [primary])
  const editor = p.locator('.command')
  const field = editor.getByRole('combobox')
  const rows = editor.getByRole('option')
  await expect(field).toHaveValue(d.url + 'next#Rome')
  await expect(rows.first().locator('.current-titles bdi')).toHaveText(['Reading', 'Rome'])
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1)).toHaveText('Contact the Team')
  await expect(rows.nth(2)).toContainText('The Browser Company')
  await expect(rows.nth(3)).toContainText('Air Traffic Control')
  await expect(rows.nth(4)).toContainText('Tips for Organizing')
  await expect(editor.locator('.result-trailing,.result-arrow,.delete-suggestion')).toHaveCount(0)
  expect(await editor.boundingBox()).toMatchObject({ width: 766, height: 328 })
  await d.snap(info.outputPath('current-split.png'))
  await field.press('ArrowDown')
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true')
  await field.press('ArrowUp')
  await expect(field).toHaveValue(d.url + 'next#Rome')
  await field.press('Enter')
  await expect(editor).toHaveCount(0)
  await expect
    .poll(() => d.guest('performance.getEntriesByType("navigation")[0]?.type').catch(() => ''))
    .toBe('reload')
  expect(await d.guest('window.beforeRefresh===undefined')).toBe(true)
  await panes.first().locator('.toolbar-url').click()
  await expect(field).toHaveValue(d.url + '#Reading')
  await field.press('Escape')
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep this draft')
})

test('a configured search URL opens as a title, then an edited prefix finds the original visit locally', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace('blank')
  const profile = data.profiles[0]
  profile.engine = 'DuckDuckGo'
  profile.suggest = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const hits: string[] = []
    Object.assign(ses, { addressRequests: hits })
    ses.protocol.handle('https', (req) => {
      hits.push(req.url)
      return new Response('<!doctype html><title>Results for test</title><p>Search</p>', {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  }, profile.id)
  const requests = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'addressRequests') as string[],
      profile.id,
    )
  const url = 'https://duckduckgo.com/?q=test'
  await d.open(url)
  await d.ready('Results for test')
  const p = d.page
  const panel = p.locator('.command')
  const input = panel.getByRole('combobox')
  const rows = panel.getByRole('option')
  await d.guestKey('L', [primary])
  await expect(input).toHaveValue(url)
  await expect(rows.first()).toHaveText('Results for test')
  await expect(rows.nth(1)).toHaveText('Contact the Team')
  await expect
    .poll(() => input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
    .toEqual([0, url.length])
  await d.snap(info.outputPath('current-site.png'))
  await input.press('ArrowRight')
  await input.press('Backspace')
  await expect(input).toHaveValue(url.slice(0, -1))
  await expect(rows.first()).toContainText('Go to URL')
  await expect(rows.nth(1)).toContainText('Results for test')
  await expect(rows.nth(1)).toContainText('duckduckgo.com/?q=test')
  await input.press('ArrowDown')
  await expect(input).toHaveValue('duckduckgo.com/?q=test')
  await input.press('Escape')
  await p.locator('.sidebar .address .address-body').click()
  await expect(panel).toBeVisible()
  await expect(rows.first()).toHaveText('Results for test')
  await expect(panel.locator('.result-detail')).toHaveCount(0)
  expect((await panel.boundingBox())!.width).toBe(350)
  await d.snap(info.outputPath('current-compact.png'))
  expect((await requests()).filter((link) => !link.endsWith('favicon.ico'))).toEqual([url])
})

test('accepting a local address keeps its origin while editing the path and never suggests the completed host online', async ({
  desktop: d,
}) => {
  const data = createWorkspace('blank')
  const profile = data.profiles[0]
  profile.engine = 'DuckDuckGo'
  profile.suggest = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const fixtures = ['http://demohost/', 'http://printer.local:8123/setup?mode=demo#panel']
  await p.evaluate(
    async ({ profileId, fixtures }) => {
      for (const url of fixtures)
        await window.arc.request('visit', {
          profileId,
          page: { title: 'Local page', url },
          count: true,
        })
    },
    { profileId: profile.id, fixtures },
  )
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const hits: string[] = []
    Object.assign(ses, { addressRequests: hits })
    for (const scheme of ['http', 'https']) {
      ses.protocol.handle(scheme, (req) => {
        hits.push(req.url)
        return new Response('<!doctype html><title>Local page</title>', {
          headers: { 'Content-Type': 'text/html' },
        })
      })
    }
  }, profile.id)
  const requests = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'addressRequests') as string[],
      profile.id,
    )
  const input = p.locator('.command [role="combobox"]')
  await p.keyboard.press(mod + '+t')
  await input.pressSequentially('demoh')
  await expect(input).toHaveValue('demohost')
  await input.press('ArrowRight')
  await input.pressSequentially('/jobs')
  await input.press('Enter')
  await d.ready('Local page')
  expect(await d.guest('location.href')).toBe('http://demohost/jobs')
  await d.guestKey('T', [primary])
  await input.pressSequentially('printe')
  await expect(input).toHaveValue('printer.local:8123/setup')
  await input.press('ArrowRight')
  await input.press('Enter')
  await d.ready('Local page')
  expect(await d.guest('location.href')).toBe('http://printer.local:8123/setup')
  // Jumping to the end with native text navigation keeps the
  // abbreviated label until the first edit. Don't change origin then.
  await d.guestKey('T', [primary])
  await input.pressSequentially('printe')
  await expect(input).toHaveValue('printer.local:8123/setup')
  await input.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await input.pressSequentially('/more')
  await input.press('Enter')
  await d.ready('Local page')
  expect(await d.guest('location.href')).toBe('http://printer.local:8123/setup/more')
  expect(
    (await requests()).filter(
      (link) => /demohost|printer\.local/i.test(link) && !link.endsWith('favicon.ico'),
    ),
  ).toEqual([
    'http://demohost/jobs',
    'http://printer.local:8123/setup',
    'http://printer.local:8123/setup/more',
  ])
})

test('pressing Location again cancels edits, including after switching modes and in Peek', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const bar = p.locator('.command input')
  await d.open()
  await d.ready('Hotel de Russie')
  const before = (await d.snapshot()).spaces[0]
  await d.guestClick('input')
  await d.guest("const el=document.activeElement;el.value='A draft';el.setSelectionRange(2,7);true")
  for (const first of ['L', 'T'] as const) {
    await d.guestKey(first, [primary])
    await expect(bar).toBeFocused()
    if (first === 'T') {
      await bar.fill('unsent search')
      await bar.press(mod + '+l')
    }
    await expect(bar).toHaveValue(d.url)
    if (first === 'T') await bar.fill('unsent replacement')
    await bar.press(mod + '+l')
    await expect(bar).toHaveCount(0)
    await expect
      .poll(() =>
        d.guest(
          'document.hasFocus() && [document.activeElement.value,document.activeElement.selectionStart,document.activeElement.selectionEnd]',
        ),
      )
      .toEqual(['A draft', 2, 7])
  }
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const peek = p.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  await d.guest('window.sessionMark=17')
  await d.guestKey('L', [primary])
  await expect(bar).toHaveValue(d.url + 'next')
  await bar.fill('unsent preview')
  await bar.press(mod + '+l')
  await expect(bar).toHaveCount(0)
  await expect(peek).toBeVisible()
  await expect.poll(() => d.guest('document.hasFocus() && window.sessionMark')).toBe(17)
  expect((await d.snapshot()).spaces[0]).toMatchObject({
    activeId: before.activeId,
    today: before.today,
  })
})
