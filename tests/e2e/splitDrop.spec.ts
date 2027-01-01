import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { combine, createWorkspace, makeFolder, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, primary, type Desktop } from './browser'
import type { Locator } from 'playwright'

async function two(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="Morning note"')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest('document.querySelector("input").value="Evening note"')
  const row = (name: string) => d.page.locator('.side-row.tab').filter({ hasText: name })
  return { first: row('Hotel de Russie'), second: row('Italian Gardens') }
}
async function lift(d: Desktop, row: Locator) {
  const p = d.page
  // A just-pinned row can still be travelling up from Today. Hover
  // waits for the row to settle before computing the lift coordinates.
  await row.hover({ position: { x: 44, y: 18 } })
  const box = (await row.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(box.x + 52, box.y + 18)
  await expect(p.locator('.drag-preview')).toBeVisible()
  return box
}

test('the original row size follows the pointer and holding in the center offers either split half', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first, second } = await two(d)
  await second.evaluate((el) => {
    // The dwell timer starts while handling the move, before React
    // paints drop-hold. Rendering that first frame can take a full tick.
    const timings: Record<string, number> = {}
    function enter() {
      if (el.classList.contains('drop-before')) {
        timings.entered = performance.now()
        window.removeEventListener('pointermove', enter, true)
      }
    }
    window.addEventListener('pointermove', enter, true)
    const observer = new MutationObserver(() => {
      for (const name of ['drop-hold', 'drop-right']) {
        if (el.classList.contains(name) && !timings[name]) timings[name] = performance.now()
      }
      if (timings['drop-hold'] && timings['drop-right']) {
        el.setAttribute('data-time', String(timings['drop-right'] - timings.entered))
        observer.disconnect()
      }
    })
    observer.observe(el, { attributes: true, attributeFilter: ['class'] })
  })
  const original = await lift(d, first)
  const dest = (await second.boundingBox())!
  await p.mouse.move(dest.x + 160, dest.y + 2)
  await expect(second).toHaveClass(/drop-before/)
  await p.mouse.move(dest.x + 160, dest.y + 18)
  await expect(second).toHaveClass(/drop-right/)
  const delay = Number(await second.getAttribute('data-time'))
  expect(delay).toBeGreaterThan(170)
  expect(delay).toBeLessThan(700)
  const card = p.locator('.drag-preview')
  expect(await card.boundingBox()).toMatchObject({ width: original.width, height: original.height })
  await expect(p.locator('.split-preview')).toHaveCount(0)
  const detail = (row: Locator) =>
    row.evaluate((el) => {
      const title = el.querySelector('.row-title')!
      const label = title.querySelector('small')!
      const line = el.querySelector('.developer-outline rect:last-child')!
      return [
        getComputedStyle(title).font,
        getComputedStyle(title).letterSpacing,
        label.textContent,
        getComputedStyle(label).font,
        getComputedStyle(label).opacity,
        line.getAttribute('pathLength'),
        line.getAttribute('stroke-dashoffset'),
      ]
    })
  await expect(first.locator('.developer-outline')).toHaveCount(1)
  await expect(second.locator('.developer-outline')).toHaveCount(0)
  await expect(card.locator('.developer-outline')).toHaveCount(1)
  const held = await detail(card)
  expect(held).toEqual(await detail(first))
  expect(held.slice(-2)).toEqual(['80', '1'])
  await d.snap(info.outputPath('half-row.png'))
  await p.mouse.move(dest.x + 61, dest.y + 18)
  await expect(second).toHaveClass(/drop-left/)
  await p.evaluate(() => {
    const moved = new MutationObserver(() => {
      const row = document.querySelector('.split-tab')
      if (!row) return
      moved.disconnect()
      const fades = Array.from(
        document.querySelectorAll<HTMLElement>('.leaving-labels [data-label]'),
        (node) => node.dataset.label,
      )
      const effects = [...row.querySelectorAll('.pane-chip')].map(
        (node) =>
          node
            .getAnimations()
            .find((a) => a.id === 'sidebar-row-motion')
            ?.effect?.getTiming().duration,
      )
      row.setAttribute(
        'data-on-merge',
        JSON.stringify({
          fades,
          effects,
          delays: [...row.querySelectorAll('.pane-chip')].map(
            (n) =>
              n
                .getAnimations()
                .find((a) => a.id === 'sidebar-row-motion')
                ?.effect?.getTiming().delay,
          ),
          released: document.querySelectorAll('.released-split .side-row').length,
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        }),
      )
    })
    moved.observe(document.body, { childList: true, subtree: true })
  })
  await p.mouse.up()
  const combined = p.locator('.split-tab')
  await expect(combined).toHaveCount(1)
  await expect(combined).toHaveAttribute('data-on-merge', /effects/)
  const observed = JSON.parse((await combined.getAttribute('data-on-merge'))!)
  expect(observed.fades).toEqual([])
  expect(observed.released).toBe(observed.reduced ? 0 : 2)
  expect(observed.delays).toEqual(observed.reduced ? [null, null] : [(13 * 1000) / 60, (13 * 1000) / 60])
  expect(observed.effects).toEqual(observed.reduced ? [null, null] : [1000 / 15, 1000 / 15])
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Morning note')
  const data = await d.snapshot(),
    split = data.items[data.spaces[0].activeId!]
  if (split.kind !== 'tab') throw Error('Missing split')
  expect(split.pages.map((page) => page.title)).toEqual(['Hotel de Russie', 'Italian Gardens'])
})

test('dragging outside the sidebar carves a live region, holds rather than flipping at corners and cancels cleanly', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  const card = p.locator('.split-preview')
  await lift(d, first)
  await p.mouse.move(249, 270)
  await expect(card).toHaveCount(0)
  await p.mouse.move(292, 294)
  await expect(card).toHaveClass(/horizontal/)
  await expect.poll(() => card.boundingBox()).toMatchObject({ x: 228, y: 10, width: 388, height: 620 })
  await expect
    .poll(() => p.locator('.page-frame.visible').boundingBox())
    .toMatchObject({ x: 626, width: 388 })
  await expect
    .poll(() => p.locator('.drag-preview.split').boundingBox(), { timeout: 2000 })
    .toMatchObject({ width: 155, height: 250 })
  await expect(p.locator('.drag-preview.split .developer-outline')).toHaveCount(0)
  await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(card).toHaveCSS('box-shadow', /0px 0px 0px 2px inset/)
  if (process.env.ARC_DETAIL_SAMPLES) await p.screenshot({ path: info.outputPath('insert-detail.png') })
  await d.snap(info.outputPath('make-room.png'))
  await p.mouse.move(513, 35)
  await expect(card).toHaveClass(/horizontal/)
  await p.mouse.move(704, 37)
  await expect(card).toHaveClass(/vertical/)
  await expect.poll(() => card.boundingBox()).toMatchObject({ x: 228, y: 10, width: 786, height: 305 })
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect
    .poll(() => p.locator('.page-frame.visible').boundingBox())
    .toMatchObject({ width: 786, height: 620 })
  await d.ready('Italian Gardens')
  await lift(d, first)
  await p.mouse.move(604, 602)
  await p.mouse.up()
  await expect(p.locator('.split-divider.vertical')).toHaveCount(1)
  await d.ready('Hotel de Russie')
})

test('an interior insertion keeps the split direction, exchanging a center pane preserves live drafts', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  await lift(d, first)
  await p.mouse.move(895, 346)
  await p.mouse.up()
  await expect(p.locator('.split-divider.horizontal')).toHaveCount(1)
  const split = p.locator('.side-row.split-tab')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest('document.querySelector("input").value="New note"')
  const third = p.locator('.side-row.tab').filter({ hasText: 'Around Rome' })
  await split.locator('.pane-chip').first().click()
  await d.ready('Italian Gardens')
  await lift(d, third)
  await p.mouse.move(385, 370)
  const mark = p.locator('.split-preview')
  await expect(mark).toHaveClass(/replace/)
  await expect(mark).toHaveCSS('box-shadow', /0px 0px 0px 3px inset/)
  await p.mouse.up()
  await d.ready('Around Rome')
  expect(await d.guest('document.querySelector("input").value')).toBe('New note')
  await expect(split).toContainText('Around Rome')
  const displaced = p.locator('.side-row.tab:not(.split-tab)').filter({ hasText: 'Italian Gardens' })
  await displaced.click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Evening note')
  // The previously selected split is the target when the selected row is dragged.
  await lift(d, displaced)
  await p.mouse.move(621, 300)
  await expect(mark).toHaveClass(/insert horizontal/)
  await expect(p.locator('.split-divider.offered')).toHaveCount(2)
  await d.snap(info.outputPath('insert-pane.png'))
  await p.mouse.up()
  await expect(p.locator('.page-frame.visible')).toHaveCount(3)
  await expect(p.locator('.split-divider.horizontal')).toHaveCount(2)
  await d.ready('Italian Gardens')
  const data = await d.snapshot(),
    tab = data.items[data.spaces[0].activeId!]
  if (tab.kind !== 'tab') throw Error('Missing split')
  expect(tab.pages.map((page) => page.title)).toEqual([
    'Around Rome',
    'Italian Gardens',
    'Hotel de Russie',
  ])
  expect(data.archive).toHaveLength(0)
})

test('picking up a Today tab selects it, dropping onto a closed folder inserts first and only peeks the selected child', async ({
  desktop: d,
}, info) => {
  const { first } = await two(d)
  const p = d.page
  const folder = p.locator('.side-row.folder').filter({ hasText: 'Arc Basics' })
  const original = (await first.getAttribute('data-item'))!
  const target = (await folder.getAttribute('data-item'))!
  const frame = (await folder.boundingBox())!
  await lift(d, first)
  await d.ready('Hotel de Russie')
  await p.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
  await expect(folder).toHaveClass(/drop-into/)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await p.mouse.up()
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await expect(first).toHaveClass(/current/)
  await expect(p.locator('.pinned .side-row.tab')).toHaveCount(2)
  await expect(p.locator('.toast').filter({ hasText: 'Pinned' })).toHaveCount(0)
  const data = await d.snapshot()
  const parent = data.items[target]
  if (parent.kind !== 'folder') throw Error('Missing folder')
  expect(parent.open).toBe(false)
  expect(parent.children[0]).toBe(original)
  expect(parent.children.length).toBeGreaterThan(1)
  expect(await d.guest('document.querySelector("input").value')).toBe('Morning note')
  await d.snap(info.outputPath('folder-drop.png'))
  await p.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await expect(first).toHaveCount(0)
  await folder.click()
  await expect(first).toHaveCount(1)
})

for (const dest of ['pinned', 'today'] as const) {
  test(
    'a sidebar split moves the dragged tab into the ' + dest + ' row, with both documents intact',
    async ({ desktop: d }, info) => {
      const p = d.page
      const { first, second } = await two(d)
      await d.guestKey('D', [primary])
      await expect(p.locator('.pinned .side-row.current')).toContainText('Italian Gardens')
      const pin = dest === 'pinned'
      const [source, target] = pin ? [first, second] : [second, first]
      const before = await d.snapshot()
      const sourceId = (await source.getAttribute('data-item'))!
      const targetId = (await target.getAttribute('data-item'))!
      const dragged = before.items[sourceId]
      if (dragged.kind !== 'tab') throw Error('Expected tab')
      await lift(d, source)
      const box = (await target.boundingBox())!
      await p.mouse.move(box.x + (pin ? 49 : box.width - 49), box.y + 18)
      await expect(target).toHaveClass(pin ? /drop-left/ : /drop-right/)
      await p.mouse.up()
      const split = p.locator('.' + dest + ' .split-tab.current')
      await expect(split).toHaveCount(1)
      await expect(split).toHaveAttribute('data-item', targetId)
      await expect(p.locator('.page-frame.visible')).toHaveCount(2)
      await expect(split.locator('.pane-chip.active')).toHaveAttribute('data-page', dragged.activePage)
      const after = await d.snapshot()
      const row = after.items[targetId]
      if (row.kind !== 'tab') throw Error('Missing split')
      expect(row.pages.map((page) => page.title)).toEqual(['Hotel de Russie', 'Italian Gardens'])
      expect(row.pages.every((page) => !!page.home === pin)).toBe(true)
      expect(after.items[sourceId]).toBeUndefined()
      expect(after.spaces[0][dest]).toEqual(before.spaces[0][dest])
      expect(after.archive).toEqual(before.archive)
      await d.snap(info.outputPath('split-in-' + dest + '.png'))
      for (const [i, title, note] of [
        [0, 'Hotel de Russie', 'Morning note'],
        [1, 'Italian Gardens', 'Evening note'],
      ] as const) {
        await split.locator('.pane-chip').nth(i).click()
        await d.ready(title)
        expect(await d.guest('document.querySelector("input").value')).toBe(note)
      }
    },
  )
}

test('holding Option on a half-row drop makes a copy and leaves the dragged pin live', async ({
  desktop: d,
}) => {
  const p = d.page
  const { first, second } = await two(d)
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toContainText('Italian Gardens')
  const before = await d.snapshot()
  await lift(d, second)
  const box = (await first.boundingBox())!
  await p.mouse.move(box.x + 158, box.y + 18)
  await expect(first).toHaveClass(/drop-right/)
  await p.keyboard.down('Alt')
  await p.mouse.up()
  await p.keyboard.up('Alt')
  await expect(p.locator('.today .split-tab.current')).toHaveCount(1)
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  expect((await d.snapshot()).spaces[0].pinned).toEqual(before.spaces[0].pinned)
  await p.locator('.pinned .side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Evening note')
})

async function narrowRows(d: Desktop, overflow = false) {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.sidebarWidth = 188
  space.theme = { ...emptyTheme, appearance: 'dark', colors: ['#485059'], intensity: 1 }
  if (overflow) {
    for (let i = 0; i < 20; i++)
      openTab(
        data,
        d.url + 'notes/' + i,
        { spaceId: space.id, zone: 'pinned' },
        'Notes ' + i,
        false,
      ).sleeping = true
    openTab(
      data,
      d.url + 'elsewhere',
      { spaceId: space.id, zone: 'today' },
      'Around Rome',
      false,
    ).sleeping = true
  }
  const dest = openTab(
    data,
    d.url + (overflow ? 'split-title' : 'next'),
    { spaceId: space.id, zone: 'today' },
    overflow ? 'Cra - Free, open-source' : 'Italian Gardens',
  )
  const src = openTab(data, d.url, { spaceId: space.id, zone: 'today' }, 'Hotel de Russie')
  if (overflow) dest.sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch('.', undefined, { scrollers: 'WhenScrolling' })
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: overflow ? 'no-preference' : 'reduce' })
  if (overflow) await d.guest("document.title='Wikipedia'")
  const rail = p.locator('.sidebar')
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== 188) {
    const start = (await grip.boundingBox())!
    const x = start.x + start.width / 2
    await p.mouse.move(x, 185)
    await p.mouse.down()
    await p.mouse.move(x + 188 - width, 185, { steps: 4 })
    await p.mouse.up()
  }
  await expect(rail).toHaveCSS('width', '188px')
  const row = (id: string) => rail.locator('[data-item="' + id + '"]')
  return { p, target: row(dest.id), source: row(src.id), rail }
}

test('a dark two-pane row reserves the same icon, label and close slots at 188 points with Reduce Motion', async ({
  desktop: d,
}, info) => {
  const { p, source, target } = await narrowRows(d)
  const original = await lift(d, source)
  expect(original.width).toBe(172)
  const before = (await target.boundingBox())!
  await p.mouse.move(before.x + 130, before.y + 18)
  await expect(target).toHaveClass(/drop-right/)
  const size = await target.evaluate((node) => [
    getComputedStyle(node, '::after').width,
    getComputedStyle(node, '::after').height,
  ])
  expect(size).toEqual(['80px', '36px'])
  await d.snap(info.outputPath('split-188-held.png'))
  await p.mouse.up()
  await expect(target).toHaveClass(/split-tab/)
  await expect(source).toHaveCount(0)
  await target.hover({ position: { x: 120, y: 18 } })
  await expect(target.locator('.pane-archive:visible')).toHaveCount(2)
  const chips = target.locator('.pane-chip')
  const positions = () =>
    chips.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect()
        const label = node.querySelector('.truncate')!.getBoundingClientRect()
        const close = node.querySelector('.pane-archive')!.getBoundingClientRect()
        return [
          rect.width,
          rect.height,
          label.left - rect.left,
          close.width ? rect.right - close.right : null,
        ]
      }),
    )
  expect(await positions()).toEqual([
    [80, 28, 34, 2],
    [80, 28, 34, 2],
  ])
  expect(
    await chips.evaluateAll((nodes) =>
      nodes.flatMap((node) => node.getAnimations().map((anim) => anim.id)),
    ),
  ).not.toContain('sidebar-row-motion')
  await d.snap(info.outputPath('split-188-hover.png'))
  await p.mouse.move(640, 318)
  await expect(target.locator('.pane-archive:visible')).toHaveCount(0)
  expect(await positions()).toEqual([
    [80, 28, 34, null],
    [80, 28, 34, null],
  ])
  await d.snap(info.outputPath('split-188.png'))
})

test('a sidebar split leaves the bottom row anchored throughout release and clears the proposal on input', async ({
  desktop: d,
}, info) => {
  const { p, source, target, rail } = await narrowRows(d, true)
  const view = rail.locator('.space-scroll')
  await view.evaluate((box) => {
    box.scrollTop = box.scrollHeight
  })
  await expect.poll(() => view.evaluate((box) => box.scrollTop)).toBeGreaterThan(300)
  const end = rail.locator('.today .side-row.tab').last()
  const original = (await end.boundingBox())!
  const start = (await source.boundingBox())!
  const dest = (await target.boundingBox())!
  // Match the lift and held pointer in the 2x recording.
  await p.mouse.move(start.x + 100, start.y + 17)
  await p.mouse.down()
  await p.mouse.move(dest.x + 134, dest.y + 2)
  await expect(target).toHaveClass(/drop-before/)
  expect(
    await target.evaluate((row) => {
      const line = getComputedStyle(row, '::after')
      return [line.top, line.height, line.opacity, line.pointerEvents]
    }),
  ).toEqual(['-6px', '8px', '0.83', 'none'])
  await d.snap(info.outputPath('split-188-insertion.png'))
  await p.mouse.move(dest.x + 134, dest.y + 15)
  await expect(target).toHaveClass(/drop-right/)
  await d.snap(info.outputPath('split-188-preview.png'))
  const heldTitle = await target.locator('.row-title').boundingBox()
  await view.evaluate((box) => {
    const seen = new MutationObserver(() => {
      if (!box.querySelector('.split-tab')) return
      box.setAttribute(
        'data-on-release',
        String(box.parentNode!.querySelectorAll('.released-split .side-row').length),
      )
      seen.disconnect()
      for (const a of document.getAnimations()) {
        if (a.id === 'sidebar-row-motion') {
          a.pause()
          a.currentTime = 100
        }
      }
    })
    seen.observe(box, { subtree: true, childList: true })
  })
  await p.mouse.up()
  await expect(target).toHaveClass(/split-tab/)
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(view).toHaveAttribute('data-on-release', '2')
  const mask = rail.locator('.released-split')
  await expect(mask.locator('.side-row')).toHaveCount(2)
  await expect(mask.locator('[id],[role],[data-item]')).toHaveCount(0)
  await expect(mask).toHaveAttribute('inert', '')
  await expect(mask.locator('.drop-right')).toHaveCount(1)
  await expect(target).toHaveCSS('opacity', '0')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  await d.snap(info.outputPath('split-188-release.png'))
  expect(await mask.locator('.drop-right .row-title').boundingBox()).toEqual(heldTitle)
  expect((await end.boundingBox())!.y).toBeCloseTo(original.y, 0)
  expect((await mask.locator('.drop-right').boundingBox())!.y).toBeCloseTo(dest.y, 0)
  await p.mouse.wheel(0, 1)
  await expect(mask.locator('.side-row')).toHaveCount(0)
  await expect(target).toHaveCSS('opacity', '1')
  expect((await end.boundingBox())!.y).toBeCloseTo(original.y, 0)
  const labels = target.locator('.pane-chip .truncate')
  await expect(labels).toHaveText(['Cra - Free, open-source', 'Wikipedia'])
  // With 19 points for each label, both initial letters need to give
  // way to the ellipsis. Keep the full title for VoiceOver and tooltips.
  const slots = () =>
    labels.evaluateAll((nodes) =>
      nodes.map((el) => [el.getBoundingClientRect().width, getComputedStyle(el, '::before').display]),
    )
  expect(await slots()).toEqual([
    [19, 'inline-block'],
    [19, 'inline-block'],
  ])
  await d.snap(info.outputPath('split-188-joined.png'))
  // Always-visible scrollers reserve another eight points on an overflowing
  // sidebar. Both chips shrink equally, with no change in vertical placement.
  const owner = await d.app.browserWindow(p)
  await owner.evaluate((win) =>
    win.webContents.send('arc:notice:appearance', {
      dark: true,
      systemDark: true,
      legacyScrollers: true,
    }),
  )
  await owner.dispose()
  await expect.poll(slots).toEqual([
    [15, 'inline-block'],
    [15, 'inline-block'],
  ])
  expect((await end.boundingBox())!.y).toBeCloseTo(original.y, 0)
  await expect(labels).toHaveText(['Cra - Free, open-source', 'Wikipedia'])
  await d.snap(info.outputPath('split-188-joined-always.png'))
})

test('split previews use the indented width of a nested pin on both sides of the 12-point gutter', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const spaceId = data.spaces[0].id
  const pin = { zone: 'pinned' as const, spaceId }
  const chapter = makeFolder(data, pin, 'Local guides')!
  const walks = makeFolder(data, { ...pin, folderId: chapter }, 'Short walks')!
  const dest = openTab(data, d.url + 'next', { ...pin, folderId: walks }, 'Italian Gardens', false)
  const src = openTab(data, d.url, { spaceId, zone: 'today' }, 'Hotel de Russie')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const target = p.locator('[data-item="' + dest.id + '"]')
  const source = p.locator('[data-item="' + src.id + '"]')
  await lift(d, source)
  const frame = (await target.boundingBox())!
  expect(frame.x).toBe(40)
  const half = (frame.width - 12) / 2
  for (const left of [false, true]) {
    const side = left ? 'left' : 'right'
    await p.mouse.move(frame.x + frame.width * (left ? 0.25 : 0.75), frame.y + 17)
    await expect(target).toHaveClass(new RegExp('drop-' + side))
    const result = await target.evaluate((el) => {
      const row = el.getBoundingClientRect()
      const icon = el.querySelector('.row-icon')!.getBoundingClientRect()
      const title = el.querySelector('.row-title')!.getBoundingClientRect()
      const blank = getComputedStyle(el, '::after')
      return {
        box: [parseFloat(blank.left), parseFloat(blank.width)],
        icon: icon.left - row.left,
        label: title.left - row.left,
        end: title.right - row.left,
      }
    })
    expect(result.box).toEqual([left ? 0 : half + 12, half])
    expect(result.icon).toBe((left ? half + 12 : 0) + 8)
    expect(result.label).toBe((left ? half + 12 : 0) + 36)
    expect(result.end).toBeLessThanOrEqual(left ? frame.width : half)
    await d.snap(info.outputPath('nested-split-' + side + '.png'))
  }
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(p.locator('.released-split .side-row')).toHaveCount(0)
  await expect(source).toBeVisible()
  await expect(target).toBeVisible()
})

// Freeze only live split previews. The page and the sidebar keep receiving
// normal pointer input, and the renderer can advance a real transition.
async function holdPreviews(d: Desktop) {
  await d.page.emulateMedia({ reducedMotion: 'no-preference' })
  await d.page.evaluate(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, timing) {
      const effect = animate.call(this, frames, timing)
      if (effect.id === 'split-preview') {
        effect.pause()
        effect.currentTime = 0
      }
      return effect
    }
  })
}
async function previewAt(d: Desktop, time: number) {
  return d.page.evaluate((time) => {
    const animations = document.getAnimations().filter((a) => a.id === 'split-preview')
    for (const animation of animations) animation.currentTime = time
    const rectangles = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return { x, y, width, height }
        })
        .sort((a, b) => a.x - b.x || a.y - b.y)
    return {
      durations: animations.map((a) => a.effect!.getTiming().duration),
      frames: rectangles('.page-frame.visible'),
      slots: rectangles('.split-preview'),
      handles: rectangles('.split-divider'),
    }
  }, time)
}

test('pane edges and the empty card travel together, including a change of axis mid-drag', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  await holdPreviews(d)
  await lift(d, first)
  await p.mouse.move(292, 294)
  await expect(p.locator('.split-preview.insert')).toHaveCount(1)
  const initial = await previewAt(d, 0)
  expect(initial.durations).toEqual([200, 200, 200])
  expect(initial.frames).toEqual([{ x: 228, y: 10, width: 786, height: 620 }])
  const middle = await previewAt(d, 100)
  const [pane] = middle.frames
  expect(pane.x).toBeCloseTo(228 + 398 * 0.68464, 0)
  expect(pane.x + pane.width).toBeCloseTo(1014, 1)
  expect(middle.slots[0].x).toBe(228)
  expect(middle.slots[0].x + middle.slots[0].width + 10).toBeCloseTo(pane.x, 1)
  expect(middle.handles[0].x + 10).toBeCloseTo(pane.x, 1)
  await p.mouse.move(704, 37)
  await expect(p.locator('.split-preview.vertical')).toHaveCount(1)
  const turn = await previewAt(d, 0)
  expect(turn.frames).toEqual(middle.frames)
  const dropping = await previewAt(d, 100)
  expect(dropping.frames[0].x).toBeLessThan(pane.x)
  expect(dropping.frames[0].y).toBeCloseTo(10 + 315 * 0.68464, 0)
  expect(dropping.frames[0].y + dropping.frames[0].height).toBeCloseTo(630, 1)
  expect(dropping.slots[0].y + dropping.slots[0].height + 10).toBeCloseTo(dropping.frames[0].y, 1)
  expect(dropping.handles[0].y + 10).toBeCloseTo(dropping.frames[0].y, 1)
  await d.snap(info.outputPath('preview-turn.png'))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => (await previewAt(d, 100)).durations).toEqual([])
  expect((await previewAt(d, 100)).frames).toEqual([{ x: 228, y: 325, width: 786, height: 305 }])
  await p.mouse.move(965, 480)
  await expect(p.locator('.split-preview.horizontal')).toHaveCount(1)
  expect((await previewAt(d, 0)).durations).toEqual([])
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Evening note')
})

test('inserting between two live pages reflows both and reverses from the visible seam', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  await lift(d, first)
  await p.mouse.move(895, 346)
  await p.mouse.up()
  await expect(p.locator('.split-divider.horizontal')).toHaveCount(1)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const third = p.locator('.side-row.tab').filter({ hasText: 'Around Rome' })
  const split = p.locator('.side-row.split-tab')
  await split.locator('.pane-chip').first().click()
  await d.ready('Italian Gardens')
  await holdPreviews(d)
  await lift(d, third)
  await p.mouse.move(621, 300)
  await expect(p.locator('.split-preview.insert')).toHaveCount(1)
  const initial = await previewAt(d, 0)
  expect(initial.frames.map((f) => f.width)).toEqual([388, 388])
  expect(initial.durations).toEqual([200, 200, 200, 200, 200])
  for (const time of [24, 66, 100, 144, 177]) {
    const {
      frames: [a, b],
      slots: [gap],
      handles: [first, last],
    } = await previewAt(d, time)
    expect(a.x).toBe(228)
    expect(a.x + a.width).toBeCloseTo(first.x, 1)
    expect(gap.x).toBeCloseTo(first.x + 10, 1)
    expect(gap.x + gap.width).toBeCloseTo(last.x, 1)
    expect(last.x + 10).toBeCloseTo(b.x, 1)
    expect(b.x + b.width).toBeCloseTo(1014, 1)
  }
  const moving = await previewAt(d, 110)
  const views = p.locator('.page-frame.visible.split webview')
  await expect(views).toHaveCount(2)
  const content = await views.evaluateAll((els) => els.map((el) => [el.clientWidth, el.clientHeight]))
  await expect
    .poll(() =>
      views.evaluateAll((els) =>
        Promise.all(
          els.map((el) => (el as Electron.WebviewTag).executeJavaScript('[innerWidth, innerHeight]')),
        ),
      ),
    )
    .toEqual(content)
  await d.snap(info.outputPath('preview-between.png'))
  await p.mouse.move(385, 370)
  await expect(p.locator('.split-preview.replace')).toHaveCount(1)
  const reversed = await previewAt(d, 0)
  expect(reversed.frames).toEqual(moving.frames)
  const returning = await previewAt(d, 80)
  expect(returning.frames[0].width).toBeGreaterThan(moving.frames[0].width)
  expect(returning.slots[0]).toEqual(returning.frames[0])
  await p.mouse.move(621, 300)
  await expect(p.locator('.split-preview.insert')).toHaveCount(1)
  const again = await previewAt(d, 0)
  expect(again.frames).toEqual(returning.frames)
  expect(again.slots[0].x).toBeCloseTo(again.frames[0].x + again.frames[0].width + 10, 1)
  expect(again.slots[0].x + again.slots[0].width).toBeCloseTo(again.frames[1].x - 10, 1)
  expect(again.handles[0].x).toBeCloseTo(again.frames[0].x + again.frames[0].width, 1)
  await p.mouse.up()
  await expect(p.locator('.page-frame.visible')).toHaveCount(3)
  expect((await previewAt(d, 0)).durations).toEqual([])
  await d.ready('Around Rome')
  await split.locator('.pane-chip').first().click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Evening note')
})

test('a dragged pair opens two slots with a shared gutter and keeps their documents through the drop', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  await lift(d, first)
  await p.mouse.move(895, 346)
  await p.mouse.up()
  await expect(p.locator('.split-divider.horizontal')).toHaveCount(1)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest('document.querySelector("input").value="Last note"')
  const split = p.locator('.side-row.split-tab')
  await holdPreviews(d)
  await lift(d, split)
  await p.mouse.move(320, 312)
  await expect(p.locator('.split-preview.insert')).toHaveCount(2)
  const initial = await previewAt(d, 0)
  expect(initial.frames).toEqual([{ x: 228, y: 10, width: 786, height: 620 }])
  for (const ms of [33, 78, 100, 141, 196]) {
    const {
      frames: [pane],
      slots: [a, b],
      handles: [s, t],
    } = await previewAt(d, ms)
    expect(a.x).toBe(228)
    expect(a.x + a.width).toBeCloseTo(s.x, 1)
    expect(s.x + 10).toBeCloseTo(b.x, 1)
    expect(b.x + b.width).toBeCloseTo(t.x, 1)
    expect(t.x + 10).toBeCloseTo(pane.x, 1)
    expect(pane.x + pane.width).toBeCloseTo(1014, 1)
  }
  await d.snap(info.outputPath('preview-pair.png'))
  await p.mouse.up()
  await expect(p.locator('.page-frame.visible')).toHaveCount(3)
  await expect(split.locator('.pane-chip')).toHaveCount(3)
  const notes = () =>
    p.locator('.page-frame.visible webview').evaluateAll(async (elements) => {
      const values = await Promise.all(
        elements.map((el) =>
          (el as Electron.WebviewTag).executeJavaScript('document.querySelector("input")?.value'),
        ),
      )
      return values.filter(Boolean).sort()
    })
  await expect.poll(notes).toEqual(['Evening note', 'Last note', 'Morning note'])
})

// Pause only the floating image. Both the pointer and the pane underneath
// it keep receiving real input, including a reversal halfway through.
test('the split drag card stretches the row around the grab point and reverses in place', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const { first } = await two(d)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const start = await lift(d, first)
  await p.evaluate(() => {
    document.addEventListener(
      'transitionrun',
      (e) => {
        const el = e.target as HTMLElement
        if (!el.closest('.drag-lift')) return
        for (const effect of el.getAnimations())
          if (effect instanceof CSSTransition) {
            effect.pause()
            effect.currentTime = 0
          }
      },
      true,
    )
  })
  const card = p.locator('.drag-preview.split')
  const liftBox = p.locator('.drag-lift')
  await p.mouse.move(350, 430)
  await expect(card).toBeVisible()
  await expect
    .poll(() =>
      liftBox.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'paused').length,
      ),
    )
    .toBe(4)
  const frame = (ms: number) =>
    liftBox.evaluate((el, ms) => {
      const animations = el.getAnimations({ subtree: true })
      for (const a of animations) a.currentTime = ms
      const box = (key: string) => {
        const face = el.querySelector(key)!
        const { x, y, width, height } = face.getBoundingClientRect()
        return { x, y, width, height, opacity: Number(getComputedStyle(face).opacity) }
      }
      return {
        durations: animations.map((a) => a.effect!.getTiming().duration),
        row: box('.drag-image:not(.split)'),
        card: box('.split'),
      }
    }, ms)
  const from = await frame(0)
  expect(from.durations).toEqual([300, 300, 300, 300])
  expect(from.card.width).toBeCloseTo(start.width, 1)
  expect(from.card.height).toBeCloseTo(start.height, 1)
  const middle = await frame(150)
  for (const image of [middle.row, middle.card]) {
    expect(image.width).toBeCloseTo(start.width + (155 - start.width) * 0.68464, 1)
    expect(image.height).toBeCloseTo(36 + 214 * 0.68464, 1)
    expect(image.x + (44 * image.width) / start.width).toBeCloseTo(350, 1)
    expect(image.y + image.height / 2).toBeCloseTo(430, 1)
  }
  expect(middle.card.opacity).toBeCloseTo(0.9 * 0.68464, 2)
  expect(middle.row.opacity + middle.card.opacity).toBeCloseTo(0.9, 2)
  await d.snap(info.outputPath('drag-card-turn.png'))
  await p.mouse.move(401, 370)
  const moving = await frame(150)
  expect(moving.card.x - middle.card.x).toBeCloseTo(51, 1)
  expect(moving.card.y - middle.card.y).toBeCloseTo(-60, 1)
  await p.mouse.move(192, 314)
  await expect(p.locator('.drag-lift.over-pane')).toHaveCount(0)
  await expect
    .poll(() =>
      liftBox.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'paused').length,
      ),
    )
    .toBe(4)
  const reverse = await frame(0)
  expect(reverse.row.width).toBeCloseTo(middle.card.width, 1)
  expect(reverse.row.height).toBeCloseTo(middle.card.height, 1)
  expect(reverse.card.opacity).toBeCloseTo(middle.card.opacity, 2)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect
    .poll(() => p.locator('.drag-preview').boundingBox())
    .toMatchObject({ width: start.width, height: start.height })
  await p.mouse.move(684, 37)
  await expect.poll(() => card.boundingBox()).toMatchObject({ width: 250, height: 97 })
  expect(await liftBox.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(liftBox).toHaveCount(0)
})

for (const dark of [false, true]) {
  test(`a ${dark ? 'dark' : 'light'} split drag card preserves the title, icon spacing and pointer offset`, async ({
    desktop: d,
  }, info) => {
    const data = createWorkspace()
    data.onboarded = true
    data.settings.devLocalhost = false
    const appearance = dark ? 'dark' : 'light'
    data.settings.appearance = appearance
    const space = data.spaces[0]
    space.theme = { ...emptyTheme, appearance, colors: [dark ? '#423965' : '#e5e5e8'], intensity: 1 }
    const pos = { spaceId: space.id, zone: 'today' } as const
    const title = dark
      ? 'Issues · VictorKildahl/cra · GitHub'
      : 'Recipe Scale Conversion Calculator - Recipe Multiplier - Inch Calculator'
    const source = openTab(data, d.url + 'recipe', pos, title, false)
    source.name = title
    source.sleeping = true
    if (dark) {
      const b = openTab(data, d.url + 'next', pos, 'Italian Gardens')
      const a = openTab(data, d.url, pos, 'Hotel de Russie')
      expect(combine(data, a.id, b.id, 'horizontal', false, space.id)).toBeTruthy()
    } else openTab(data, d.url, pos, 'Hotel de Russie')
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    await d.launch()
    const p = d.page
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await expect(p.locator('.page-frame.visible')).toHaveCount(dark ? 2 : 1)
    const session = await p.context().newCDPSession(p)
    try {
      if (dark)
        await session.send('Emulation.setDeviceMetricsOverride', {
          mobile: false,
          width: 1638,
          height: 1098,
          deviceScaleFactor: 1,
        })
      const row = p.locator('.side-row.tab').filter({ hasText: title })
      const dx = dark ? 68 : 83,
        dy = dark ? 15 : 20
      await row.hover({ position: { x: dx, y: dy } })
      const start = (await row.boundingBox())!
      const bounds = (await p.locator('.panes').boundingBox())!
      expect(bounds).toMatchObject(dark ? { width: 1400, height: 1078 } : { width: 786, height: 620 })
      await p.mouse.down()
      await p.mouse.move(start.x + dx + 12, start.y + dy)
      const x = dark ? 240 : 350,
        y = dark ? 315 : 430
      await p.mouse.move(x, y)
      const card = p.locator('.drag-preview.split')
      await expect(card).toBeVisible()
      await expect(card).toHaveCSS('background-color', dark ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
      await expect(card).toHaveCSS('opacity', '0.9')
      const rect = (await card.boundingBox())!
      expect(rect.width).toBeCloseTo(dark ? 107 : 155, 3)
      expect(rect.height).toBeCloseTo(250, 3)
      expect(rect.x + (dx * rect.width) / start.width).toBeCloseTo(x, 1)
      expect(rect.y + (dy * rect.height) / start.height).toBeCloseTo(y, 1)
      const icon = (await card.locator('.row-icon').boundingBox())!
      const text = (await card.locator('.row-title').boundingBox())!
      expect(icon.width).toBeCloseTo(16, 3)
      expect(icon.height).toBeCloseTo(16, 3)
      expect(icon.x + 8).toBeCloseTo(rect.x + rect.width / 2, 1)
      expect(text.y - icon.y).toBeCloseTo(40, 1)
      expect(text.height / 16).toBeCloseTo(Math.round(text.height / 16), 3)
      expect(text.y + text.height + icon.y).toBeCloseTo(2 * rect.y + 250, 1)
      await expect(card.locator('.row-title')).toHaveText(title)
      const lines = await card.locator('.row-title').evaluate((label) => {
        const range = document.createRange()
        const text = label.firstChild!
        const lines = new Map<number, string>()
        for (let i = 0; i < text.textContent!.length; i++) {
          range.setStart(text, i)
          range.setEnd(text, i + 1)
          const { top } = range.getBoundingClientRect()
          lines.set(top, (lines.get(top) ?? '') + text.textContent![i])
        }
        return [...lines.values()].map((l) => l.trim()).filter(Boolean)
      })
      expect(lines).toEqual(
        dark
          ? ['Issues ·', 'VictorKildahl', '/cra · GitHub']
          : ['Recipe Scale', 'Conversion', 'Calculator - Recipe', 'Multiplier - Inch', 'Calculator'],
      )
      if (dark) {
        await p.mouse.move(485, 315)
        await p.mouse.move(788, 355)
        await expect(p.locator('.split-preview.replace')).toHaveCount(1)
        expect(await p.locator('.panes').boundingBox()).toMatchObject({ width: 1400, height: 1078 })
        const replaced = (await card.boundingBox())!
        expect(replaced.width).toBeCloseTo(107, 3)
        expect(replaced.height).toBeCloseTo(250, 3)
        await p.mouse.move(x, y)
        await expect(p.locator('.split-preview.replace')).toHaveCount(0)
        await expect.poll(() => card.boundingBox()).toEqual(rect)
      }
      // A clipped capture can restore the native window size on macOS.
      // Measure both targets at the emulated resolution before taking it.
      await p.screenshot({
        path: info.outputPath('drag-card-' + appearance + '.png'),
        clip: {
          x: Math.floor(rect.x) - 48,
          y: Math.floor(rect.y) - 48,
          width: Math.round(rect.width) + 97,
          height: 347,
        },
      })
      await p.keyboard.press('Escape')
      await p.mouse.up()
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  })
}

test('the Appearance switch blocks window-edge Split View drops while retaining live pages and sidebar moves', async ({
  desktop: d,
}) => {
  const p = d.page
  const { first, second } = await two(d)
  await d.open('arc://settings/appearance')
  const option = p.getByRole('switch', { name: /Allow split view drag/ })
  await expect(option).toBeChecked()
  await option.click()
  await expect(option).not.toBeChecked()
  await second.click()
  await d.ready('Italian Gardens')
  const view = p.locator('.split-preview')
  await lift(d, first)
  for (const [x, y] of [
    [292, 294],
    [978, 288],
    [715, 581],
  ]) {
    await p.mouse.move(x, y)
    await expect(view).toHaveCount(0)
  }
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  await first.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Morning note')
  await second.click()
  await d.ready('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value')).toBe('Evening note')
  await lift(d, first)
  const target = (await second.boundingBox())!
  await p.mouse.move(target.x + 90, target.y + 1)
  await p.mouse.up()
  await expect
    .poll(async () => {
      const a = await first.boundingBox(),
        b = await second.boundingBox()
      return !!(a && b && a.y < b.y)
    })
    .toBe(true)
  await p.locator('.side-row.tab').filter({ hasText: 'Settings' }).click()
  await option.click()
  await second.click()
  await lift(d, first)
  await p.mouse.move(292, 294)
  await expect(view).toHaveClass(/horizontal/)
  await p.keyboard.press('Escape')
  await p.mouse.up()
})
