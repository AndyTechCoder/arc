import { test, expect, type Desktop, mod, primary } from './browser'
import { optInMax } from './max'

async function fixture(d: Desktop) {
  await d.skip()
  await optInMax(d, 'Instant Links')
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const searches: string[] = []
    Object.assign(globalThis, { searches })
    ses.protocol.handle('https', async (req) => {
      const url = new URL(req.url)
      const query = url.searchParams.get('q') ?? ''
      const html = (text: string) => new Response(text, { headers: { 'content-type': 'text/html' } })
      if (url.pathname === '/search' && ['www.google.com', 'www.bing.com'].includes(url.hostname)) {
        if (req.mode === 'navigate') return html('<title>Ordinary search</title>')
        searches.push(url.hostname + ' ' + query)
        if (query === 'normal fallback') return html('<title>Ordinary search</title>')
        if (/slow|cancel|Rome garden/i.test(query))
          await new Promise((resolve) => setTimeout(resolve, 1200))
        if (url.hostname === 'www.bing.com')
          return html(
            '<li class="b_algo"><h2><a href="https://articles.example.org/backup">Secondary result</a></h2></li>',
          )
        if (query === 'unreadable page') return html('<title>Please confirm</title>')
        const slug = query.toLowerCase().replaceAll(' ', '-')
        const rows = Array.from(
          { length: 7 },
          (_, i) =>
            '<a href="https://articles.example.org/' +
            slug +
            '/' +
            (i + 1) +
            '"><h3>' +
            query +
            ' ' +
            (i + 1) +
            '</h3></a>',
        )
        return html(
          '<main id="search"><div id="tads"><a href="https://ads.example.org/"><h3>An ad</h3></a></div>' +
            rows.join('') +
            '</main>',
        )
      }
      return html(
        '<title>Article ' + url.pathname + '</title><body><h1>' + url.pathname + '</h1></body>',
      )
    })
  }, id)
  const p = d.page
  const bar = p.locator('.command input')
  const progress = p.locator('.instant-result')
  const submit = async (query: string) => {
    if (await p.locator('.page-frame.active webview').count()) await d.guestKey('T', [primary])
    else await p.keyboard.press(mod + '+t')
    await bar.fill(query)
    await bar.press('Shift+Enter')
    await expect(bar).toHaveCount(0)
  }
  const searches = () => d.app.evaluate(() => Reflect.get(globalThis, 'searches') as string[])
  return { p, progress, submit, searches, bar }
}

test('Shift-Return from a search closes the bar, spins the selected row and opens only the first organic result', async ({
  desktop: d,
}, info) => {
  const { p, progress, submit, searches } = await fixture(d)
  await submit('Rome gardens')
  await expect(progress).toHaveClass(/current/)
  await expect(progress).toHaveText('Searching the web for you…')
  await expect(progress.locator('svg').first()).toHaveCSS('animation-duration', '1s')
  await d.snap(info.outputPath('searching-web.png'))
  await d.ready('Article /rome-gardens/1')
  await expect(progress).toHaveCount(0)
  await expect(p.locator('.today .side-row.tab')).toHaveCount(1)
  expect(await searches()).toEqual(['www.google.com Rome gardens'])
  await submit('unreadable page')
  await d.ready('Article /backup')
  expect((await searches()).slice(1)).toEqual([
    'www.google.com unreadable page',
    'www.bing.com unreadable page',
  ])
  await expect(p.locator('.today .side-row.tab')).toHaveCount(2)
})

test('a split and a folder retain result order, equal panes and pinned starting addresses', async ({
  desktop: d,
}) => {
  test.slow()
  const { p, submit, searches } = await fixture(d)
  await submit('split view of Florence museums and Venice hotels')
  await expect(p.locator('.page-frame.visible webview')).toHaveCount(2)
  await d.ready('Article /florence-museums/1')
  const before = await d.snapshot()
  const split = before.items[before.spaces[0].today[0]]
  if (split.kind !== 'tab') throw Error('Missing split tab')
  expect(split.weights).toEqual([0.5, 0.5])
  expect(split.pages.map((p) => new URL(p.url).pathname)).toEqual([
    '/florence-museums/1',
    '/venice-hotels/1',
  ])
  await submit('a folder of 3 train routes')
  await d.ready('Article /train-routes/1')
  const data = await d.snapshot()
  expect(data.spaces[0].pinned.slice(0, -1)).toEqual(before.spaces[0].pinned)
  const folder = data.items[data.spaces[0].pinned.at(-1)!]
  if (folder.kind !== 'folder') throw Error('Missing folder')
  expect(folder.name).toBe('Train routes')
  expect(
    folder.children.map((id) => {
      const child = data.items[id]
      return child.kind === 'tab' && child.pages[0].home?.url
    }),
  ).toEqual([1, 2, 3].map((i) => 'https://articles.example.org/train-routes/' + i))
  expect(await searches()).toEqual([
    'www.google.com Florence museums',
    'www.google.com Venice hotels',
    'www.google.com train routes',
  ])
})

test('canceling a pending search keeps the current page, and a late response cannot steal selection', async ({
  desktop: d,
}) => {
  test.slow()
  const { progress, submit, searches, p } = await fixture(d)
  await d.open()
  await d.ready('Hotel de Russie')
  const starting = await d.snapshot()
  await submit('cancel this request')
  await expect(progress).toBeVisible()
  await expect.poll(searches).toHaveLength(1)
  await d.guestKey('W', [primary])
  await expect(progress).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await p.waitForTimeout(1400)
  expect((await d.snapshot()).spaces[0].today).toEqual(starting.spaces[0].today)
  await submit('slow page')
  await expect(progress).toBeVisible()
  await p.locator('.today .side-row.tab').first().click()
  await expect(progress).not.toHaveClass(/current/)
  await expect(progress).toHaveCount(0)
  await expect(p.locator('.today .side-row.tab')).toHaveCount(2)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(starting.spaces[0].activeId)
})

test('Shift-Return respects an existing-tab result and unreadable rankings go to the ordinary engine', async ({
  desktop: d,
}) => {
  const { p, bar, searches, submit } = await fixture(d)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('T', [primary])
  await bar.fill('Hotel de Russie')
  const hotel = p
    .locator('.result')
    .filter({ hasText: 'Switch to Tab' })
    .filter({ hasText: 'Hotel de Russie' })
    .first()
  await expect(hotel).toBeVisible()
  const index = await hotel.evaluate((el) =>
    Array.from(document.querySelectorAll('.result')).indexOf(el),
  )
  for (let i = 0; i < index; i++) await bar.press('ArrowDown')
  await expect(hotel).toHaveClass(/selected/)
  await bar.press('Shift+Enter')
  await d.ready('Hotel de Russie')
  expect(await searches()).toEqual([])
  await submit('normal fallback')
  await d.ready('Ordinary search')
  const data = await d.snapshot()
  const item = data.items[data.spaces[0].today[0]]
  if (item.kind !== 'tab') throw Error('Missing fallback page')
  expect(new URL(item.pages[0].url).hostname).toBe('www.google.com')
  expect(new URL(item.pages[0].url).searchParams.get('q')).toBe('normal fallback')
})

if (process.platform === 'darwin') {
  test('the managed Arc Max policy cancels live searches, blocks requests and preserves personal choices', async ({
    desktop: d,
  }, info) => {
    const { p, progress, submit, searches } = await fixture(d)
    await optInMax(d, 'ChatGPT in the Command Bar')
    // Change the result of the bundled reader in this test process only.
    // No preferences, device management profile or production override.
    const restrict = (disabled: boolean) =>
      d.app.evaluate(({ app, BrowserWindow }, disabled) => {
        const req = process
          .getBuiltinModule('node:module')!
          .createRequire(process.cwd() + '/dist/main.cjs')
        const binding = req('./window.node')
        if (typeof binding.maxDisabledByPolicy !== 'function') throw Error('Missing policy reader')
        binding.maxDisabledByPolicy = () => disabled
        app.emit('browser-window-focus', {} as Electron.Event, BrowserWindow.getAllWindows()[0])
      }, disabled)
    await d.open()
    await d.ready('Hotel de Russie')
    const before = await d.snapshot()
    await submit('cancel by policy')
    await expect(progress).toBeVisible()
    await expect.poll(searches).toHaveLength(1)
    await restrict(true)
    await expect(progress).toHaveCount(0)
    const result = await p.evaluate(async () => {
      const { data, maxDisabledByPolicy } = await window.arc.request('bootstrap', undefined)
      if (!maxDisabledByPolicy) throw Error('Missing restriction')
      return window.arc.request('instantLinks', {
        query: 'second attempt',
        ticket: 'managed',
        spaceId: data.spaces[0].id,
        profileId: data.profiles[0].id,
      })
    })
    expect(result).toBeUndefined()
    const next = d.app.waitForEvent('window')
    await p.evaluate(() => window.arc.request('command', { id: 'settings' }))
    const settings = await next
    await settings.getByRole('tab', { name: 'Max' }).click()
    await expect(settings.getByRole('status')).toContainText('Your organization')
    const switches = settings.getByRole('switch')
    await expect(switches).toHaveCount(7)
    for (const toggle of await switches.all()) {
      await expect(toggle).not.toBeChecked()
      await expect(toggle).toBeDisabled()
    }
    await expect(settings.getByRole('button', { name: 'Turn On Max' })).toBeDisabled()
    await settings.screenshot({ path: info.outputPath('managed-max.png'), animations: 'disabled' })
    expect(await searches()).toEqual(['www.google.com cancel by policy'])
    expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
    expect((await d.snapshot()).settings).toMatchObject({ instantLinks: true, chatGPT: true })
    await restrict(false)
    await expect(settings.getByRole('status')).toHaveCount(0)
    await expect(settings.getByRole('switch', { checked: true })).toHaveCount(2)
    await expect(settings.getByRole('switch', { name: 'Instant Links' })).toBeEnabled()
    await settings.close()
    await d.ready('Hotel de Russie')
    await submit('Rome museums')
    await expect.poll(searches).toContain('www.google.com Rome museums')
    await expect(progress).toHaveCount(0)
  })
}
