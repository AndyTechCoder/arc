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

test('a second click delivered to a different Sidebar row selects it without starting Rename', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const row = p.locator('.today .side-row.current')
  const tabField = p.getByLabel('Tab name', { exact: true })
  const folderField = p.getByLabel('Folder name', { exact: true })
  // Chromium can send double-click on the second target alone. Simulate
  // a changed hit target without relying on the OS double-click interval.
  const second = async (target: typeof row) => {
    const { x, y } = await target.evaluate((row) => {
      const box = row.getBoundingClientRect()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      if (!row.contains(document.elementFromPoint(x, y))) throw Error('Row moved off target')
      return { x, y }
    })
    await p.mouse.move(x, y)
    await p.mouse.down({ clickCount: 2 })
    await p.mouse.up({ clickCount: 2 })
  }
  await row.click()
  const wasOpen = await folder.getAttribute('aria-expanded')
  await second(folder)
  await expect(folder).toHaveAttribute('aria-expanded', wasOpen === 'true' ? 'false' : 'true')
  await expect(folderField).toHaveCount(0)
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', wasOpen!)
  // The folder already reports its final state while its contents are
  // still changing height. Aim at the row after that motion completes.
  await folder.evaluate(async (item) => {
    await Promise.allSettled(item.nextElementSibling!.getAnimations().map((a) => a.finished))
  })
  await second(row)
  await expect(tabField).toHaveCount(0)
  await row.dblclick()
  await expect(tabField).toBeFocused()
  await tabField.press('Escape')
  await folder.dblclick()
  await expect(folderField).toBeFocused()
  await folderField.press('Escape')
})

test('leaving a split name untouched and unpinning it keep both live pages and their draft', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const command = (name: string) => p.evaluate((id) => window.arc.request('command', { id }), name)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value='Leave this draft here'")
  await command('split')
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = p.locator('.side-row.current')
  const panes = split.locator('.pane-chip')
  const field = p.getByLabel('Tab name', { exact: true })
  await expect(panes).toHaveCount(2)
  const id = (await split.getAttribute('data-item'))!
  const name = async () => (await d.snapshot()).items[id]?.name
  const initial = await name()
  await command('rename')
  await expect(field).toBeFocused()
  await field.press('Enter')
  await expect(panes).toHaveCount(2)
  expect(await name()).toBe(initial)
  await command('rename')
  await expect(field).toBeFocused()
  await field.blur()
  await expect(panes).toHaveCount(2)
  expect(await name()).toBe(initial)
  await command('pin')
  await expect(p.locator('.pinned .side-row.current')).toHaveAttribute('data-item', id)
  await command('pin')
  await expect(p.locator('.today .side-row.current')).toHaveAttribute('data-item', id)
  await panes.first().click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Leave this draft here')
  await expect(panes).toHaveCount(2)
  expect(await name()).toBe(initial)
})
