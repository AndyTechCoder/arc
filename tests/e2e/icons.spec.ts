import { test, expect } from './browser'
import { pick } from './nativeMenu'

test('the folder picker has three fixed rows and the selected emblem folds with the folder', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const folder = p.locator('.side-row.folder')
  await pick(d, folder, ['Change Icon…'])
  const card = p.getByRole('dialog', { name: 'Change Icon' })
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('folder-icons.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 272, height: 144 })
  const grid = card.locator('.symbol-grid button')
  await expect(grid).toHaveCount(24)
  await expect(card.locator('input')).toHaveCount(0)
  const coords = await grid.evaluateAll((nodes) =>
    nodes.map((el) => el.getBoundingClientRect().toJSON()),
  )
  expect(coords[7].x - coords[0].x).toBe(217)
  expect(coords[23].y - coords[7].y).toBe(62)
  await expect(grid.nth(0)).toHaveAttribute('aria-label', 'Star')
  await expect(grid.nth(23)).toHaveAttribute('aria-label', 'Skull')
  await card.getByRole('button', { name: 'Heart', exact: true }).click()
  await expect(card).toHaveCount(0)
  await expect(folder.locator('.folder-glyph .folder-symbol')).toBeVisible()
  await folder.click()
  await expect(folder.locator('.folder-glyph')).toHaveClass(/expanded/)
  await pick(d, folder, ['Change Icon…'])
  await expect(card.getByRole('button', { name: 'Heart', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.snap(info.outputPath('folder-symbol.png'))
  await card.getByRole('button', { name: 'Remove Icon' }).click()
  await expect(folder.locator('.folder-symbol')).toHaveCount(0)
})

test('tab and Space pickers preserve a symbol across restart, scroll to selected emoji and clear search before Escape closes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.side-row.tab.current')
  const picker = p.getByRole('dialog', { name: 'Change Icon' })
  await pick(d, row, ['Change Icon…'])
  await expect(picker.getByLabel('Search emoji')).toBeFocused()
  const field = picker.getByLabel('Search emoji')
  await field.fill('cactus')
  await field.press('Escape')
  await expect(field).toHaveValue('')
  await d.snap(info.outputPath('emoji-picker.png'))
  expect(await picker.boundingBox()).toMatchObject({ width: 272, height: 272 })
  expect(await picker.locator('[role=tablist]').boundingBox()).toMatchObject({ width: 105, height: 23 })
  expect(await picker.locator('.symbol-search').boundingBox()).toMatchObject({ width: 254, height: 27 })
  await expect(picker.locator('.emoji-categories button')).toHaveCount(8)
  await field.press('Escape')
  await expect(picker).toHaveCount(0)
  await pick(d, row, ['Change Icon…'])
  await field.fill('cactus')
  await field.press('Enter')
  await expect(row.locator('.item-emoji')).toHaveText('🌵')
  await pick(d, row, ['Change Icon…'])
  const current = picker.getByRole('button', { name: 'cactus', exact: true })
  await expect(current).toHaveAttribute('aria-pressed', 'true')
  await expect(current).toBeInViewport()
  await picker.getByRole('tab', { name: 'Icon', exact: true }).click()
  await expect(picker.locator('.symbol-grid button')).toHaveCount(56)
  await expect(field).toHaveCount(0)
  await d.snap(info.outputPath('tab-icons.png'))
  await picker.getByRole('button', { name: 'Planet', exact: true }).click()
  await expect(row.locator('[data-symbol=planet]')).toHaveCount(1)
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Change Space Icon…'], false, 'left')
  await picker.getByRole('tab', { name: 'Icon', exact: true }).click()
  await picker.getByRole('button', { name: 'Airplane', exact: true }).click()
  await expect(p.locator('.space-icon [data-symbol=airplane]')).toBeVisible()
  await d.restart()
  await expect(d.page.locator('.space-icon [data-symbol=airplane]')).toBeVisible()
  await expect(d.page.locator('.side-row.current [data-symbol=planet]')).toBeVisible()
})

test('skin tone choices follow a tab through reopening, search, drag selection and restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.side-row.tab.current')
  const picker = p.getByRole('dialog', { name: 'Change Icon' })
  const field = picker.getByLabel('Search emoji')
  const hand = picker.getByRole('button', { name: 'waving hand', exact: true })
  const menu = picker.getByRole('menu', { name: 'Skin tone for waving hand' })
  const medium = menu.getByRole('menuitemradio', { name: 'Medium skin tone', exact: true })
  await pick(d, row, ['Change Icon…'])
  await picker.getByRole('button', { name: 'Activities', exact: true }).click()
  await expect(picker.getByRole('button', { name: 'Activities', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await field.fill(':wave:')
  await expect(hand).toHaveAttribute('aria-haspopup', 'menu')
  await hand.click()
  await expect(row.locator('.item-emoji')).toHaveText('👋')
  await pick(d, row, ['Change Icon…'])
  await expect(hand).toBeInViewport()
  await hand.hover()
  await p.mouse.down()
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitemradio')).toHaveCount(6)
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveText('👋')
  await expect(picker.locator('.emoji-tones')).toBeInViewport({ ratio: 1 })
  await medium.hover()
  await expect(medium).toBeFocused()
  await d.snap(info.outputPath('skin-tones.png'))
  await p.mouse.up()
  await expect(picker).toHaveCount(0)
  await expect(row.locator('.item-emoji')).toHaveText('👋🏽')
  await pick(d, row, ['Change Icon…'])
  await expect(hand).toHaveAttribute('aria-pressed', 'true')
  await expect(hand).toHaveText('👋🏽')
  await field.fill('wave')
  await hand.click({ button: 'right' })
  await expect(medium).toBeFocused()
  await expect(medium).toHaveAttribute('aria-checked', 'true')
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('wave')
  await field.press('Alt+ArrowDown')
  await expect(medium).toBeFocused()
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Enter')
  await expect(row.locator('.item-emoji')).toHaveText('👋🏾')
  await d.restart()
  await expect(d.page.locator('.side-row.current .item-emoji')).toHaveText('👋🏾')
})

test('Space icons accept a modified character or a profession without losing its joined glyph', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const picker = p.getByRole('dialog', { name: 'Change Icon' })
  const heading = p.locator('.space-heading')
  const field = picker.getByLabel('Search emoji')
  await pick(d, heading, ['Change Space Icon…'])
  await field.fill('✌🏻')
  await expect(picker.locator('.symbol-grid button')).toHaveText('✌🏻')
  await field.press('Enter')
  await expect(heading.locator('.space-icon')).toHaveText('✌🏻')
  await expect(picker).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(field).toHaveValue('')
  await p.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await pick(d, heading, ['Change Space Icon…'])
  await expect(picker.getByRole('button', { name: 'victory hand', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const victory = picker.getByRole('button', { name: 'victory hand', exact: true })
  await victory.hover()
  await p.mouse.down()
  await expect(picker.getByRole('menu')).toBeVisible()
  await p.mouse.up()
  await expect(picker.getByRole('menuitemradio', { checked: true })).toHaveText('✌🏻')
  await p.keyboard.press('Escape')
  await field.fill('woman_astronaut')
  await field.press('Alt+ArrowDown')
  await expect(picker.getByRole('menu')).toBeVisible()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await expect(heading.locator('.space-icon')).toHaveText('👩🏿‍🚀')
  await d.restart()
  await expect(d.page.locator('.space-heading .space-icon')).toHaveText('👩🏿‍🚀')
})

test('the Library Space picker stays in place to try symbols and tones until an outside click', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const work = p.getByRole('button', { name: 'Change icon for Work' })
  await work.click()
  const picker = p.getByRole('dialog', { name: 'Change Icon' })
  const control = (name: string) => picker.getByRole('button', { name, exact: true })
  const grid = picker.locator('.symbol-grid')
  await picker.getByRole('tab', { name: 'Icon', exact: true }).click()
  const positions = await grid.boundingBox()
  await control('Planet').click()
  await expect(work.locator('[data-symbol=planet]')).toBeVisible()
  await expect(control('Planet')).toHaveAttribute('aria-pressed', 'true')
  await control('Grid').click()
  await expect(control('Planet')).toHaveAttribute('aria-pressed', 'false')
  await expect(control('Grid')).toHaveAttribute('aria-pressed', 'true')
  await expect(work.locator('[data-symbol=grid]')).toBeVisible()
  await expect(control('Remove Icon')).toBeEnabled()
  expect(await grid.boundingBox()).toEqual(positions)
  const frame = (await picker.boundingBox())!
  const origin = async (selector: string) => {
    const { x, y, width, height } = (await picker.locator(selector).boundingBox())!
    return [x - frame.x, y - frame.y, width, height]
  }
  expect(await origin('[role=tablist]')).toEqual([63, 14, 114, 24])
  for (const [index, cx, cy] of [
    [0, 27.5, 63],
    [55, 244.5, 249],
  ]) {
    const [x, y, w, h] = await origin('[data-cell="' + index + '"] .symbol-mark')
    expect(x + w / 2).toBeCloseTo(cx, 1)
    expect(y + h / 2).toBeCloseTo(cy, 1)
    expect(w).toBeCloseTo(14.3, 1)
    expect(h).toBeCloseTo(14.3, 1)
  }
  await expect(control('Basket').locator('[data-symbol="bag"]')).toBeVisible()
  const interior = async (label: string) =>
    control(label)
      .locator('.symbol-mark')
      .evaluate(async (node) => {
        const image = new Image()
        image.src = getComputedStyle(node).maskImage.slice(5, -2)
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0, 64, 64)
        const alpha = context.getImageData(32, 0, 1, 64).data
        return [alpha[32 * 4 + 3], alpha.some((a, i) => i % 4 === 3 && a > 200)]
      })
  expect(await interior('Cloud')).toEqual([255, true])
  expect(await interior('Cloud Outline')).toEqual([0, true])
  expect(await interior('Code')).toEqual([0, false])
  await d.snap(info.outputPath('space-live-icons.png'))
  await picker.getByRole('tab', { name: 'Emoji', exact: true }).click()
  const search = picker.getByLabel('Search emoji')
  await search.fill('  SCARED  ')
  await expect(grid.getByRole('button')).toHaveText('😨')
  await search.fill('Thumbs')
  // Read the first layout in the insertion task. A one-millisecond spring
  // can still paint its transparent, scaled-down start for a whole frame.
  const measurement = await picker.evaluateHandle((root) => {
    const first: number[] = []
    const observer = new MutationObserver(() => {
      const row = root.querySelector('.emoji-tones')
      if (!row) return
      observer.disconnect()
      const box = row.getBoundingClientRect()
      first.push(box.width, box.height, Number(getComputedStyle(row).opacity))
    })
    observer.observe(root, { subtree: true, childList: true })
    return first
  })
  await control('thumbs up').click()
  const tones = picker.getByRole('menu')
  await expect(tones).toBeAttached()
  expect(await measurement.jsonValue()).toEqual([196, 37, 1])
  await measurement.dispose()
  await expect(tones).toBeVisible()
  expect(await origin('.symbol-search')).toEqual([12, 48, 248, 24])
  expect(await origin('.emoji-categories')).toEqual([12, 227, 248, 42])
  expect(await origin('.emoji-tones')).toEqual([0, 119, 196, 37])
  expect(await origin('.emoji-tones button:first-of-type')).toEqual([2, 122, 32, 31])
  expect(await origin('.emoji-tones button:last-child')).toEqual([162, 122, 32, 31])
  await expect(tones.getByRole('menuitemradio')).toHaveText(['👍', '👍🏻', '👍🏼', '👍🏽', '👍🏾', '👍🏿'])
  expect((await tones.boundingBox())!.y).toBeGreaterThan(
    (await control('thumbs up').boundingBox())!.y + 29,
  )
  await d.snap(info.outputPath('space-thumb-tones.png'))
  await tones.getByRole('menuitemradio', { name: 'Medium skin tone', exact: true }).click()
  await expect(tones).toHaveCount(0)
  await expect(search).toHaveValue('Thumbs')
  await expect(work).toHaveText('👍🏽')
  await expect(control('thumbs up')).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.click(975, 580)
  await expect(picker).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].icon).toBe('👍🏽')
  await work.click()
  await expect(control('thumbs up')).toHaveAttribute('aria-pressed', 'true')
  await control('Remove Icon').click()
  await expect(picker).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].icon).toBe('')
})

test('the Create a Space form accepts a skin tone with a single press and returns to the draft', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const host = await d.app.browserWindow(p)
  await host.evaluate((w) => w.setContentSize(1024, 820))
  await host.dispose()
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  const field = p.getByLabel('Space name', { exact: true })
  const icon = p.getByLabel('Choose a Space icon')
  await field.fill('Studio')
  await icon.click()
  expect(await icon.boundingBox()).toMatchObject({ width: 18, height: 18, y: 239.5 })
  const search = p.getByLabel('Search emoji')
  await search.fill('thumbs')
  await p.getByRole('button', { name: 'thumbs up', exact: true }).click()
  const tone = p.getByRole('menuitemradio', { name: 'Medium skin tone', exact: true })
  await expect(tone).toBeVisible()
  await d.snap(info.outputPath('space-new-tone.png'))
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app.dark')).toBeVisible()
  await d.snap(info.outputPath('space-new-tone-dark.png'))
  await tone.click()
  await expect(search).toHaveCount(0)
  await expect(icon).toHaveText('👍🏽')
  await expect(field).toBeFocused()
  await field.press('Enter')
  await expect(p.locator('.space-name')).toHaveText('Studio')
  await expect(p.locator('.space-heading .space-icon')).toHaveText('👍🏽')
})

test('a Space keeps its icon header still while the two grids slide and can reverse', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  await p.getByLabel('Choose a Space icon').click()
  const box = p.getByRole('dialog', { name: 'Change Icon' })
  const field = box.getByLabel('Search emoji')
  await field.fill('thumbs')
  const icon = box.getByRole('tab', { name: 'Icon', exact: true })
  await expect(icon).toBeVisible()
  await box.evaluate((node) => node.getAnimations().forEach((a) => a.finish()))
  const measure = (label: string, time: number) =>
    box.evaluate(
      async (root, { label, time }) => {
        const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role=tab]'))
        const tab = tabs.find((b) => b.textContent === label)!
        const start = tab.getBoundingClientRect().x
        tab.click()
        await Promise.resolve()
        const animations = root
          .getAnimations({ subtree: true })
          .filter((a) => a.id.startsWith('space-icon-'))
        const columns: Record<string, number> = {}
        for (const a of animations) {
          a.pause()
          a.currentTime = time
          const pane = (a.effect as KeyframeEffect).target as HTMLElement
          columns[a.id] = new DOMMatrix(getComputedStyle(pane).transform).m41
        }
        return { moved: tab.getBoundingClientRect().x - start, columns }
      },
      { label, time },
    )
  const mid = await measure('Icon', 200 / 3)
  expect(mid.moved).toBe(0)
  expect(mid.columns['space-icon-emoji']).toBeCloseTo(-121.4, 0)
  expect(mid.columns['space-icon-symbols']).toBeCloseTo(133.9, 0)
  await expect(box.getByRole('button', { name: 'thumbs up', exact: true })).toHaveCount(0)
  await d.snap(info.outputPath('space-icon-slide.png'))
  const reversed = await measure('Emoji', 0)
  expect(reversed.moved).toBe(0)
  expect(reversed.columns['space-icon-emoji']).toBeCloseTo(mid.columns['space-icon-emoji'], 1)
  expect(reversed.columns['space-icon-symbols']).toBeCloseTo(mid.columns['space-icon-symbols'], 1)
  await box.evaluate((root) =>
    root
      .getAnimations({ subtree: true })
      .filter((a) => a.id.startsWith('space-icon-'))
      .forEach((a) => a.finish()),
  )
  await expect(box.locator('[inert]')).toHaveCount(0)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('thumbs')
  await expect(box.getByRole('button', { name: 'thumbs up', exact: true })).toBeVisible()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  expect((await measure('Icon', 0)).columns).toEqual({})
  await expect(field).toHaveCount(0)
  await expect(box.getByRole('button', { name: 'Star', exact: true })).toBeVisible()
})
