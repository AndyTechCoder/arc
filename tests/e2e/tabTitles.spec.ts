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

test('canceling an inline rename leaves the sidebar label live even after hovering another folder', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const row = p.locator('.today .side-row.current')
  const field = p.getByLabel('Tab name', { exact: true })
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  await row.dblclick()
  await expect(field).toBeFocused()
  await field.fill('Temporary')
  await folder.hover()
  // The normal delay for an Arc Folder is 430 ms. Holding a rename
  // open must also suppress a delayed preview still under the pointer.
  await p.waitForTimeout(510)
  await expect(p.getByRole('dialog', { name: 'Preview Folder' })).toHaveCount(0)
  await expect(field).toBeFocused()
  await p.keyboard.type(' name')
  await expect(field).toHaveValue('Temporary name')
  await p.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  const title = async () => {
    const data = await d.snapshot()
    return data.items[data.spaces[0].activeId!]?.name
  }
  expect(await title()).toBeFalsy()
  await d.guest("document.title='The gardens'")
  await expect(row).toHaveAttribute('aria-label', 'The gardens')
  await row.dblclick()
  await expect(field).toHaveValue('The gardens')
  await d.guest("document.title='Title from the page'")
  await expect(row).toHaveAttribute('aria-label', 'Title from the page')
  await expect(field).toHaveValue('The gardens')
  await field.press('Enter')
  await expect(row).toHaveAttribute('aria-label', 'Title from the page')
  await d.guest("document.title='The flowers'")
  await expect(row).toHaveAttribute('aria-label', 'The flowers')
  await row.dblclick()
  await expect(field).toHaveValue('The flowers')
  await field.fill('My places')
  await d.guestClick('input')
  await expect.poll(() => d.guest("document.activeElement===document.querySelector('input')")).toBe(true)
  await expect(field).toHaveCount(0)
  await expect.poll(title).toBe('My places')
  await d.guest("document.title='New title'")
  await expect(row).toHaveAttribute('aria-label', 'My places')
  await row.dblclick()
  await expect(field).toHaveValue('My places')
  await field.fill('Another name')
  await field.press('Escape')
  expect(await title()).toBe('My places')
})
