import { test, expect, primary } from './browser'

test('page label cleanup follows title changes and splits without editing the document, pin or History', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, profileId) => {
    session.fromPartition('persist:arc-' + profileId).protocol.handle('https', (request) => {
      const title = request.url.includes('wikipedia.org')
        ? 'Jupiter - Wikipedia'
        : 'Orbits | Hacker News'
      return new Response('<!doctype html><title>' + title + '</title><h1>' + title + '</h1>', {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  }, profileId)
  const url = 'https://en.wikipedia.org/wiki/Jupiter'
  await d.open(url)
  await d.ready('Jupiter - Wikipedia')
  const row = p.locator('.side-row.current .row-title')
  await expect(row).toHaveText('Jupiter')
  await d.guest('document.title="Venus - Wikipedia"')
  await expect(row).toHaveText('Venus')
  await d.guestKey('D', [primary])
  const active = async () => {
    const data = await d.snapshot()
    const item = data.items[data.spaces[0].activeId!]
    return item.kind === 'tab' ? item.pages[0] : undefined
  }
  await expect
    .poll(active)
    .toMatchObject({ title: 'Venus - Wikipedia', home: { url, title: 'Venus - Wikipedia' } })
  await expect
    .poll(() =>
      p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'Venus' }), profileId),
    )
    .toMatchObject([{ url, title: 'Venus - Wikipedia' }])
  await p.evaluate(() => window.arc.request('command', { id: 'rename' }))
  const name = p.getByLabel('Tab name', { exact: true })
  await expect(name).toHaveValue('Venus')
  await name.fill('The planets')
  await name.press('Enter')
  await d.guest('document.title="Saturn - Wikipedia"')
  await expect.poll(active).toMatchObject({ title: 'Saturn - Wikipedia' })
  await expect(row).toHaveText('The planets')
  await d.open('https://news.ycombinator.com/item?id=87654')
  await d.ready('Orbits | Hacker News')
  await expect(row).toHaveText('Orbits')
  await p.evaluate(() => window.arc.request('command', { id: 'split' }))
  await d.enter('https://en.wikipedia.org/wiki/Europa')
  await expect(p.locator('.side-row.current .pane-chip > .truncate')).toHaveText(['Orbits', 'Jupiter'])
  await d.snap(info.outputPath('site-labels.png'))
})
