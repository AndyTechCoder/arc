import { test, expect } from './browser'
import { buildFixture } from './macFixture'

test('Library tile background compresses independently, selections play once and short slots drop their labels', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const rail = p.locator('.library-rail')
  const buttons = p.locator('.library-button')
  const tile = (label: string) => rail.getByRole('button', { name: label, exact: true })
  const media = tile('Media')
  const active = tile('Archived Tabs')
  await expect(active).toHaveAttribute('aria-pressed', 'true')
  await expect(buttons).toHaveCount(6)
  await d.snap(info.outputPath('rail-normal.png'))
  const box = (await media.boundingBox())!
  expect(box).toMatchObject({ width: 97, height: 80, x: 8 })
  expect(await rail.boundingBox()).toMatchObject({ width: 113 })
  const icon = (await media.locator('svg').boundingBox())!
  expect(icon).toMatchObject({ width: 28, height: 28 })
  expect(icon.y + 14 - box.y).toBeCloseTo(31.5, 1)
  await expect(media).toHaveCSS('font-size', '11px')
  await expect(media).toHaveCSS('font-weight', '700')
  expect(await p.locator('.library-tools label').boundingBox()).toMatchObject({
    x: 120,
    width: 212,
    y: 10,
    height: 36,
  })
  expect((await p.locator('.filter-button').boundingBox())!.x).toBe(336)
  expect((await rail.getByLabel('Share Arc Rebuilt').boundingBox())!.x).toBe(73)
  const animations = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.rail-icon')].flatMap((el) =>
        el.getAnimations().map((a) => a.effect?.getTiming().duration),
      ),
    )
  expect(await animations()).toEqual([])
  await media.hover()
  await p.mouse.down()
  await expect.poll(() => media.evaluate((el) => getComputedStyle(el, '::before').left)).toBe('2px')
  expect(await media.locator('svg').boundingBox()).toEqual(icon)
  expect(await animations()).toEqual([])
  await p.mouse.up()
  await expect(media).toHaveAttribute('aria-pressed', 'true')
  const anim = await animations()
  expect(anim.length).toBe(1)
  expect(anim[0]).toBeCloseTo((34 * 1000) / 60, 1)
  await expect(media.locator('g[data-piece="landscape"]')).toHaveAttribute('transform', /rotate/)
  await tile('Boosts').click()
  await expect(media.locator('g[data-piece="landscape"]')).not.toHaveAttribute('transform', /rotate/)
  const boost = await animations()
  expect(boost).toHaveLength(1)
  expect(boost[0]).toBeCloseTo((44 * 1000) / 60, 1)
  await d.snap(info.outputPath('rail-boosts.png'))
  expect(await animations()).toHaveLength(0)
  await tile('Boosts').click()
  expect(await animations()).toHaveLength(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await active.click()
  expect(await animations()).toHaveLength(0)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const win = await d.app.browserWindow(p)
  const resize = async (height: number) => {
    await win.evaluate((w, height) => w.setContentSize(1024, height), height)
    await expect.poll(() => p.evaluate(() => innerHeight)).toBe(height)
  }
  await resize(560)
  expect(await media.boundingBox()).toMatchObject({ y: 57, height: 74 })
  expect((await buttons.nth(1).boundingBox())!.y).toBe(133)
  await resize(507)
  await expect(media.locator('span')).toHaveCSS('height', '17px')
  await resize(506)
  await expect(p.locator('.rail-compact')).toHaveCount(1)
  await expect(media.locator('span')).toHaveCSS('height', '0px')
  expect(await media.boundingBox()).toMatchObject({ y: 57, height: 65 })
  await resize(440)
  const short = (await media.boundingBox())!
  expect(short).toMatchObject({ y: 57, width: 97, height: 54 })
  expect((await buttons.nth(1).boundingBox())!.y).toBe(113)
  expect((await media.locator('svg').boundingBox())!.y - short.y).toBeCloseTo(13, 1)
  await media.hover()
  await expect(p.getByRole('tooltip')).toHaveText('Media')
  await d.snap(info.outputPath('rail-short.png'))
  await p.mouse.move(230, 220)
  await resize(420)
  expect((await media.boundingBox())!.y).toBe(57)
  await resize(760)
  expect((await media.boundingBox())!.y).toBe(85)
  await win.dispose()
  await expect(media.locator('span')).toHaveCSS('height', '17px')
  const large = await buttons.evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().y))
  expect(large[1] - large[0]).toBe(100)
  await p.keyboard.press('Escape')
  await expect(rail).toHaveCount(0)
})

test('Downloads message moves with the window center and rises in one piece', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const rail = p.locator('.library-rail')
  await rail.getByRole('button', { name: 'Easels', exact: true }).click()
  await rail.getByRole('button', { name: 'Downloads', exact: true }).click()
  const empty = p.locator('.library-downloads .empty-library')
  await d.snap(info.outputPath('downloads-empty.png'))
  if (process.platform === 'darwin') {
    await expect(p.locator('[data-system-symbol="librarySearch"]')).toHaveCount(1)
    await expect(p.locator('[data-system-symbol="emptyDownloads"]')).toHaveCount(1)
  }
  const glyph = empty.locator('.library-empty-glyph')
  expect(await glyph.boundingBox()).toMatchObject({ height: 48, y: 285 })
  expect(await empty.locator('strong').boundingBox()).toMatchObject({ y: 349, height: 18 })
  expect(await empty.locator('p').boundingBox()).toMatchObject({ y: 376, height: 34 })
  const first = (await glyph.boundingBox())!
  await empty.evaluate((node) => {
    const [rise, fade] = node.getAnimations()
    for (const a of [rise, fade]) {
      a.pause()
      a.currentTime = 100
    }
  })
  expect((await glyph.boundingBox())!.y - first.y).toBeCloseTo(5, 0)
  await empty.evaluate((node) =>
    node.getAnimations().forEach((a) => {
      a.currentTime = 220
    }),
  )
  expect((await glyph.boundingBox())!.y - first.y).toBeCloseTo(-1.4, 1)
  await empty.evaluate((node) => node.getAnimations().forEach((a) => a.finish()))
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(1024, 734))
  await win.dispose()
  await expect.poll(() => glyph.boundingBox()).toMatchObject({ y: 332 })
})

test('a Library Boost switches in place and keeps its switch and title aligned', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const editor = p.getByRole('dialog', { name: 'Boost Editor' })
  await editor.getByLabel('Done', { exact: true }).click()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.locator('.library-rail').getByRole('button', { name: 'Boosts' }).click()
  const row = p.locator('.boost-row')
  await row.hover()
  const check = row.getByRole('switch')
  await expect(check).toBeChecked()
  await d.snap(info.outputPath('library-boost-enabled.png'))
  expect(await row.boundingBox()).toMatchObject({ x: 120, y: 56, width: 288, height: 56 })
  expect(await row.locator('.archive-image').boundingBox()).toMatchObject({
    x: 126,
    y: 62,
    width: 44,
    height: 44,
  })
  expect(await check.boundingBox()).toMatchObject({ x: 362, y: 72, width: 36, height: 24 })
  const knob = check.locator('i')
  expect(await knob.boundingBox()).toMatchObject({ x: 377, y: 75, width: 18, height: 18 })
  await expect(knob).toHaveCSS('transition-duration', '0.15s')
  await expect(check).toHaveCSS('transition-duration', '0.15s')
  await check.click()
  await expect(check).not.toBeChecked()
  await d.snap(info.outputPath('library-boost-disabled.png'))
  expect(await knob.boundingBox()).toMatchObject({ x: 365, y: 75, width: 18, height: 18 })
  await check.click()
  await expect(check).toBeChecked()
})

test('blank Library header space delegates title-bar actions while search, filters and the rail stay interactive', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const grip = p.locator('.library-window-grip')
  const field = p.locator('.library-tools input')
  const filter = p.getByRole('button', { name: 'Filter', exact: true })
  await expect(grip).toHaveCSS('app-region', 'drag')
  await expect(grip).toHaveCSS('height', '46px')
  await expect(p.locator('.library-tools label')).toHaveCSS('app-region', 'no-drag')
  await expect(filter).toHaveCSS('app-region', 'no-drag')
  await expect.poll(async () => (await grip.boundingBox())?.x).toBe(0)
  const right = (await filter.boundingBox())!
  const left = (await field.boundingBox())!
  const rail = (await p.locator('.library-button').first().boundingBox())!
  if (process.platform === 'darwin') {
    const path = buildFixture(d)
    const points = [
      [102, 24],
      [left.x + 30, 6],
      [right.x - 2, 24],
      [left.x + 30, 24],
      [right.x + 20, 24],
      [rail.x + 20, rail.y + 30],
    ]
    const hits = () =>
      d.app.evaluate(
        (_electron, { path, points }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          return points.map(([x, y]) => req(path).titleHit(x, y))
        },
        { path, points },
      )
    await expect.poll(hits).toEqual([true, true, true, false, false, false])
  }
  await field.fill('one two')
  await field.dblclick({ position: { x: 8, y: 14 } })
  expect(
    await field.evaluate((el: HTMLInputElement) =>
      el.value.slice(el.selectionStart!, el.selectionEnd!).trim(),
    ),
  ).toBe('one')
  await filter.click()
  await expect(p.locator('.library-filters')).toHaveCSS('app-region', 'no-drag')
  await p.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(field).toHaveValue('one two')
})

test('The last Library page belongs to this Mac, with independent regular windows and separate private choices', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const tile = (p: typeof main, name: string) =>
    p.locator('.library-rail').getByRole('button', { name, exact: true })
  const open = (p: typeof main) => p.getByRole('button', { name: 'Library', exact: true }).click()
  const initial = (p: typeof main) =>
    p.evaluate(async () => (await window.arc.request('bootstrap', undefined)).initialLibrary ?? null)
  const extra = async (mode: 'browser' | 'incognito' | 'blank') => {
    const next = d.app.waitForEvent('window')
    await main.evaluate((mode) => window.arc.request('openWindow', { mode }), mode)
    const page = await next
    await expect(page.locator('.app')).toBeVisible()
    if (await page.locator('.command').isVisible()) await page.keyboard.press('Escape')
    return page
  }
  await open(main)
  await tile(main, 'Spaces').click()
  await expect.poll(() => initial(main)).toBe('spaces')
  await main.keyboard.press('Escape')
  const browser = await extra('browser')
  await open(browser)
  await expect(tile(browser, 'Spaces')).toHaveAttribute('aria-pressed', 'true')
  await tile(browser, 'Boosts').click()
  await expect.poll(() => initial(browser)).toBe('boosts')
  for (const mode of ['incognito', 'blank'] as const) {
    const other = await extra(mode)
    await expect.poll(() => initial(other)).toBeNull()
    await open(other)
    await expect(tile(other, 'Media')).toHaveAttribute('aria-pressed', 'true')
    await tile(other, 'Easels').click()
    await other.evaluate(() => window.arc.request('rememberLibrary', 'downloads'))
    expect(await initial(main)).toBe('boosts')
    await other.close()
  }
  await main.evaluate(() => window.arc.request('rememberLibrary', 'history' as 'downloads'))
  expect(await initial(main)).toBe('boosts')
  await main.bringToFront()
  await open(main)
  await expect(tile(main, 'Spaces')).toHaveAttribute('aria-pressed', 'true')
})
test('Library redraws the arrow, brush and Archive slot and settles in place with Reduce Motion', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const rail = p.locator('.library-rail')
  const brush = rail.getByRole('button', { name: 'Boosts', exact: true })
  const archive = rail.getByRole('button', { name: 'Archived Tabs', exact: true })
  const hair = brush.locator('[data-piece="hair"] path').first()
  const resting = await hair.getAttribute('d')
  const slot = archive.locator('[data-piece="slot"]')
  const height = () => slot.evaluate((el) => (el as SVGGraphicsElement).getBBox().height)
  const freeze = async (button: typeof brush, frame: number) => {
    await button.evaluate((el, frame) => {
      const observer = new MutationObserver(() => {
        const [motion] = el.querySelector('svg')!.getAnimations()
        if (!motion) return
        motion.pause()
        motion.currentTime = ((frame - 1) * 1000) / 60
        observer.disconnect()
      })
      observer.observe(el, { attributes: true, attributeFilter: ['aria-pressed'] })
    }, frame)
    await button.click()
  }
  expect(await height()).toBe(0)
  // The inactive button has transparent paper. The band still needs
  // a real opening rather than a light swatch over a solid shape.
  const band = brush.locator('[data-piece="brush"] path[fill-rule="evenodd"]')
  expect(
    await band.evaluate((el) =>
      [0, 15].map((y) => (el as SVGGeometryElement).isPointInFill(new DOMPoint(24, y))),
    ),
  ).toEqual([false, true])
  const downloads = rail.getByRole('button', { name: 'Downloads', exact: true })
  const width = () =>
    downloads.locator('[data-piece="tip"]').evaluate((el) => (el as SVGGraphicsElement).getBBox().width)
  expect(await width()).toBeCloseTo(31.62, 2)
  await freeze(downloads, 11)
  await expect.poll(width).toBeCloseTo(29.12, 2)
  await freeze(brush, 27)
  expect(await width()).toBeCloseTo(31.62, 2)
  await expect(hair).not.toHaveAttribute('d', resting!)
  await freeze(archive, 11)
  await expect(hair).toHaveAttribute('d', resting!)
  await expect.poll(height).toBeCloseTo(2.562, 2)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(height).toBe(0)
  await expect(archive.locator('[data-piece="lid"]')).not.toHaveAttribute('transform', /rotate/)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await freeze(brush, 29)
  await expect(hair).not.toHaveAttribute('d', resting!)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(hair).toHaveAttribute('d', resting!)
  expect(
    await rail.evaluate(
      (el) => el.querySelectorAll('.rail-icon [transform*="scale("][data-piece]').length,
    ),
  ).toBe(0)
})
