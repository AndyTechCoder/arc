import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newFolder, newSpace, openTab } from '../../src/shared/workspace'
import { test, expect, mod, primary } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'

test('the Space header changes symbols without shifting rows and renames in place', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const heading = p.locator('.space-heading')
  const name = heading.locator('.space-name')
  const more = heading.locator('.space-edit')
  const icon = heading.locator('.space-icon')
  const pins = p.locator('.pinned .side-row')
  await expect(pins).toHaveCount(2)
  await p.mouse.move(705, 430)
  await expect(heading).toHaveCSS('height', '36px')
  await expect(heading).toHaveCSS('width', '212px')
  await expect(more).toHaveCSS('width', '2px')
  await expect(icon).toHaveCSS('opacity', '1')
  await name.hover()
  await expect(more).toHaveCSS('width', '26px')
  await expect(icon).toHaveCSS('opacity', '0')
  await name.click()
  await p.mouse.move(705, 430)
  await expect(icon).toHaveCSS('opacity', '0')
  await expect(pins).toHaveCount(1)
  await expect(heading).toHaveClass(/showing-pin/)
  await expect(name).toHaveCSS('font-weight', '730')
  const arrow = heading.locator('.collapse-space > :is(svg, [data-system-symbol])')
  await expect(arrow).toHaveCSS('transform', 'matrix(0, -1, 1, 0, 0, 0)')
  if (process.platform === 'darwin') {
    await expect(arrow).toHaveAttribute('data-system-symbol', 'spaceDisclosure')
    await expect(more.locator('[data-system-symbol="spaceMore"]')).toHaveCount(1)
  }
  await d.snap(info.outputPath('space-heading-folded.png'))
  await name.click()
  await expect(pins).toHaveCount(2)
  await expect(heading).not.toHaveClass(/showing-pin/)
  await d.snap(info.outputPath('space-heading.png'))
  await pick(d, more, ['Rename Space…'], false, 'left')
  const input = p.getByLabel('Space name', { exact: true })
  await expect(input).toBeFocused()
  await input.fill('Holidays')
  await p.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(name).toHaveText('Holidays')
  await pick(d, heading, ['Rename Space…'])
  await input.fill('Discard me')
  await input.press('Escape')
  await expect(name).toHaveText('Holidays')
  await d.restart()
  await expect(d.page.locator('.space-name')).toHaveText('Holidays')
})

test('the dock renames the correct inactive Space and keeps confirmation even for an empty folder', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const folder = newFolder('Postcards')
  data.items[folder.id] = folder
  data.spaces[1].pinned.push(folder.id)
  openTab(data, d.url, { spaceId: data.spaces[0].id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const work = p.getByLabel('Switch to Work', { exact: true })
  await pick(d, work, ['Rename Space…'])
  const sheet = p.getByRole('dialog', { name: 'Rename “Work”' })
  await expect(sheet).toBeVisible()
  const field = sheet.locator('input')
  await expect(field).toBeFocused()
  expect(await field.evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([
    0, 4,
  ])
  await d.snap(info.outputPath('rename-space.png'))
  expect(await sheet.boundingBox()).toMatchObject({ width: 450, height: 221 })
  expect(await field.boundingBox()).toMatchObject({ width: 375, height: 36.5 })
  await field.fill('Studio')
  await field.press('Enter')
  await expect(sheet).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const updated = p.getByLabel('Switch to Studio', { exact: true })
  await pick(d, updated, ['Delete Space'])
  const del = p.getByRole('dialog', { name: 'Delete your “Studio” Space?' })
  await expect(del).toBeVisible()
  await d.snap(info.outputPath('delete-space.png'))
  await del.getByText('Cancel').click()
  await expect(updated).toHaveCount(1)
  await pick(d, updated, ['Delete Space'])
  await del.getByRole('button', { name: /Delete/ }).click()
  await expect(updated).toHaveCount(0)
  expect((await d.snapshot()).spaces.map((s) => s.name)).toEqual(['Personal'])
  await expect(p.locator('.toast.undo-notice')).toContainText('Space deleted! Use')
  await p.keyboard.press(mod + '+z')
  await expect(updated).toHaveCount(1)
  await expect(p.locator('.space-name')).toHaveText('Personal')
})

test('Space export preserves live fields, moves nested items and can be undone', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="Keep me"')
  const [current, dest] = (await d.snapshot()).spaces
  await pick(d, p.locator('.space-heading'), ['Export “Personal” into Folder', 'Work'])
  const exportDialog = p.getByRole('dialog', { name: 'Turn “Personal” into a Folder?' })
  await exportDialog.getByRole('button', { name: /Export/ }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect(p.locator('.side-row.folder').filter({ hasText: 'Personal' })).toHaveCount(1)
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.id)).toEqual([dest.id])
  expect(data.archive).toHaveLength(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep me')
  await p.locator('.space-heading').hover()
  await p.keyboard.press(mod + '+z')
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const restored = await d.snapshot()
  expect(restored.spaces[0].today).toEqual(current.today)
  expect(restored.spaces[0].pinned).toEqual(current.pinned)
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep me')
})

test('iconless Space names move only for a pin disclosure or picker, and one double-click folds once', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const heading = p.locator('.space-heading')
  const name = heading.locator('.space-name')
  const icon = heading.locator('.space-icon')
  const tabs = p.locator('.pinned .side-row')
  const empty = async () => {
    await pick(d, heading, ['Change Space Icon…'])
    await p.getByRole('button', { name: 'Remove Icon' }).click()
    await p.mouse.move(720, 400)
    await expect(heading).toHaveClass(/no-icon/)
  }
  const titleX = () =>
    name.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      return r.getBoundingClientRect().left
    })
  // Match the 11 pt leading edge plus the measured label inset.
  // Revealing the icon slot adds exactly 28 pt at either density.
  const mac1x = process.platform === 'darwin' && (await p.evaluate(() => devicePixelRatio < 1.5))
  const inset = mac1x ? 16.0625 : 16.5
  await empty()
  await expect.poll(titleX).toBe(inset)
  await name.hover()
  await expect.poll(titleX).toBe(inset + 28)
  await name.dblclick()
  await expect(tabs).toHaveCount(1)
  await expect(heading.locator('input')).toHaveCount(0)
  await p.mouse.move(720, 400)
  await expect.poll(titleX).toBe(inset + 28)
  await name.click()
  await expect(tabs).toHaveCount(2)
  await pick(d, heading, ['Change Space Icon…'])
  await expect(icon.locator('.icon-slot')).toBeVisible()
  await expect.poll(titleX).toBe(inset + 28)
  await d.snap(info.outputPath('empty-icon.png'))
  await p.keyboard.press('Escape')
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await expect(name).toHaveText('Work')
  await empty()
  await name.hover()
  await expect.poll(titleX).toBe(inset)
  await expect(heading).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(heading.locator('.collapse-space > :is(svg, [data-system-symbol])')).toHaveCount(0)
  await expect(heading.locator('.space-edit')).toHaveCSS('width', '26px')
  await d.snap(info.outputPath('space-empty-header.png'))
  await name.click()
  const input = heading.getByRole('textbox')
  await expect(input).toBeFocused()
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0, 4,
  ])
  await input.fill('Research')
  await heading.getByRole('button', { name: 'Done' }).click()
  await expect(name).toHaveText('Research')
  await d.open()
  await d.ready('Hotel de Russie')
  const divider = p.locator('.rule i')
  const top = (await heading.boundingBox())!
  const first = (await divider.boundingBox())!
  expect(first.y + first.height - top.y).toBe(47)
  await p.keyboard.press(mod + '+d')
  await expect.poll(async () => (await tabs.first().boundingBox())?.y).toBe(top.y + 41)
  // Pinning the only Today tab hides the divider. Opening another
  // makes the one-row difference observable at the same scroll offset.
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect.poll(async () => (await divider.boundingBox())?.y).toBe(first.y + 41)
})

test('Library edits the Space name in place with a single click and marks the icon under the pointer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = p.locator('.manager-card').first()
  const icon = card.locator('.manager-emoji')
  await icon.hover()
  await expect(icon).toHaveAttribute('data-tip', 'Edit Space icon')
  expect(await icon.evaluate((el) => getComputedStyle(el, '::after').borderStyle)).toBe('dashed')
  await d.snap(info.outputPath('library-space-icon.png'))
  await card.locator('.manager-name').click()
  const name = card.getByRole('textbox', { name: 'Space name' })
  await expect(name).toBeFocused()
  await name.fill('Expeditions')
  await name.press('Enter')
  await expect(card.locator('.manager-name')).toHaveText('Expeditions')
  await card.locator('.manager-name').click()
  await name.fill('Trial')
  await name.press('Escape')
  await expect(card.locator('.manager-name')).toHaveText('Expeditions')
  await expect(p.locator('.library')).toBeVisible()
})

test('a drop on a collapsed Space name appends a pin and keeps its live page without revealing a row', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value = "A room for May"')
  const before = (await d.snapshot()).spaces[0]
  const id = before.activeId!
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const source = p.locator('.today [data-item="' + id + '"]')
  const header = p.locator('.space-heading')
  const name = header.locator('.space-name')
  const pins = p.locator('.pinned .side-row')
  await name.click()
  await expect(pins).toHaveCount(0)
  await p.mouse.move(500, 325)
  const box = (await header.boundingBox())!
  await d.snap(info.outputPath('pin-before.png'))
  await source.hover()
  await p.mouse.down()
  await p.mouse.move(106, box.y + 18, { steps: 9 })
  await expect(header).toHaveClass(/pin-drop/)
  await expect(header).toHaveCSS('border-radius', '0px')
  await expect(header.locator('.space-edit')).toHaveCSS('opacity', '0')
  await expect(header.locator('.collapse-space > :is(svg, [data-system-symbol])')).toHaveCSS(
    'opacity',
    '1',
  )
  await expect(p.locator('.pinned')).not.toHaveClass(/drop-zone/)
  expect(await header.boundingBox()).toEqual({ x: 0, y: box.y, width: 228, height: 36 })
  await p.mouse.move(1, box.y + 5)
  await expect(header).toHaveClass(/pin-drop/)
  await p.mouse.move(227, box.y + 31)
  await expect(header).toHaveClass(/pin-drop/)
  // Keep the full-size drag image attached to its pickup point. Holding
  // it on the right leaves the name and the left gutter unobstructed.
  await d.snap(info.outputPath('pin-over.png'))
  const samples = await d.app.evaluate(
    ({ nativeImage }, { files, y }) =>
      files.map((file) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / 1024
        return [-2, 0, 17, 35, 37].map((dy) => {
          const pixel = image.crop({
            x: Math.round(3 * scale),
            y: Math.round((y + dy) * scale),
            width: 1,
            height: 1,
          })
          return Array.from(pixel.toBitmap().subarray(0, 3))
        })
      }),
    { files: [info.outputPath('pin-before.png'), info.outputPath('pin-over.png')], y: box.y },
  )
  for (const [i, colors] of samples[0].entries()) {
    const brightness = i === 0 || i === 4 ? 1 : 1.12
    for (const [c, value] of colors.entries())
      expect(Math.abs(samples[1][i][c] - Math.min(255, value * brightness))).toBeLessThan(7)
  }
  await p.mouse.up()
  await expect(source).toHaveCount(0)
  await expect(header).not.toHaveClass(/pin-drop/)
  await expect(header).toHaveClass(/collapsed/)
  await expect(pins).toHaveCount(0)
  await expect(p.locator('.side-row.current')).toHaveCount(0)
  const after = await d.snapshot()
  expect(after.spaces[0].activeId).toBe(id)
  expect(after.spaces[0].pinned).toEqual([...before.pinned, id])
  expect(after.items[id]).toMatchObject({ pages: [{ home: { url: d.url } }] })
  const value = () => d.guest('document.querySelector("input").value')
  await expect.poll(value).toBe('A room for May')
  await d.snap(info.outputPath('pin-held.png'))
  await p.locator('.today [data-item]').first().click()
  await d.ready('Italian Gardens')
  await p.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  await expect(p.getByRole('listbox', { name: 'Recent Tabs' })).toBeVisible()
  await p.keyboard.up('Control')
  await expect(header).toHaveClass(/collapsed/)
  await expect(pins).toHaveCount(1)
  await expect(pins).toHaveAttribute('data-item', id)
  await expect.poll(value).toBe('A room for May')
  await name.click()
  await expect(pins).toHaveCount(3)
  await expect(pins.last()).toHaveClass(/current/)
})

test('collapsed Space drop beats an empty Favorites hit area, respects Escape and Option-copies', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Dismiss Favorites' }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = (await d.snapshot()).spaces[0]
  const id = before.activeId!
  const header = p.locator('.space-heading')
  await header.locator('.space-name').click()
  const source = p.locator('.today [data-item="' + id + '"]')
  const box = (await header.boundingBox())!
  for (const copying of [false, true]) {
    await source.hover()
    if (copying) await p.keyboard.down('Alt')
    await p.mouse.down()
    await p.mouse.move(86, box.y + 14, { steps: 7 })
    await expect(header).toHaveClass(/pin-drop/)
    await expect(p.locator('.empty-favorites.receiving')).toHaveCount(0)
    if (!copying) await p.keyboard.press('Escape')
    await p.mouse.up()
    if (copying) await p.keyboard.up('Alt')
    await expect(header).not.toHaveClass(/pin-drop/)
    await expect(header).toHaveClass(/collapsed/)
    await expect(p.locator('.pinned .side-row')).toHaveCount(0)
    await expect(source).toHaveClass(/current/)
    const data = await d.snapshot()
    expect(data.profiles[0].favorites).toHaveLength(0)
    expect(data.spaces[0].today).toEqual(before.today)
    const pinned = data.spaces[0].pinned
    if (!copying) expect(pinned).toEqual(before.pinned)
    else {
      expect(pinned.slice(0, -1)).toEqual(before.pinned)
      const copy = pinned.at(-1)!
      expect(copy).not.toBe(id)
      expect(data.items[copy]).toMatchObject({ sleeping: true, pages: [{ home: { url: d.url } }] })
    }
  }
})

test('deactivation clears Space and Clear hover while the pointer is stationary', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const windowHandle = await d.app.browserWindow(p)
  const focus = async (active: boolean) => {
    await windowHandle.evaluate(
      (win, active) => win.webContents.send('arc:notice:focus', active),
      active,
    )
    await expect.poll(() => p.locator('.app.inactive').count()).toBe(active ? 0 : 1)
  }
  try {
    const header = p.locator('.space-heading')
    const more = header.locator('.space-edit')
    const icon = header.locator('.space-icon')
    const clear = p.locator('.rule .clear-button')
    await header.hover()
    await expect(more).toHaveCSS('opacity', '1')
    await expect(icon).toHaveCSS('opacity', '0')
    await focus(false)
    await expect(more).toHaveCSS('opacity', '0')
    await expect(icon).toHaveCSS('opacity', '1')
    await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(clear).toBeHidden()
    await p.mouse.move(660, 340)
    await focus(true)
    await expect(more).toHaveCSS('opacity', '0')
    await expect(clear).toBeHidden()
    await p.locator('.rule i').hover()
    await clear.hover()
    await expect(clear).toBeVisible()
    await focus(false)
    await expect(clear).toBeHidden()
    await p.mouse.move(653, 325)
    await focus(true)
    await expect(clear).toBeHidden()
    await header.hover()
    await expect(more).toHaveCSS('opacity', '1')
    await p.keyboard.press(mod + '+s')
    await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
    await p.mouse.move(663, 315)
    await p.keyboard.press(mod + '+s')
    await expect(p.locator('.app')).not.toHaveClass(/sidebar-hidden/)
    await expect(more).toHaveCSS('opacity', '0')
    await expect(clear).toBeHidden()
    await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
    await expect(header.locator('.space-name')).toHaveText('Work')
    await expect(more).toHaveCSS('opacity', '0')
  } finally {
    await windowHandle.dispose()
  }
})

test('Spaces shows Clear on each occupied card and archives only unused Today tabs in that Space', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value = 'still here'")
  const before = await d.snapshot()
  const [personal, work] = before.spaces
  expect(personal.today).toHaveLength(2)
  expect(work.today).toHaveLength(2)
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const cards = p.locator('.manager-card')
  const clear = cards.locator('.clear-button')
  await expect(clear).toHaveCount(2)
  await p.mouse.move(20, 200)
  for (const button of await clear.all()) {
    await expect(button).toBeVisible()
    await expect(button).toHaveCSS('opacity', '1')
    await expect(button.locator('svg,[data-system-symbol=clearToday]')).toHaveCount(1)
  }
  await d.snap(info.outputPath('library-card-clear.png'))
  const first = cards.first().getByLabel('Clear unpinned tabs in Personal')
  await first.click()
  await expect(first).toHaveCount(0)
  await expect(clear).toHaveCount(1)
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual([])
  expect(after.spaces[0].pinned).toEqual(personal.pinned)
  expect(after.spaces[1].today).toEqual(work.today)
  expect(after.archive.map((item) => item.tab.id)).toEqual(personal.today)
  expect(
    after.archive.every((item) => item.from.spaceId === personal.id && item.reason === 'cleared'),
  ).toBe(true)
  await p.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await expect(first).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toEqual(personal.today)
  await cards.last().getByLabel('Clear unpinned tabs in Work').click()
  await expect(p.locator('.toast')).toContainText('1 tab archived')
  const result = await d.snapshot()
  expect(result.spaces[1].today).toEqual([work.activeId])
  expect(result.spaces[0].today).toEqual(personal.today)
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('still here')
})

test('Spaces drags show their destination, cancel with Escape, and move within and between cards', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const [personal, work] = (await d.snapshot()).spaces
  const [gardens, hotel] = personal.today
  const folder = personal.pinned.at(-1)!
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const deck = p.locator('.manager')
  const item = (id: string) => deck.locator('[data-entry="' + id + '"]')
  const drag = async (
    source: ReturnType<typeof item>,
    target: ReturnType<typeof item>,
    offset = 0.5,
  ) => {
    await source.hover()
    const to = (await target.boundingBox())!
    await p.mouse.down()
    await p.mouse.move(to.x + to.width / 2, to.y + to.height * offset, { steps: 12 })
    await expect(p.locator('.manager-lift')).toHaveCount(1)
  }
  await drag(item(hotel), item(folder))
  await expect(item(folder)).toHaveAttribute('data-drop', 'inside')
  await d.snap(info.outputPath('library-card-folder.png'))
  await p.keyboard.press('Escape')
  await expect(p.locator('.manager-lift')).toHaveCount(0)
  await p.mouse.up()
  await expect(deck).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toEqual(personal.today)
  await drag(item(gardens), item(hotel), 0.8)
  await expect(item(hotel)).toHaveAttribute('data-drop', 'after')
  await p.mouse.up()
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual([hotel, gardens])
  await expect(deck).toBeVisible()
  await drag(item(hotel), item(folder))
  await p.mouse.up()
  const nested = deck.locator('[data-folder="' + folder + '"]')
  await expect(nested).toHaveCount(0)
  await item(folder).click()
  await expect(nested.locator('.manager-item')).toHaveCount(3)
  await expect(nested.locator('.manager-item').first()).toHaveText('Hotel de Russie')
  const blank = deck.locator('.manager-card').last().locator('[data-zone="today"]')
  await drag(item(hotel), blank)
  await expect(blank).toHaveAttribute('data-drop', 'inside')
  await p.mouse.up()
  await expect.poll(async () => (await d.snapshot()).spaces[1].today).toEqual([hotel])
  await drag(deck.getByLabel('Move Personal'), item(hotel))
  await expect(deck.locator('.manager-card').last()).toHaveAttribute('data-drop', 'right')
  await p.mouse.up()
  await expect
    .poll(async () => (await d.snapshot()).spaces.map((sp) => sp.id))
    .toEqual([work.id, personal.id])
  await expect(deck.locator('[data-drop], [data-lifted]')).toHaveCount(0)
  await expect(p.locator('.manager-lift')).toHaveCount(0)
  await item(hotel).click()
  await expect(deck).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await expect(p.locator('.space-name')).toHaveText('Work')
})

test('holding a dragged Library tab at the edge scrolls a tall card and reaches an offscreen Space', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < 5; i++) data.spaces.push(newSpace('Stop ' + i, space.profileId))
  for (let i = 0; i < 35; i++) {
    openTab(
      data,
      d.url + 'note' + i,
      { spaceId: space.id, zone: 'today' },
      'Note ' + i,
      false,
    ).sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const deck = p.locator('.manager')
  const cards = deck.locator('.manager-card')
  const target = cards.last().locator('[data-zone="today"]')
  const body = cards.first().locator('.manager-body')
  const source = body.locator('[data-entry="' + space.today[0] + '"]')
  await source.hover()
  const box = (await body.boundingBox())!
  const strip = (await deck.boundingBox())!
  // The slot already occupies its final position. Its lists are only
  // needed once the drag scrolls close to this end of the strip.
  expect((await cards.last().boundingBox())!.x).toBeGreaterThan(strip.x + strip.width)
  await p.mouse.down()
  await p.mouse.move(box.x + 98, box.y + box.height - 6, { steps: 6 })
  await expect.poll(() => body.evaluate((area) => area.scrollTop)).toBeGreaterThan(170)
  await p.mouse.move(strip.x + strip.width - 6, box.y + 110, { steps: 8 })
  await expect
    .poll(() => deck.evaluate((area) => area.scrollWidth - area.clientWidth - area.scrollLeft))
    .toBeLessThan(2)
  await expect(source).toBeAttached()
  await expect(target).toBeInViewport()
  const landing = (await target.boundingBox())!
  await p.mouse.move(landing.x + 58, landing.y + 90, { steps: 6 })
  await expect(target).toHaveAttribute('data-drop', 'inside')
  await p.mouse.up()
  await expect.poll(async () => (await d.snapshot()).spaces.at(-1)?.today).toEqual([space.today[0]])
  await expect(deck).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toEqual(space.today.slice(1))
})

test('deleting the active empty Space offers Undo and restores the original identity, theme and position', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const work = p.getByLabel('Switch to Work', { exact: true })
  await work.click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  const before = await d.snapshot()
  expect(before.spaces[1].today).toEqual([])
  expect(before.spaces[1].pinned).toEqual([])
  await pick(d, work, ['Delete Space'])
  await expect(p.getByRole('dialog', { name: 'Delete your “Work” Space?' })).toHaveCount(0)
  const notice = p.locator('.toast.undo-notice')
  await expect(notice).toContainText('Space deleted! Use')
  await expect(notice.locator('kbd')).toHaveText(process.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z')
  await expect(notice).toContainText('to undo.')
  await d.snap(info.outputPath('space-delete-undo.png'))
  await d.ready('Hotel de Russie')
  await d.guestKey('Z', [primary])
  await expect(p.locator('.space-name')).toHaveText('Work')
  let restored = await d.snapshot()
  expect(restored.spaces.map((space) => space.id)).toEqual(before.spaces.map((space) => space.id))
  expect(restored.spaces[1]).toEqual(before.spaces[1])
  await p.keyboard.press(mod + '+Shift+z')
  await expect(work).toHaveCount(0)
  await d.guestKey('Z', [primary])
  await expect(work).toHaveCount(1)
  restored = await d.snapshot()
  expect(restored.spaces[1]).toEqual(before.spaces[1])
})

test('Library Space cards shade the whole header, keep controls in the corners and pulse New Space only on entry', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = p.locator('.manager-card').first()
  await p.mouse.move(900, 600)
  await expect(card).toBeVisible()
  expect(
    await card.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return ['header', '.manager-emoji', 'header .icon-btn', '.grip', 'footer .icon-btn'].map(
        (selector) => {
          const r = node.querySelector(selector)!.getBoundingClientRect()
          return [
            r.left - box.left,
            selector.includes('grip') || selector.includes('footer')
              ? box.bottom - r.bottom
              : r.top - box.top,
            r.width,
            r.height,
          ].map(Math.round)
        },
      )
    }),
  ).toEqual([
    [8, 7, 224, 36],
    [14, 13, 24, 24],
    [199, 13, 27, 24],
    [8, 8, 28, 28],
    [204, 8, 28, 28],
  ])
  const icon = card.locator('.manager-emoji')
  const border = () => icon.evaluate((node) => getComputedStyle(node, '::after').opacity)
  await expect.poll(border).toBe('0')
  await card.locator('.manager-name').hover()
  await expect.poll(border).toBe('1')
  await expect(card.locator('header')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(icon).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await d.snap(info.outputPath('space-card.png'))
  await icon.hover()
  await expect(icon).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const plus = p.locator('.manager-add .space-disc')
  const rest = await plus.evaluate((node) => getComputedStyle(node).color)
  await plus.hover()
  expect(
    await plus.evaluate((node) => {
      const a = node
        .getAnimations()
        .find((a) => (a as CSSAnimation).animationName === 'space-add-enter')!
      a.pause()
      return [0, 100.8, 210].map((t) => {
        a.currentTime = t
        return Math.round(node.getBoundingClientRect().width)
      })
    }),
  ).toEqual([30, 34, 30])
  await expect(plus).not.toHaveCSS('color', rest)
  await p.mouse.move(900, 600)
  await expect(plus).toHaveCSS('color', rest)
  expect(await plus.evaluate((node) => node.getAnimations().length)).toBe(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await plus.hover()
  await expect(plus).toHaveCSS('animation-duration', '0s')
  expect((await plus.boundingBox())!.width).toBe(30)
})

test('Space card close controls distinguish folders, sleeping pins and tabs in other Spaces', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const [personal, work] = data.spaces
  const remote = openTab(
    data,
    d.url + 'next',
    { spaceId: work.id, zone: 'today' },
    'Italian Gardens',
    false,
  )
  remote.sleeping = true
  const hotel = openTab(data, d.url, { spaceId: personal.id, zone: 'pinned' }, 'Hotel de Russie')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guest("document.querySelector('input').value = 'still here'")
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const deck = p.locator('.manager')
  const row = (id: string) => deck.locator('[data-entry="' + id + '"]')
  const folder = deck.locator('.manager-item[aria-expanded]').first()
  await folder.hover()
  await expect(folder).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(deck.locator('.manager-item[aria-expanded] + .manager-close')).toHaveCount(0)
  const archive = deck.getByLabel('Archive Italian Gardens', { exact: true })
  await expect(archive).toHaveCSS('opacity', '0')
  await row(remote.id).hover()
  await expect(archive).toHaveCSS('opacity', '0.6')
  await archive.hover()
  await expect(archive).toHaveCSS('opacity', '1')
  await expect(row(remote.id)).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await d.snap(info.outputPath('space-card-close.png'))
  await archive.click()
  await expect(row(remote.id)).toHaveCount(0)
  expect((await d.snapshot()).archive[0]).toMatchObject({
    tab: { id: remote.id },
    from: { spaceId: work.id },
    reason: 'closed',
  })
  expect(await d.guest("document.querySelector('input').value")).toBe('still here')
  await p.keyboard.press(mod + '+z')
  await expect(row(remote.id)).toBeVisible()
  await row(hotel.id).hover()
  await deck.getByLabel('Close Hotel de Russie', { exact: true }).click()
  await expect(deck.getByLabel('Archive Hotel de Russie', { exact: true })).toHaveCount(1)
  const after = await d.snapshot()
  expect(after.items[hotel.id]).toMatchObject({ sleeping: true })
  expect(after.archive).toHaveLength(0)
  await row(hotel.id).click({ button: 'middle' })
  await expect(row(hotel.id)).toHaveCount(0)
  expect((await d.snapshot()).archive[0]).toMatchObject({
    tab: { id: hotel.id },
    from: { spaceId: personal.id, zone: 'pinned' },
    reason: 'removed',
  })
  await expect(deck).toBeVisible()
})

test('Space cards open a gap under the pointer before release and glide back or reorder once', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const deck = p.locator('.manager')
  const personal = deck.getByLabel('Personal Space', { exact: true })
  const work = deck.getByLabel('Work Space', { exact: true })
  const handle = deck.getByLabel('Move Personal', { exact: true })
  const order = async () => (await d.snapshot()).spaces.map((s) => s.name)
  const lift = p.locator('.manager-lift')
  await handle.hover()
  const card = (await personal.boundingBox())!
  const grip = (await handle.boundingBox())!
  const left = grip.x + grip.width / 2
  const bottom = grip.y + grip.height / 2
  const workX = async () => Math.round((await work.boundingBox())!.x - card.x)
  await p.mouse.down()
  await p.mouse.move(left + 210, bottom - 76, { steps: 5 })
  await expect(lift).toHaveCSS('opacity', '0.9')
  await expect(personal).toHaveCSS('opacity', '0')
  expect(await workX()).toBe(264)
  const edge = await p.evaluate(() => innerHeight)
  await p.mouse.move(left + 12, edge - 4)
  expect((await lift.boundingBox())!.height).toBe(card.height)
  await p.mouse.move(left + 12, edge + 4)
  await expect.poll(async () => Math.round((await lift.boundingBox())!.height)).toBe(200)
  await p.mouse.move(left + 270, bottom - 76)
  expect((await lift.boundingBox())!.height).toBe(card.height)
  await expect.poll(workX).toBe(0)
  expect(await order()).toEqual(['Personal', 'Work'])
  await d.snap(info.outputPath('space-card-reorder.png'))
  await p.mouse.move(left + 104, bottom - 76)
  await expect.poll(workX).toBe(264)
  const release = await personal.evaluateHandle((node) => {
    const value: number[] = []
    window.addEventListener('pointerup', released, { once: true })
    return value
    function released() {
      const a = node.getAnimations().find((a) => a.id === 'space-card-settle')
      if (!a) return
      const rect = () => node.getBoundingClientRect()
      const duration = Number(a.effect!.getTiming().duration)
      a.pause()
      a.currentTime = 0
      const start = rect()
      a.finish()
      value.push(duration, Math.round(start.left - rect().left), Math.round(start.top - rect().top))
    }
  })
  await p.mouse.up()
  expect(await release.jsonValue()).toEqual([300, 104, -76])
  expect(await order()).toEqual(['Personal', 'Work'])
  await handle.hover()
  await p.mouse.down()
  await p.mouse.move(left + 270, bottom - 76, { steps: 4 })
  await expect.poll(workX).toBe(0)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect.poll(workX).toBe(264)
  expect(await order()).toEqual(['Personal', 'Work'])
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await handle.hover()
  await p.mouse.down()
  await p.mouse.move(left + 270, bottom - 76, { steps: 4 })
  await expect.poll(workX).toBe(0)
  await p.mouse.up()
  await expect.poll(order).toEqual(['Work', 'Personal'])
  expect(
    await personal.evaluate((node) => node.getAnimations().some((a) => a.id === 'space-card-settle')),
  ).toBe(false)
  await p.keyboard.press(mod + '+z')
  await expect.poll(order).toEqual(['Personal', 'Work'])
})

test('eight Space cards scroll one to one with an overlay thumb and release the edge on a fresh gesture', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < 6; i++) data.spaces.push(newSpace('Stop ' + i, space.profileId))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(1100, 640))
  await win.dispose()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const strip = p.locator('.manager')
  const track = p.getByRole('scrollbar', { name: 'Scroll Spaces' })
  const wheel = async (deltaX: number, selector = '.manager-body') =>
    p
      .locator(selector)
      .first()
      .evaluate((el, deltaX) => {
        el.dispatchEvent(new WheelEvent('wheel', { deltaX, bubbles: true, cancelable: true }))
      }, deltaX)
  const left = () => strip.evaluate((el) => el.scrollLeft)
  await expect.poll(() => strip.boundingBox()).toMatchObject({ x: 112, width: 932, height: 640 })
  expect(await strip.evaluate((el) => el.scrollWidth)).toBe(2208)
  await expect(track).toHaveCSS('opacity', '0')
  await d.scrollPhase('begin')
  await wheel(162)
  await wheel(65, '.manager')
  expect(await left()).toBe(227)
  await expect(track).toHaveCSS('opacity', '1')
  await expect(track).toHaveAttribute('aria-valuenow', '227')
  expect(await track.boundingBox()).toEqual({ x: 131, y: 616, width: 894, height: 17 })
  const knob = track.locator('i')
  const bounds = (await knob.boundingBox())!
  expect(bounds.height).toBe(4)
  expect(bounds.width).toBeCloseTo(373.4, 0)
  await d.snap(info.outputPath('space-strip.png'))
  await wheel(1049)
  await wheel(340)
  expect(await left()).toBe(1276)
  expect(await strip.evaluate((el) => parseFloat(el.style.translate))).toBeCloseTo(-17, 1)
  await expect(p.locator('.app')).toHaveClass(/with-library/)
  await d.scrollPhase('end')
  await expect(strip).toHaveCSS('translate', 'none')
  await expect(track).toHaveCSS('opacity', '0')
  await track.focus()
  await track.press('Home')
  expect(await left()).toBe(0)
  await track.press('ArrowRight')
  expect(await left()).toBe(10)
  const start = (await knob.boundingBox())!
  await p.mouse.move(start.x + 24, start.y + 2)
  await p.mouse.down()
  await p.mouse.move(start.x + 290, start.y + 2)
  await p.mouse.up()
  expect(await left()).toBeGreaterThan(650)
  await track.press('Home')
  await d.scrollPhase('begin')
  await wheel(-340)
  expect(await strip.evaluate((el) => parseFloat(el.style.translate))).toBeCloseTo(17, 1)
  await d.scrollPhase('end')
  await expect(strip).toHaveCSS('translate', 'none')
  await track.press('End')
  await d.scrollPhase('begin')
  await wheel(600, '.library-rail')
  await d.scrollPhase('end')
  await expect(strip).toBeVisible()
  expect(await left()).toBe(1276)
  await d.scrollPhase('begin')
  await wheel(680)
  await d.scrollPhase('end')
  await expect(p.locator('.library')).toHaveCount(0)
})

test('Clear holds its pressed tone off the word, cancels outside and keeps the divider short until the last frame', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const sidebar = p.locator('.sidebar')
  const line = sidebar.locator('.rule i')
  const clear = sidebar.getByLabel('Clear Unpinned Tabs', { exact: true })
  const tools = sidebar.locator('.url-actions')
  const host = sidebar.locator('.address-body')
  await p.mouse.move(840, 421)
  await expect(clear).toBeHidden()
  await expect(tools).toHaveCSS('position', 'absolute')
  const long = (await line.boundingBox())!.width
  const full = (await host.boundingBox())!.width
  await sidebar.locator('.side-row.new-tab').hover()
  await expect(clear).toHaveCSS('opacity', '1')
  await expect(tools).toHaveCSS('opacity', '1')
  const short = (await line.boundingBox())!.width
  const covered = (await host.boundingBox())!.width
  expect(full - covered).toBeGreaterThan(45)
  await expect(clear).toHaveCSS('font-size', '10px')
  await expect(clear).toHaveCSS('font-weight', '700')
  await expect(clear.locator('svg,[data-system-symbol]')).toHaveCount(0)
  const geometry = await sidebar.evaluate((el) => {
    const text = document.createRange()
    text.selectNodeContents(el.querySelector('.clear-button')!)
    const { x, right } = text.getBoundingClientRect()
    return {
      gap: x - el.querySelector('.rule i')!.getBoundingClientRect().right,
      inset: el.getBoundingClientRect().right - right,
    }
  })
  expect(geometry).toEqual({ gap: 10, inset: 18 })
  const tone = () => clear.evaluate((el) => getComputedStyle(el).color)
  const rest = await tone()
  await clear.hover()
  const hot = await tone()
  expect(hot).not.toBe(rest)
  await p.mouse.down()
  const pressed = await tone()
  expect(pressed).not.toBe(hot)
  await expect(clear).toHaveCSS('transform', 'none')
  await line.hover()
  expect(await tone()).toBe(pressed)
  await d.snap(info.outputPath('clear-held.png'))
  await p.mouse.up()
  expect(await tone()).toBe(rest)
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  await sidebar.evaluate((el) => {
    const stop = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.matches('.clear-button,.url-actions')) return
      for (const effect of target.getAnimations()) {
        if (effect.playState === 'paused') continue
        effect.pause()
        effect.currentTime = 50
      }
      target.dataset.held = 'true'
    }
    el.addEventListener('transitionrun', stop)
  })
  await p.mouse.move(840, 420)
  await expect(clear).toHaveAttribute('data-held', 'true')
  await expect(tools).toHaveAttribute('data-held', 'true')
  expect((await line.boundingBox())!.width).toBe(short)
  expect((await host.boundingBox())!.width).toBe(covered)
  for (const [control, ms] of [
    [clear, 110],
    [tools, 150],
  ] as const) {
    const sample = await control.evaluate((el) => ({
      alpha: parseFloat(getComputedStyle(el).opacity),
      duration: el
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'opacity')
        ?.effect?.getTiming().duration,
    }))
    expect(sample.duration).toBe(ms)
    expect(sample.alpha).toBeGreaterThan(0.25)
    expect(sample.alpha).toBeLessThan(0.65)
  }
  await sidebar.evaluate((el) =>
    el
      .querySelectorAll('[data-held]')
      .forEach((node) => node.getAnimations().forEach((a) => a.finish())),
  )
  await expect(clear).toBeHidden()
  await expect(tools).toHaveCSS('position', 'absolute')
  expect((await line.boundingBox())!.width).toBe(long)
  expect((await host.boundingBox())!.width).toBe(full)
})

for (const favorites of [false, true])
  for (const pinned of [false, true])
    test(
      'a single unnamed Space aligns Today with favorites=' + favorites + ' and pins=' + pinned,
      async ({ desktop: d }, info) => {
        const data = createWorkspace()
        data.onboarded = true
        data.settings.animations = false
        data.settings.devLocalhost = false
        data.settings.toolbar = false
        data.items = {}
        data.spaces.pop()
        data.profiles[0].dismissedFavorites = true
        const space = data.spaces[0]
        space.automaticName = true
        space.icon = ''
        space.name = 'Space 1'
        space.pinned = []
        space.today = []
        space.collapsed = true
        const spaceId = space.id
        if (favorites) openTab(data, d.url + '?favorite', { spaceId, zone: 'favorites' }, 'Saved', false)
        if (pinned) openTab(data, d.url + '?kept', { spaceId, zone: 'pinned' }, 'Kept', false)
        openTab(data, d.url, { spaceId, zone: 'today' })
        await d.shutdown()
        await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
        await d.launch()
        await d.ready('Hotel de Russie')
        async function geometry(shown: boolean, folded = false) {
          const p = d.page
          await expect(p.locator('.space-heading')).toHaveCount(shown ? 1 : 0)
          await expect(p.locator('.pinned .side-row')).toHaveCount(pinned && !folded ? 1 : 0)
          const offset = (shown ? 54.5 : favorites ? 18.5 : 15.5) + (pinned && !folded ? 41 : 0)
          const layout = () =>
            p.evaluate((hasFavorites) => {
              const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
              const divider = box('.space-list .rule')
              const line = divider.top + divider.height / 2 - 0.5
              return [
                line - box(hasFavorites ? '.favorites' : '.sidebar .address').bottom,
                box('.new-tab').top - line,
              ]
            }, favorites)
          await expect.poll(layout).toEqual([offset, 11.5])
        }
        await geometry(false)
        if (pinned && favorites) await d.snap(info.outputPath('single-unnamed.png'))
        await pick(d, d.page.locator('.space-deck'), ['Show Space Header'])
        await geometry(true, true)
        if (pinned) {
          await d.page.locator('.collapse-space').click()
          await geometry(true)
        }
        await pick(d, d.page.locator('.space-heading'), ['Hide Space Header'])
        await geometry(false)
        if (pinned || favorites) return
        await pick(d, d.page.locator('.space-deck'), ['Rename Space…'])
        const input = d.page.getByLabel('Space name', { exact: true })
        await expect(input).toHaveValue('')
        await input.fill('Space 1')
        await input.press('Enter')
        await geometry(true)
        await d.restart()
        await geometry(true)
        await d.page.locator('.space-name').click()
        const edit = d.page.getByLabel('Space name', { exact: true })
        await edit.fill('')
        await edit.press('Enter')
        await geometry(false)
      },
    )
for (const shared of [false, true]) {
  test(
    'deleting a Space returns both windows to their left neighbor and keeps ' +
      (shared ? 'one live draft' : 'both drafts'),
    async ({ desktop: d }) => {
      test.skip(shared && process.env.ARC_NATIVE_PAGES === '0', 'In-place transfer uses native pages')
      const data = createWorkspace()
      data.onboarded = true
      const work = data.spaces[1]
      const trips = newSpace('Trips', work.profileId)
      data.spaces.push(trips, newSpace('Reading', work.profileId))
      openTab(data, d.url, { spaceId: work.id, zone: 'today' }, 'Hotel de Russie')
      data.lastSpaceId = work.id
      await d.shutdown()
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
      await d.ready('Hotel de Russie')
      const first = d.page
      await d.guest("document.querySelector('input').value = 'still here'")
      await first.getByLabel('Switch to Trips', { exact: true }).click()
      await expect(first.locator('.space-name')).toHaveText('Trips')
      const opening = d.app.waitForEvent('window')
      await first.evaluate(
        ({ spaceId, url }) => window.arc.request('openWindow', { mode: 'browser', spaceId, url }),
        shared ? { spaceId: trips.id, url: undefined } : { spaceId: work.id, url: d.url + 'next' },
      )
      const second = await opening
      d.page = second
      await focusNativeWindow(d, second)
      if (!shared) {
        await d.ready('Italian Gardens')
        await d.guest("document.querySelector('input').value = 'also here'")
        await second.getByLabel('Switch to Trips', { exact: true }).click()
      }
      await expect(second.locator('.space-name')).toHaveText('Trips')
      if (await second.locator('.command').count()) await second.keyboard.press('Escape')
      const target = second.getByLabel('Switch to Trips', { exact: true })
      await pick(d, target, ['Delete Space'])
      await expect(second.getByRole('dialog', { name: 'Delete your “Trips” Space?' })).toHaveCount(0)
      await expect(second.locator('.space-name')).toHaveText('Work')
      await expect(first.locator('.space-name')).toHaveText('Work')
      await d.ready(shared ? 'Hotel de Russie' : 'Italian Gardens')
      expect(await d.guest("document.querySelector('input').value")).toBe(
        shared ? 'still here' : 'also here',
      )
      if (shared) await expect(first.locator('.elsewhere')).toHaveCount(1)
      else {
        d.page = first
        await d.ready('Hotel de Russie')
        expect(await d.guest("document.querySelector('input').value")).toBe('still here')
        d.page = second
      }
      await d.guestKey('Z', [primary])
      await expect(second.locator('.space-name')).toHaveText('Trips')
      d.page = first
      await expect(first.locator('.space-name')).toHaveText('Work')
      await focusNativeWindow(d, first)
      await d.ready('Hotel de Russie')
      expect(await d.guest("document.querySelector('input').value")).toBe('still here')
    },
  )
}

test('the Spaces library paints long runs of three-color Spaces as they scroll into view', async ({
  desktop: d,
}) => {
  test.setTimeout(90000)
  const count = Number(process.env.ARC_THEME_CARDS ?? 64)
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < count; i++) {
    const row = newSpace('Map ' + i, space.profileId, {
      ...space.theme,
      colors: ['#' + (0x410403 + ((i * 0x10500) % 0xaf0021)).toString(16), '#3179bb', '#1fffb0'],
      wheel: 'analogous',
      angle: 135,
    })
    data.spaces.push(row)
    openTab(
      data,
      d.url + '?card=' + i,
      { spaceId: row.id, zone: 'pinned' },
      'Pin ' + i,
      false,
    ).sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const timings = await p.evaluate(async () => {
    const start = performance.now()
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
    void window.arc.request('command', { id: 'manageSpaces' })
    while (!document.querySelector('.manager-card') && performance.now() - start < 18000) await frame()
    if (!document.querySelector('.manager-card')) throw Error('Missing cards')
    const open = performance.now() - start
    const strip = document.querySelector<HTMLElement>('.manager')!
    const distance = strip.scrollWidth - strip.clientWidth
    const jumps = []
    for (const f of [0.5, 1, 0]) {
      const tick = performance.now()
      strip.scrollLeft = f * distance
      await frame()
      await frame()
      jumps.push(Math.round(performance.now() - tick))
    }
    return {
      open: Math.round(open),
      jumps,
      cards: document.querySelectorAll('.manager-card').length,
      items: document.querySelectorAll('.manager-item').length,
    }
  })
  console.log('Manager timings', JSON.stringify(timings))
  expect(timings.cards).toBe(count + 2)
  expect(timings.items).toBeLessThan(count / 2)
  const track = p.getByRole('scrollbar', { name: 'Scroll Spaces' })
  await track.press('End')
  const last = p.locator('.manager-card').last()
  await expect(last).toBeInViewport()
  await expect(last.locator('.manager-item')).toHaveText('Pin ' + (count - 1))
  await track.press('Home')
  await expect(p.locator('.manager-card').first()).toBeInViewport()
})

test('distant Space cards keep keyboard order, an edited name and their own list position', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < 30; i++) {
    data.spaces.push(newSpace('Hill ' + i, space.profileId))
    openTab(
      data,
      d.url + '?row=' + i,
      { spaceId: space.id, zone: 'today' },
      'Note ' + i,
      false,
    ).sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'manageSpaces' }))
  const strip = p.locator('.manager')
  const track = p.getByRole('scrollbar', { name: 'Scroll Spaces' })
  const cards = strip.locator('.manager-card')
  const first = cards.first()
  const last = cards.last()
  const list = first.locator('.manager-body')
  await expect(list).toBeVisible()
  await list.evaluate((el) => {
    el.scrollTop = 168
  })
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(168)
  await expect(last.locator('header')).toHaveCount(0)
  await strip.locator('.manager-add').evaluate((e) => (e as HTMLElement).focus({ preventScroll: true }))
  await p.keyboard.press('Shift+Tab')
  await expect(last.getByRole('button', { name: 'Hill 29 options' })).toBeFocused()
  await expect(last).toBeInViewport()
  await expect(list).toHaveCount(0)
  await last.locator('.manager-name').click()
  const name = last.getByRole('textbox', { name: 'Space name' })
  await name.fill('West Hill')
  await strip.evaluate((el) => {
    el.scrollLeft = 0
  })
  await expect(first).toBeInViewport()
  await expect(name).toBeFocused()
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(168)
  await name.press('Enter')
  await expect.poll(async () => (await d.snapshot()).spaces.at(-1)?.name).toBe('West Hill')
  await track.press('End')
  await expect(last.locator('.manager-name')).toHaveText('West Hill')
  await expect(last).toBeInViewport()
  await expect(list).toHaveCount(0)
  await track.press('Home')
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(168)
})

test('keyboard reordering keeps the Space handle focused and in view across the strip', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  for (let i = 0; i < 10; i++) data.spaces.push(newSpace('Trip ' + i, space.profileId))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'manageSpaces' }))
  const strip = p.locator('.manager')
  const cards = strip.locator('.manager-card')
  const handle = strip.getByRole('button', { name: 'Move Personal', exact: true })
  await handle.focus()
  for (const [direction, to] of [
    ['ArrowRight', data.spaces.length - 1],
    ['ArrowLeft', 0],
  ] as const) {
    for (let i = 0; i < data.spaces.length - 1; i++) {
      await p.keyboard.press(direction)
      await expect(handle).toBeFocused()
      await expect(handle).toBeInViewport({ ratio: 0.95 })
    }
    await expect(cards.nth(to)).toHaveAttribute('data-id', space.id)
    await p.keyboard.press(direction)
    await expect(handle).toBeFocused()
    await expect(cards.nth(to)).toHaveAttribute('data-id', space.id)
  }
  await expect
    .poll(async () => (await d.snapshot()).spaces.map((s) => s.id))
    .toEqual(data.spaces.map((s) => s.id))
})

test('Undo for an inactive empty Space brings back its routes without moving a shared Favorite', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const [first, work] = data.spaces
  const favorite = openTab(data, d.url, { spaceId: first.id, zone: 'favorites' })
  data.settings.defaultSpace = work.id
  data.settings.defaultLittleSpace = work.id
  data.settings.routes = [
    { id: 'elsewhere', match: 'host', pattern: 'elsewhere.example', target: first.id },
    { id: 'studio', match: 'host', pattern: 'example.org', target: work.id },
  ]
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const workIcon = p.getByLabel('Switch to Work', { exact: true })
  await d.guest("document.querySelector('input').value = 'a shared draft'")
  const before = await d.snapshot()
  expect(before.settings.routes).toEqual(data.settings.routes)
  await pick(d, workIcon, ['Delete Space'])
  await expect(workIcon).toHaveCount(0)
  await expect(p.locator('.toast.undo-notice')).toContainText('Space deleted!')
  const during = await d.snapshot()
  expect(during.settings.routes).toEqual([data.settings.routes[0]])
  expect(during.settings.defaultSpace).toBeUndefined()
  expect(during.settings.defaultLittleSpace).toBeUndefined()
  await p.keyboard.press(mod + '+z')
  await expect(workIcon).toHaveCount(1)
  const restored = await d.snapshot()
  expect(restored.settings.routes).toEqual(before.settings.routes)
  expect(restored.settings.defaultSpace).toBe(work.id)
  expect(restored.settings.defaultLittleSpace).toBe(work.id)
  expect(restored.profiles[0].favorites).toContain(favorite.id)
  expect(restored.spaces[0].activeId).toBe(favorite.id)
  expect(await d.guest("document.querySelector('input').value")).toBe('a shared draft')
})
