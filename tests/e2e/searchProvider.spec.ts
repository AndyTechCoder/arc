import { test, expect, mod, primary, type Desktop } from './browser'
import { searchAction } from './searchActions'
import { optInMax } from './max'

async function create(d: Desktop, template = d.url + '?q=%s') {
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await web.getByRole('button', { name: 'Add', exact: true }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel('Name', { exact: true }).fill('Garden tours')
  await form.getByLabel('Shortcut', { exact: true }).fill('tour')
  await form.getByLabel(/URL with/).fill(template)
  await form.getByRole('button', { name: 'Add' }).click()
  const button = web.getByRole('button', { name: 'More actions for Garden tours (tour)' })
  await expect(button).toBeVisible()
  return { web, button }
}

test('a Site Search path opens several segments and completes that same path from history', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await create(d, d.url + 'gardens/%s?style=cards')
  const field = p.locator('.command input')
  const open = async () => {
    await p.keyboard.press(mod + '+t')
    await field.fill('tour')
    await field.press('Tab')
    await expect(p.locator('.command .scope')).toHaveText('Garden tours')
  }
  await open()
  await field.fill('rome/villa borghese')
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.href')).toBe(d.url + 'gardens/rome/villa%20borghese?style=cards')
  await open()
  await field.pressSequentially('rome/')
  await expect(field).toHaveValue('rome/villa borghese')
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    5, 19,
  ])
  await field.press('Backspace')
  await expect(field).toHaveValue('rome/')
  await field.pressSequentially('garden')
  await field.press('Enter')
  await expect.poll(() => d.guest('location.href')).toBe(d.url + 'gardens/rome/garden?style=cards')
})

test('a fixed keyword opens its address on Return and never takes Tab or extra words', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const destination = d.url + 'next'
  const { web, button } = await create(d, destination)
  await searchAction(button, 'Deactivate')
  const activate = web.getByRole('button', { name: 'Activate Garden tours (tour)' })
  await expect(activate).toBeVisible()
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('tour')
  await expect(p.locator('.result.selected .result-search')).toHaveCount(1)
  await field.press('Escape')
  await activate.click()
  await expect(activate).toHaveCount(0)
  await d.restart()
  const page = d.page
  await d.open('arc://settings/search')
  const suggest = page.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await suggest.isChecked())) await suggest.click()
  const profile = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle('https', () => Response.json(['tour', ['provider suggestion']]))
  }, profile.id)
  const suggestions = (query: string) =>
    page.evaluate(
      ({ profileId, engine, query }) => window.arc.request('suggestion', { profileId, engine, query }),
      { profileId: profile.id, engine: profile.engine, query },
    )
  expect(await suggestions('tour')).toEqual([])
  for (const local of [
    '例え。テスト',
    'टेस्ट.भारत',
    'a@example.com',
    'pin to holidays',
    'https://garden.example/',
    'arc-file://local',
    '~/Documents',
    'file:///tmp/plan',
  ])
    expect(await suggestions(local)).toEqual([])
  expect(await suggestions('tour of rome')).toEqual(['provider suggestion'])
  await page.keyboard.press(mod + '+t')
  const bar = page.locator('.command input')
  const rows = page.locator('.command .result')
  await bar.pressSequentially('tour')
  await expect(rows.first()).toHaveClass(/selected/)
  await expect(rows.first().locator('strong')).toHaveText('Garden tours')
  await expect(rows.nth(1).locator('.result-search')).toHaveCount(1)
  await expect(page.locator('.site-hint')).toHaveCount(0)
  await d.snap(info.outputPath('site-fixed.png'))
  await bar.press('Tab')
  await expect(page.locator('.command .scope')).toHaveCount(0)
  await expect(rows.nth(1)).toHaveClass(/selected/)
  await bar.fill('tour of rome')
  await expect(page.locator('.result.selected .result-search')).toHaveCount(1)
  await expect(rows.filter({ hasText: 'Garden tours' })).toHaveCount(0)
  await bar.fill('TOUR')
  await bar.press('Enter')
  await d.ready('Italian Gardens')
  expect(await d.guest('location.href')).toBe(destination)
  expect((await d.snapshot()).profiles[0].defaultSearchId).toBeUndefined()
})

test('custom search defaults survive relaunch in both settings windows and stop built-in suggestions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open('arc://settings/search')
  const suggest = d.page
    .locator('.web-settings')
    .getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await suggest.isChecked())) await suggest.click()
  const { web, button } = await create(d)
  await searchAction(button, 'Make default')
  await expect(web.getByText('Garden tours (Default)')).toBeVisible()
  const profile = (await d.snapshot()).profiles[0]
  const id = profile.searches.find((s) => s.keyword === 'tour')!.id
  expect(profile.defaultSearchId).toBe(id)
  await web.getByRole('button', { name: 'Edit Garden tours (tour)' }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel(/URL with/).fill('https://different.example/?q=%s')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form.getByRole('alert')).toContainText('Choose another default')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await d.open('arc://settings/search')
  await expect(suggest).toBeDisabled()
  await expect(suggest).not.toBeChecked()
  await expect(
    d.page.locator('.web-settings').getByText(new URL(d.url).origin, { exact: true }),
  ).toBeVisible()
  await d.snap(info.outputPath('custom-search.png'))
  await d.restart()
  expect((await d.snapshot()).profiles[0].defaultSearchId).toBe(id)
  const p = d.page
  const opened = d.app.waitForEvent('window')
  await p.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }))
  const settings = await opened
  const choice = settings.getByLabel('Search engine', { exact: true })
  await expect(choice).toHaveValue('site:' + id)
  const native = settings.getByRole('switch', { name: 'Include search engine suggestions' })
  await expect(native).toBeDisabled()
  await choice.selectOption('DuckDuckGo')
  await expect(native).toBeChecked()
  await choice.selectOption('site:' + id)
  await expect(native).toBeDisabled()
  await settings.close()
  await d.waitForWindowFocus(p)
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const calls: string[] = []
    Object.assign(ses, { customSuggestions: calls })
    ses.protocol.handle('https', (req) => {
      calls.push(req.url)
      return Response.json(['query', ['external result']])
    })
  }, profile.id)
  const requests = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'customSuggestions') as string[],
      profile.id,
    )
  expect(
    await p.evaluate(
      ({ profileId }) =>
        window.arc.request('suggestion', { profileId, query: 'garden souvenirs', engine: 'DuckDuckGo' }),
      { profileId: profile.id },
    ),
  ).toEqual([])
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('rome in autumn')
  await expect(p.locator('.result.selected')).toHaveAccessibleDescription('Search Garden tours')
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.search')).toBe('?q=rome%20in%20autumn')
  expect((await requests()).filter((url) => /google|duckduckgo|bing/.test(url))).toEqual([])
})

test('inactive shortcuts disappear from the Command Bar until activated and may be deleted', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { web, button } = await create(d)
  await searchAction(button, 'Deactivate')
  await expect(web.getByRole('heading', { name: 'Inactive shortcuts' })).toBeVisible()
  const activate = web.getByRole('button', { name: 'Activate Garden tours (tour)' })
  await activate.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('inactive-search.png'))
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('tour')
  await expect(p.locator('.site-hint')).toHaveCount(0)
  await field.press('Escape')
  await activate.click()
  await expect(activate).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  await field.fill('tour')
  await expect(p.locator('.site-hint')).toContainText('Garden tours')
  await field.press('Escape')
  await searchAction(button, 'Delete')
  await web.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(button).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].searches.some((s) => s.keyword === 'tour')).toBe(false)
})

test('Instant Links respects a custom provider without requesting fallback results from another engine', async ({
  desktop: d,
}) => {
  await d.skip()
  await optInMax(d, 'Instant Links')
  const { button } = await create(d)
  await searchAction(button, 'Make default')
  const data = await d.snapshot()
  const profileId = data.profiles[0].id
  const spaceId = data.spaces[0].id
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const calls: string[] = []
    Object.assign(ses, { instantRequests: calls })
    ses.protocol.handle('https', (req) => {
      calls.push(req.url)
      return new Response('No results')
    })
  }, profileId)
  const results = await d.page.evaluate(
    ({ profileId, spaceId }) =>
      window.arc.request('instantLinks', {
        ticket: crypto.randomUUID(),
        spaceId,
        profileId,
        query: 'gardens in Rome',
      }),
    { profileId, spaceId },
  )
  expect(results?.links.length).toBeGreaterThan(0)
  expect(results!.links.every((link) => link.url.startsWith(d.url + '?q='))).toBeTruthy()
  expect(
    await d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'instantRequests') as string[],
      profileId,
    ),
  ).toEqual([])
})

test('a custom Site Search gets its pill and selected row color from a cached icon in the same Profile', async ({
  desktop: d,
}) => {
  await d.skip()
  await create(d)
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  await p.evaluate(
    async ({ profileId, url }) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 32
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#803b6e'
      ctx.fillRect(4, 4, 24, 24)
      await window.arc.request('visit', {
        profileId,
        count: true,
        page: { url: new URL('/guide', url).href, title: 'Maps', favicon: canvas.toDataURL() },
      })
    },
    { profileId, url: d.url },
  )
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('tour')
  await field.press('Tab')
  await expect(p.locator('.scope')).toHaveCSS('background-color', 'rgb(128, 59, 110)')
  await field.fill('rome')
  await expect(p.locator('.command .result.selected')).toHaveCSS('background-color', 'rgb(128, 59, 110)')
  await p.evaluate(
    ({ profileId, url }) =>
      window.arc.request('forget', { profileId, url: new URL('/guide', url).href }),
    { profileId, url: d.url },
  )
  await expect(p.locator('.scope')).not.toHaveCSS('background-color', 'rgb(128, 59, 110)')
  await field.fill('')
  await field.press('Backspace')
  await field.fill('youtube')
  await field.press('Tab')
  await expect(p.locator('.scope')).toHaveCSS('background-color', 'rgb(255, 0, 0)')
})

test('a custom Site Search repeats the selected past query on Return and preserves the literal choice on ArrowDown', async ({
  desktop: d,
}) => {
  await d.skip()
  await create(d)
  const p = d.page
  const open = async () => {
    await p.keyboard.press(mod + '+t')
    const field = p.locator('.command input')
    await field.fill('tour')
    await field.press('Tab')
    await expect(p.locator('.command .scope')).toHaveText('Garden tours')
    return field
  }
  let field = await open()
  await field.fill('olive trees')
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  const profile = (await d.snapshot()).profiles[0]
  const site = profile.searches.find((s) => s.keyword === 'tour')!
  const terms = () =>
    p.evaluate((site) => window.arc.request('siteSearchHistory', site), {
      profileId: profile.id,
      id: site.id,
      template: site.template,
    })
  await expect.poll(terms).toMatchObject([{ term: 'olive trees', count: 1 }])
  field = await open()
  await field.press('o')
  await expect(field).toHaveValue('olive trees')
  await field.press('Enter')
  await expect.poll(terms).toMatchObject([{ term: 'olive trees', count: 2 }])
  field = await open()
  await field.press('o')
  await expect(field).toHaveValue('olive trees')
  await field.press('ArrowDown')
  await expect(field).toHaveValue('o')
  await field.press('Enter')
  await expect.poll(terms).toMatchObject([
    { term: 'o', count: 1 },
    { term: 'olive trees', count: 2 },
  ])
})

test('changing a Site Search in another window keeps its draft private and available to copy', async ({
  desktop: d,
}) => {
  await d.skip()
  const { web, button } = await create(d)
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'browser', command: 'newTab' }))
  const other = await opened
  const field = other.locator('.command input')
  await field.fill('tour')
  await field.press('Tab')
  await expect(other.locator('.command .scope')).toHaveText('Garden tours')
  await field.fill('private draft')
  await expect(other.locator('.result.selected')).toContainText('private draft')
  await d.page.bringToFront()
  await expect(field).toHaveValue('private draft')
  await searchAction(button, 'Deactivate')
  await expect(web.getByRole('button', { name: 'Activate Garden tours (tour)' })).toBeVisible()
  await other.bringToFront()
  const notice = other.locator('.command [role="status"]')
  await expect(notice).toContainText('Site Search changed')
  await expect(other.locator('.command .result')).toHaveCount(0)
  for (const key of ['Enter', 'Shift+Enter', mod + '+Enter']) {
    await field.press(key)
    await expect(field).toHaveValue('private draft')
    await expect(notice).toBeVisible()
  }
  await field.press(mod + '+a')
  await field.press(mod + '+c')
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('private draft')
  // Reactivating the same provider is safe. Editing its template keeps
  // its id, but must never direct the previous query to a different URL.
  await d.page.bringToFront()
  await web.getByRole('button', { name: 'Activate Garden tours (tour)' }).click()
  await expect(other.locator('.result.selected')).toContainText('private draft')
  await web.getByRole('button', { name: 'Edit Garden tours (tour)' }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel(/URL with/).fill(d.url + 'new-route?q=%s')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(notice).toBeVisible()
  await other.bringToFront()
  await field.press('Enter')
  await expect(field).toHaveValue('private draft')
  await field.press('Escape')
  await expect(other.locator('.command .scope')).toHaveCount(0)
  await expect(field).toHaveValue('')
  await field.press(mod + '+z')
  await expect(field).toHaveValue('')
})

test('editing a configured search URL keeps its full address in the history list after Backspace', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await create(d)
  const url = d.url + '?q=test'
  await d.open(url)
  await d.ready('A postcard from Rome')
  await d.guestKey('L', [primary])
  const field = p.locator('.command input')
  await expect(field).toHaveValue(url)
  await field.press('ArrowRight')
  await field.press('Backspace')
  await expect(field).toHaveValue(url.slice(0, -1))
  const row = p.getByRole('option').filter({ hasText: 'A postcard from Rome' })
  await expect(row).toContainText('?q=test')
  await expect(row.locator('.history-clock')).toBeVisible()
  await expect(field).toHaveValue(url.slice(0, -1))
  await row.click()
  await expect(field).toHaveCount(0)
  await expect.poll(() => d.guest('location.href')).toBe(url)
})

test('the Command Bar offers and forgets earlier searches against the active default engine offline', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { web, button } = await create(d)
  await searchAction(button, 'Make default')
  await expect(web.getByText('Garden tours (Default)')).toBeVisible()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = d.url + '?q='
  await d.page.evaluate(
    async ({ profileId, base }) => {
      for (const [suffix, transition] of [
        ['lavender%20and%20thyme', 'generated'],
        ['lavender+and+thyme', 'generated'],
        ['lavender%20fields', 'generated'],
        ['lavender+walk', 'link'],
        ['lavender+hill&private=true', 'generated'],
      ] as const) {
        await window.arc.request('visit', {
          profileId,
          page: { title: 'A postcard from Rome', url: base + suffix },
          count: true,
          transition,
        })
      }
    },
    { profileId, base },
  )
  await d.restart()
  const p = d.page
  const history = () =>
    p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'lavender' }), profileId)
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  const recent = rows.filter({ hasText: 'lavender and thyme' })
  await p.keyboard.press(mod + '+t')
  await expect(recent).toHaveCount(0)
  await field.fill('lavender a')
  await expect(recent).toHaveCount(1)
  await expect(recent.locator('.history-clock')).toBeVisible()
  await expect(recent.locator('.result-detail')).toHaveCount(0)
  await expect(recent).toHaveAccessibleDescription('Search Garden tours')
  await expect(rows.first().locator('strong')).toHaveText('lavender a')
  await expect(field).toHaveValue('lavender a')
  await expect(field).toBeFocused()
  await field.fill('lavender')
  await expect(recent).toHaveCount(1)
  await expect(rows.filter({ hasText: 'lavender walk' })).toHaveCount(0)
  await expect(rows.filter({ hasText: 'lavender hill' })).toHaveCount(0)
  await expect(rows.filter({ hasText: 'lavender+and+thyme' })).toHaveCount(0)
  await d.snap(info.outputPath('search-recalled.png'))
  await recent.hover()
  await recent.getByRole('button', { name: 'Delete Suggestion' }).click()
  await expect(recent).toHaveCount(0)
  await expect(field).toBeFocused()
  await expect
    .poll(async () => (await history()).map((h) => h.url))
    .not.toContain(base + 'lavender+and+thyme')
  await expect
    .poll(async () => (await history()).map((h) => h.url))
    .not.toContain(base + 'lavender%20and%20thyme')
  expect((await history()).map((h) => h.url)).toEqual(
    expect.arrayContaining([base + 'lavender+walk', base + 'lavender+hill&private=true']),
  )
  await field.fill('lavender f')
  await rows.filter({ hasText: 'lavender fields' }).click()
  await d.ready('A postcard from Rome')
  await expect.poll(() => d.guest('location.href')).toBe(base + 'lavender%20fields')
  await d.restart()
  await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').fill('lavender')
  await expect(d.page.locator('.result').filter({ hasText: 'lavender and thyme' })).toHaveCount(0)
})

test('a submitted search comes back with a clock and the shortcut removes only that local search', async ({
  desktop: d,
}) => {
  await d.skip()
  const { web, button } = await create(d)
  await searchAction(button, 'Make default')
  await expect(web.getByText('Garden tours (Default)')).toBeVisible()
  const p = d.page
  const field = p.locator('.command input')
  const phrase = 'mahonia garden tours'
  const url = d.url + '?q=mahonia%20garden%20tours'
  const row = p.locator('.result').filter({ hasText: phrase })
  const profileId = (await d.snapshot()).profiles[0].id
  const history = () =>
    p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'mahonia' }), profileId)
  await p.keyboard.press(mod + '+t')
  await field.fill(phrase)
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  await expect.poll(() => d.guest('location.href')).toBe(url)
  await expect.poll(async () => (await history()).map((item) => item.url)).toEqual([url])
  await d.guestKey('W', [primary])
  await expect(web.getByText('Garden tours (Default)')).toBeVisible()
  await p.keyboard.press(mod + '+t')
  await field.fill('mahonia gar')
  await expect(row.locator('.history-clock')).toBeVisible()
  await field.press('ArrowDown')
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await field.press(mod + '+Alt+Backspace')
  await expect(row).toHaveCount(0)
  await expect(field).toHaveValue('mahonia gar')
  await expect.poll(history).toEqual([])
})

test('opt-in suggestions wait for text input to commit even when the displayed candidate stays the same', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/search')
  const toggle = p.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await toggle.isChecked())) await toggle.click()
  const { id } = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const requests: string[] = []
    Reflect.set(ses, 'providerQueries', requests)
    ses.protocol.handle('https', (req) => {
      const url = new URL(req.url)
      if (url.hostname !== 'suggestqueries.google.com') return new Response('')
      const value = url.searchParams.get('q') ?? ''
      requests.push(value)
      return Response.json([value, [value + ' guide']])
    })
  }, id)
  const requests = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'providerQueries') as string[],
      id,
    )
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await expect(field).toBeFocused()
  const cdp = await p.context().newCDPSession(p)
  try {
    for (const text of ['とうきょう', '東京']) {
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
      await expect(field).toHaveValue(text)
      await expect(p.locator('.result.selected')).toHaveText(text)
      await p.locator('.result.selected').click()
      await expect(field).toBeFocused()
      // Let the suggestion debounce expire before the next candidate.
      await p.waitForTimeout(300)
    }
    expect(await requests()).toEqual([])
    await cdp.send('Input.insertText', { text: '東京' })
    await expect.poll(requests).toEqual(['東京'])
    const guide = p.locator('.result').filter({ hasText: '東京 guide' })
    await expect(guide).toHaveCount(1)
    await cdp.send('Input.imeSetComposition', { text: 'と', selectionStart: 1, selectionEnd: 1 })
    await expect(field).toHaveValue('東京と')
    await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await expect(field).toHaveValue('東京')
    await expect(guide).toHaveCount(1)
    await p.waitForTimeout(300)
    expect(await requests()).toEqual(['東京'])
  } finally {
    await cdp.detach()
  }
})

test('opt-in suggestions keep query text distinct from an explicit web destination', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/search')
  const toggle = p.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await toggle.isChecked())) await toggle.click()
  const { id, engine } = (await d.snapshot()).profiles[0]
  expect(engine).toBe('Google')
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const requests: string[] = []
    Reflect.set(ses, 'testProviderVisits', requests)
    ses.protocol.handle('https', (req) => {
      const url = new URL(req.url)
      if (url.hostname === 'suggestqueries.google.com') {
        const q = url.searchParams.get('q')
        return Response.json([
          q,
          ['lilac.example.com', 'https://plants.example.com/guide', 'arc://settings', 'lilac guide'],
          ['', 'Flower guide', '', ''],
          [],
          { 'google:suggesttype': ['QUERY', 'NAVIGATION', 'NAVIGATION', 'QUERY'] },
        ])
      }
      requests.push(req.url)
      return new Response('<title>Local test destination</title>', {
        headers: { 'content-type': 'text/html' },
      })
    })
  }, id)
  const visits = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'testProviderVisits') as string[],
      id,
    )
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  await p.keyboard.press(mod + '+t')
  await field.fill('lilac')
  const target = rows.filter({ hasText: 'plants.example.com/guide' })
  await expect(target).toHaveCount(1)
  await expect(target.locator('.result-address')).toHaveCount(1)
  await expect(target).toContainText('Flower guide')
  await expect(target).toContainText('Go to URL')
  await expect(rows.filter({ hasText: 'arc://settings' })).toHaveCount(0)
  await expect(rows.first().locator('strong')).toHaveText('lilac')
  expect(await visits()).toEqual([])
  await d.snap(info.outputPath('navigation-result.png'))
  await rows.filter({ hasText: 'lilac.example.com' }).click()
  await d.ready('Local test destination')
  await expect
    .poll(() => d.guest('location.href'))
    .toBe('https://www.google.com/search?q=lilac.example.com')
  await d.guestKey('T', [primary])
  await field.fill('lilac')
  await target.click()
  await d.ready('Local test destination')
  await expect.poll(() => d.guest('location.href')).toBe('https://plants.example.com/guide')
  expect(await visits()).not.toContain('https://lilac.example.com/')
})

test('another letter keeps matching text suggestions in place until the engine replies', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/search')
  const toggle = p.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await toggle.isChecked())) await toggle.click()
  const { id } = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const calls: string[] = []
    Reflect.set(ses, 'testProviderCalls', calls)
    ses.protocol.handle('https', async (req) => {
      const q = new URL(req.url).searchParams.get('q') ?? ''
      calls.push(q)
      if (q === 'orchid') {
        await new Promise<void>((resolve) => Reflect.set(ses, 'testProviderReady', resolve))
        return Response.json([q, ['orchid leaves', 'orchid seeds']])
      }
      return Response.json([
        q,
        ['orchid seeds', 'orchard map', 'orchid pots', 'orchid.example.com'],
        [],
        [],
        { 'google:suggesttype': ['QUERY', 'QUERY', 'QUERY', 'NAVIGATION'] },
      ])
    })
  }, id)
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  const seeds = rows.filter({ hasText: 'orchid seeds' })
  const pots = rows.filter({ hasText: 'orchid pots' })
  await p.keyboard.press(mod + '+t')
  await field.fill('orch')
  await expect(seeds).toHaveCount(1)
  await expect(pots).toHaveCount(1)
  await expect(rows.filter({ hasText: 'orchid.example.com' })).toHaveCount(1)
  await field.fill('orchid')
  await expect
    .poll(() =>
      d.app.evaluate(
        ({ session }, id) =>
          !!Reflect.get(session.fromPartition('persist:arc-' + id), 'testProviderReady'),
        id,
      ),
    )
    .toBe(true)
  expect(await seeds.count()).toBe(1)
  expect(await pots.count()).toBe(1)
  expect(await rows.filter({ hasText: 'orchard map' }).count()).toBe(0)
  expect(await rows.filter({ hasText: 'orchid.example.com' }).count()).toBe(0)
  await field.press('ArrowDown')
  await expect(seeds).toHaveAttribute('aria-selected', 'true')
  await d.app.evaluate(
    ({ session }, id) => Reflect.get(session.fromPartition('persist:arc-' + id), 'testProviderReady')(),
    id,
  )
  await expect(rows.filter({ hasText: 'orchid leaves' })).toHaveCount(1)
  await expect(pots).toHaveCount(0)
  await expect(seeds).toHaveAttribute('aria-selected', 'true')
  await expect(field).toHaveValue('orchid seeds')
  await field.fill('orchid@host')
  await expect(seeds).toHaveCount(0)
  expect(
    await d.app.evaluate(
      ({ session }, id) => Reflect.get(session.fromPartition('persist:arc-' + id), 'testProviderCalls'),
      id,
    ),
  ).toEqual(['orch', 'orchid'])
})

test('Site Search selects just the remaining characters when the saved and typed accents use different encodings', async ({
  desktop: d,
}) => {
  await d.skip()
  await create(d)
  const p = d.page
  const field = p.locator('.command input')
  const open = async () => {
    await p.keyboard.press(mod + '+t')
    await field.fill('tour')
    await field.press('Tab')
    await expect(p.locator('.command .scope')).toHaveText('Garden tours')
  }
  const saved = 'cafe\u0301 garden'
  const prefix = 'Café'
  await open()
  await field.fill(saved)
  await field.press('Enter')
  await d.ready('A postcard from Rome')
  const profile = (await d.snapshot()).profiles[0]
  const { id, template } = profile.searches.find((s) => s.keyword === 'tour')!
  const terms = () =>
    p.evaluate((key) => window.arc.request('siteSearchHistory', key), {
      profileId: profile.id,
      id,
      template,
    })
  await expect.poll(terms).toMatchObject([{ term: saved, count: 1 }])
  await open()
  await p.keyboard.insertText(prefix)
  await expect(field).toHaveValue(prefix + ' garden')
  await expect
    .poll(() =>
      field.evaluate((el: HTMLInputElement) => [
        el.selectionStart,
        el.value.slice(el.selectionStart!, el.selectionEnd!),
      ]),
    )
    .toEqual([prefix.length, ' garden'])
  await field.press('Backspace')
  await expect(field).toHaveValue(prefix)
  await field.press('ArrowDown')
  await expect(field).toHaveValue(saved)
  await field.press('ArrowUp')
  await expect(field).toHaveValue(prefix)
  await field.press('Enter')
  await expect.poll(terms).toMatchObject([
    { term: prefix, count: 1 },
    { term: saved, count: 1 },
  ])
})

test('both Site Search editors keep the full shortcut and query slot for long provider URLs', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await web.getByRole('button', { name: 'Add', exact: true }).click()
  const form = web.locator('.ws-editor')
  const title = 'Publications of the National Tropical Plant Research Institute'
  const keyword = 'research-library-long-collection-shortcut'
  const template = d.url + '?collection=' + 'a'.repeat(2200) + '&q=%s'
  const address = form.getByLabel(/URL with/)
  await form.getByLabel('Name', { exact: true }).fill(title)
  await form.getByLabel('Shortcut', { exact: true }).fill(keyword)
  await address.fill(template)
  await form.getByRole('button', { name: 'Add' }).click()
  const saved = () => d.snapshot().then((data) => data.profiles[0].searches.at(-1))
  await expect.poll(async () => (await saved())?.template.endsWith('&q=%s')).toBe(true)
  await expect.poll(saved).toMatchObject({ name: title, keyword, template })

  const opening = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await opening
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: 'Search Settings…' }).click()
  await settings.getByRole('button', { name: 'Edit ' + title }).click()
  const url = settings.getByRole('textbox', { name: /URL with/ })
  await url.fill(template + '&next=1')
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await saved())?.template.endsWith('&q=%s&next=1')).toBe(true)
  await settings.getByRole('button', { name: 'Edit ' + title }).click()
  await url.fill(d.url + '?collection=' + 'b'.repeat(4096) + '&q=%s')
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(settings.getByRole('alert')).toContainText('4096')
  await expect(url).toHaveValue(/&q=%s$/)
  expect((await saved())?.template).toBe(template + '&next=1')
})

test('a stale Site Search draft stays available to copy across a rename, deletion, or simultaneous settings edit', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const { web } = await create(d)
  const edit = web.getByRole('button', { name: 'Edit Garden tours (tour)' })
  await edit.click()
  const form = web.locator('.ws-editor')
  const name = form.getByLabel('Name', { exact: true })
  await name.fill('Weekend plans')
  const opening = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await opening
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: 'Search Settings…' }).click()
  await settings.getByRole('button', { name: 'Edit Garden tours' }).click()
  const next = d.url + 'new-route?q=%s'
  const otherURL = settings.getByRole('textbox', { name: /URL with/ })
  await otherURL.fill(next)
  const save = settings.getByRole('button', { name: 'Save', exact: true })
  await save.click()
  const shortcut = async () =>
    (await d.snapshot()).profiles[0].searches.find((s) => s.keyword === 'tour')
  await expect.poll(shortcut).toMatchObject({ template: next })
  await d.page.bringToFront()
  await expect(form.getByRole('alert')).toContainText('changed')
  await expect(name).toHaveValue('Weekend plans')
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
  await name.press('Enter')
  expect(await shortcut()).toMatchObject({ template: next, name: 'Garden tours' })
  await form.getByRole('button', { name: 'Cancel' }).click()
  await edit.click()
  await expect(form.getByLabel(/URL with/)).toHaveValue(next)
  await settings.bringToFront()
  await settings.getByRole('button', { name: 'Edit Garden tours' }).click()
  await otherURL.fill(d.url + 'second?q=%s')
  await d.page.bringToFront()
  await name.fill('Gallery')
  await form.getByRole('button', { name: 'Save' }).click()
  await settings.bringToFront()
  await expect(settings.getByRole('alert')).toContainText('changed')
  await settings.screenshot({ path: info.outputPath('changed-site-draft.png'), animations: 'disabled' })
  await expect(settings.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(otherURL).toHaveValue(d.url + 'second?q=%s')
  await expect(save).toBeDisabled()
  await settings.getByRole('button', { name: 'Cancel' }).click()
  await d.page.bringToFront()
  await web.getByRole('button', { name: 'Edit Gallery (tour)' }).click()
  await name.fill('Keep this draft')
  await settings.bringToFront()
  await settings.getByRole('button', { name: 'Remove Gallery' }).click()
  await d.page.bringToFront()
  await expect(form.getByRole('alert')).toContainText('removed')
  await d.page.screenshot({ path: info.outputPath('removed-site-draft.png'), animations: 'disabled' })
  await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await expect(name).toHaveValue('Keep this draft')
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
  await name.press('Enter')
  expect(await shortcut()).toBeUndefined()
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(form).toHaveCount(0)
})

async function deviceFixture(d: Desktop) {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/search')
  const toggle = p.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await toggle.isChecked())) await toggle.click()
  const { id } = (await d.snapshot()).profiles[0]
  await p.evaluate(async (profileId) => {
    for (const url of ['http://demohost/', 'https://securebox/', 'http://printer.local:8123/setup']) {
      await window.arc.request('visit', {
        profileId,
        page: { url, title: 'Local equipment' },
        count: true,
      })
    }
  }, id)
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const calls: { queries: string[]; pages: string[] } = { queries: [], pages: [] }
    Reflect.set(ses, 'localSuggestions', calls)
    for (const protocol of ['http', 'https']) {
      ses.protocol.handle(protocol, (req) => {
        const url = new URL(req.url)
        if (url.hostname === 'suggestqueries.google.com') {
          const q = url.searchParams.get('q') ?? ''
          calls.queries.push(q)
          return Response.json([q, [q + ' suggestions']])
        }
        if (!req.url.endsWith('/favicon.ico')) calls.pages.push(req.url)
        return new Response('<title>Device ' + url.hostname + '</title>', {
          headers: { 'content-type': 'text/html' },
        })
      })
    }
  }, id)
  const calls = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'localSuggestions') as {
          queries: string[]
          pages: string[]
        },
      id,
    )
  return { p, calls, field: p.locator('.command input') }
}

test('a saved intranet completion keeps its scheme and never sends its prefix for web suggestions', async ({
  desktop: d,
}) => {
  const { p, calls, field } = await deviceFixture(d)
  await p.keyboard.press(mod + '+t')
  for (const [word, suffix] of [
    ['demoh', 'demohost'],
    ['secureb', 'securebox'],
    ['printe', 'printer.local:8123/setup'],
  ]) {
    await field.fill('')
    await field.pressSequentially(word)
    await expect(field).toHaveValue(suffix)
    // Let the online provider's debounce elapse while the local match is selected.
    await p.waitForTimeout(300)
  }
  expect(await calls()).toEqual({ queries: [], pages: [] })
  await field.fill('')
  await field.pressSequentially('demoh')
  await expect(field).toHaveValue('demohost')
  await field.press('Enter')
  await d.ready('Device demohost')
  await d.guestKey('T', [primary])
  await field.fill('securebox')
  await expect(p.locator('.result.selected')).toContainText('Local equipment')
  await field.press('Enter')
  await d.ready('Device securebox')
  expect(await calls()).toEqual({ queries: [], pages: ['http://demohost/', 'https://securebox/'] })
  await d.guestKey('T', [primary])
  await field.fill('demonstration')
  await expect.poll(async () => (await calls()).queries).toEqual(['demonstration'])
  await expect(p.locator('.result.selected')).toHaveText('demonstration')
})

test('the Command Bar opens local devices on their port and preserves explicit HTTPS', async ({
  desktop: d,
}) => {
  await d.skip()
  const { id } = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const pages: string[] = []
    Reflect.set(ses, 'localPortVisits', pages)
    for (const protocol of ['http', 'https']) {
      ses.protocol.handle(protocol, (req) => {
        if (!req.url.endsWith('/favicon.ico')) pages.push(req.url)
        return new Response('<title>Device ' + new URL(req.url).hostname + '</title>', {
          headers: { 'content-type': 'text/html' },
        })
      })
    }
  }, id)
  const pages = () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition('persist:arc-' + id), 'localPortVisits') as string[],
      id,
    )
  const field = d.page.locator('.command input')
  const expected: string[] = []
  for (const [text, url] of [
    ['studio.local:8020/Status?unread=1', 'http://studio.local:8020/Status?unread=1'],
    ['coffee.LAN:4500/admin', 'http://coffee.lan:4500/admin'],
    ['https://records.local:8443/', 'https://records.local:8443/'],
    ['devices.local.example:8090', 'https://devices.local.example:8090/'],
  ]) {
    if (expected.length) await d.guestKey('T', [primary])
    else await d.page.keyboard.press(mod + '+t')
    await field.fill(text)
    await field.press('Enter')
    await d.ready('Device ' + new URL(url).hostname)
    expected.push(url)
    expect(await pages()).toEqual(expected)
  }
})

test('Return opens new intranet paths in the current Profile even before history can reply', async ({
  desktop: d,
}) => {
  const { p, calls, field } = await deviceFixture(d)
  const { id } = (await d.snapshot()).profiles[0]
  await p.evaluate(async (profileId) => {
    for (const url of [
      'https://desk/previous?code=private#hidden',
      'https://studio.local:8443/',
      'http://forum/old',
    ]) {
      await window.arc.request('visit', {
        profileId,
        page: { url, title: 'Local equipment' },
        count: true,
      })
    }
  }, id)
  const paths: string[] = []
  await p.keyboard.press(mod + '+t')
  for (const [text, url, immediate] of [
    ['forum/topic', 'http://forum/topic', false],
    ['desk', 'https://desk/', true],
    ['studio.local:8443', 'https://studio.local:8443/', false],
    ['DESK/News?unread=1', 'https://desk/News?unread=1', true],
    ['http://studio.local:8443', 'http://studio.local:8443/', true],
  ] as const) {
    if (paths.length) await d.guestKey('T', [primary])
    await expect(field).toBeFocused()
    if (immediate) {
      // Dispatch Return in the same event-loop turn as the paste. A real
      // main-process response cannot have reached the renderer yet.
      await field.evaluate(async (el, word) => {
        const input = el as HTMLInputElement
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, word)
        input.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: word }),
        )
        await Promise.resolve()
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }),
        )
      }, text)
    } else {
      await field.fill(text)
      await p.waitForTimeout(320)
      expect(await calls()).toEqual({ queries: [], pages: paths })
      await field.press('Enter')
    }
    paths.push(url)
    await expect.poll(async () => (await calls()).pages.slice()).toEqual(paths)
    await d.ready('Device ' + new URL(url).hostname)
  }
  expect(await calls()).toEqual({ queries: [], pages: paths })
})

test('Little Arc uses only its current Profile to open a known local address', async ({
  desktop: d,
}) => {
  const { p, calls } = await deviceFixture(d)
  const next = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Alt+n')
  d.page = await next
  const little = d.page
  try {
    const field = little.getByRole('combobox', { name: /Search or Enter URL/ })
    await expect(field).toBeFocused()
    await field.fill('securebox/new')
    await little.waitForTimeout(320)
    expect(await calls()).toEqual({ queries: [], pages: [] })
    await field.press('Enter')
    await expect.poll(async () => (await calls()).pages.slice()).toEqual(['https://securebox/new'])
    await d.ready('Device securebox')
  } finally {
    await little.close()
    d.page = p
  }
})

test('large runs of failed intranet visits resolve off-thread and react to clearing the working URL', async ({
  desktop: d,
}) => {
  const { p, calls, field } = await deviceFixture(d)
  const { id } = (await d.snapshot()).profiles[0]
  const read = () =>
    p.evaluate(
      async (profileId) =>
        (await window.arc.request('commandMemory', { profileId, query: 'server/topic' })).device,
      id,
    )
  await p.evaluate(async (profileId) => {
    for (let i = 0; i < 140; i++) {
      await window.arc.request('visit', {
        profileId,
        page: { url: 'https://server/failed-' + i, title: 'Failed' },
        count: true,
        failed: true,
      })
    }
  }, id)
  expect(await read()).toBeUndefined()
  await p.evaluate(async (profileId) => {
    await window.arc.request('visit', {
      profileId,
      page: { url: 'https://server/working', title: 'Success' },
      count: true,
    })
  }, id)
  expect(await read()).toBe('https://server/topic')
  await p.keyboard.press(mod + '+t')
  await field.fill('server/topic')
  const selected = p.locator('.result.selected')
  await expect(selected).toContainText('Go to URL')
  expect(await calls()).toEqual({ queries: [], pages: [] })
  await p.evaluate(async (profileId) => {
    await window.arc.request('forget', { profileId, url: 'https://server/working' })
  }, id)
  expect(await read()).toBeUndefined()
  await expect(selected).not.toContainText('Go to URL')
  await expect.poll(async () => (await calls()).queries).toEqual(['server/topic'])
  expect((await calls()).pages).toEqual([])
})

test('closing the Command Bar cancels a pending local address and an explicit search remains a search', async ({
  desktop: d,
}) => {
  const { p, calls, field } = await deviceFixture(d)
  await p.keyboard.press(mod + '+t')
  await expect(field).toBeFocused()
  await field.evaluate(async (el) => {
    const input = el as HTMLInputElement
    const word = 'demohost/cancelled'
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, word)
    input.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: word }),
    )
    for (const key of ['Enter', 'Escape']) {
      await Promise.resolve()
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
      )
    }
  })
  await expect(field).toHaveCount(0)
  await p.waitForTimeout(300)
  expect(await calls()).toEqual({ queries: [], pages: [] })
  await p.keyboard.press(mod + '+t')
  await field.fill('demohost/look')
  await expect(p.locator('.result.selected')).toContainText('Go to URL')
  await field.press('ArrowDown')
  await field.press('Enter')
  await expect.poll(async () => (await calls()).pages.length).toBe(1)
  const search = new URL((await calls()).pages[0])
  expect(search.hostname).toContain('google.com')
  expect(search.searchParams.get('q')).toBe('demohost/look')
  expect((await calls()).queries).toEqual([])
})

test('an optional calculator answer copies only on selection and disappears on the next edit', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/search')
  const toggle = p.getByRole('switch', { name: 'Include search engine suggestions' })
  if (!(await toggle.isChecked())) await toggle.click()
  const { id } = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    ses.protocol.handle('https', (req) => {
      const url = new URL(req.url)
      if (url.hostname !== 'suggestqueries.google.com') return new Response('Unexpected request')
      const q = url.searchParams.get('q')
      const text = q === '5 miles to km' ? '= 8.04672 kilometers' : '= 32'
      return Response.json([
        q,
        [text, q + ' calculator'],
        ['Calculator', ''],
        [],
        { 'google:suggesttype': ['CALCULATOR', 'QUERY'] },
      ])
    })
  }, id)
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  const answer = rows.filter({ hasText: 'Google Calculator' })
  await p.keyboard.press(mod + '+t')
  await field.fill('5 miles to km')
  await expect(answer).toContainText('8.04672 kilometers')
  await expect(rows.first()).toHaveClass(/selected/)
  await expect(rows.first().locator('strong')).toHaveText('5 miles to km')
  await field.press('End')
  await field.press('h')
  await expect(answer.filter({ hasText: '8.04672' })).toHaveCount(0)
  await field.fill('7 * 12')
  await expect(rows.filter({ hasText: '7 * 12 calculator' })).toHaveCount(1)
  await expect(answer).toHaveCount(0)
  await expect(rows.first().locator('strong')).toHaveText('84')
  await field.fill('5 miles to km')
  await expect(answer).toContainText('8.04672 kilometers')
  await d.snap(info.outputPath('calculator-suggestion.png'))
  await field.press('ArrowDown')
  await expect(answer).toHaveClass(/selected/)
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect
    .poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe('8.04672 kilometers')
  await expect(toggle).toBeVisible()
})
