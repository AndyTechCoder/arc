import { expect, test, primary } from './browser'
test('Memory Saver keeps the editor document live, then Auto-Archive removes stale Today tabs on the Profile timer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const main = d.page
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, profileId) => {
    const ses = session.fromPartition('persist:arc-' + profileId)
    ses.protocol.handle(
      'https',
      (request) =>
        new Response(
          '<!doctype html><title>' +
            new URL(request.url).hostname +
            '</title><p>Test a live document</p>',
          { headers: { 'content-type': 'text/html' } },
        ),
    )
  }, id)
  // Install the renderer clock before the minute task is registered. Page
  // documents remain on their own clocks and keep Chromium state in memory.
  await main.clock.install({ time: Date.now() })
  await main.reload()
  await expect(main.locator('.side-row.current')).toHaveCount(1)
  await d.open('https://www.notion.so/workspace')
  await d.ready('www.notion.so')
  await d.guest("window.draftMarker='still live'")
  await d.open('https://www.example.org/plain')
  await d.ready('www.example.org')
  await d.open('https://other.example/current')
  await d.ready('other.example')
  const all = main.locator('webview')
  await expect(all).toHaveCount(3)
  await main.clock.fastForward(29 * 60000)
  await expect(all).toHaveCount(3)
  await main.clock.fastForward(2 * 60000)
  await expect(all).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(3)
  const notion = main.locator('.side-row.tab').filter({ hasText: 'www.notion.so' })
  await notion.click()
  await d.ready('www.notion.so')
  expect(await d.guest('window.draftMarker')).toBe('still live')
  await main.locator('.side-row.tab').filter({ hasText: 'other.example' }).click()
  await main.clock.fastForward(12 * 3600000 + 60000)
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(1)
  await expect(notion).toHaveCount(0)
  await expect(main.locator('.side-row.current')).toContainText('other.example')
  expect((await d.snapshot()).archive.filter((e) => e.reason === 'auto')).toHaveLength(2)
  const notice = main.locator('.archive-education')
  await expect(notice).toContainText('past 12 hours')
  await main.screenshot({ path: info.outputPath('first-auto-archive.png'), animations: 'disabled' })
  const opening = d.app.waitForEvent('window')
  await notice.getByRole('button', { name: 'Settings' }).click()
  const settings = await opening
  await expect(settings.getByRole('tab', { name: 'Profiles' })).toHaveAttribute('aria-selected', 'true')
  await expect(settings.getByLabel('Archive tabs after')).toHaveValue('12')
  await settings.close()
  await expect(notice).toHaveCount(0)
  await d.open('https://www.example.org/plain')
  await d.ready('www.example.org')
  await main.clock.fastForward(12 * 3600000 + 60000)
  await expect
    .poll(async () => (await d.snapshot()).archive.filter((e) => e.reason === 'auto').length)
    .toBe(3)
  await expect(notice).toHaveCount(0)
})

test('repeated navigation and closing a page leave no accumulated document observers', async ({
  desktop: d,
}) => {
  await d.skip()
  const records = () =>
    d.app.evaluate(
      ({ webContents }, host) =>
        webContents
          .getAllWebContents()
          .filter((w) => !w.isDestroyed() && w.getURL().startsWith(host))
          .map((w) => ({
            id: w.id,
            closing: w.listenerCount('destroyed'),
            navigating: w.listenerCount('did-start-navigation'),
            changed: w.listenerCount('did-navigate'),
          })),
      d.url,
    )
  await d.open()
  await d.ready('Hotel de Russie')
  const [first] = await records()
  for (let i = 0; i < 3; i++) {
    await d.guestClick('#link')
    await d.ready('Italian Gardens')
    await d.guest('history.back()')
    await d.ready('Hotel de Russie')
  }
  expect(await records()).toEqual([first])
  expect(first.closing).toBeLessThanOrEqual(10)
  expect(first.navigating).toBeLessThanOrEqual(10)
  expect(first.changed).toBeLessThanOrEqual(10)
  await d.guestKey('W', [primary])
  await expect.poll(records).toEqual([])
})

test('a draft in a replacement frame outlives Memory Saver and Auto-Archive while a clean tab expires', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  await main.clock.install({ time: Date.now() })
  await main.reload()
  await expect(main.locator('.side-row.current')).toHaveCount(1)
  await d.open()
  await d.ready('Hotel de Russie')
  const id = (await d.snapshot()).spaces[0].activeId!
  expect(
    await d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    f.srcdoc='<body>Loading</body>'
    f.onload=()=>{
      f.onload=()=>{
        window.draft=f.contentDocument.querySelector('textarea')
        draft.focus()
        resolve(f.contentDocument.execCommand('insertText',false,'I kept writing.'))
      }
      f.srcdoc='<body><textarea></textarea>'
    }
    document.body.append(f)
  })`),
  ).toBe(true)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  const pages = main.locator('webview')
  await expect(pages).toHaveCount(3)
  await main.clock.fastForward(31 * 60000)
  await expect(pages).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(3)
  await main.clock.fastForward(12 * 3600000)
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  expect((await d.snapshot()).spaces[0].today).toContain(id)
  await main.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('draft.value')).toBe('I kept writing.')
})
