import { test, expect, type Desktop } from './browser'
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
  await expect(row).toBeVisible()
  const box = (await row.boundingBox())!
  await p.mouse.move(box.x + 44, box.y + 18)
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
    const timings: Record<string, number> = {}
    const observer = new MutationObserver(() => {
      for (const name of ['drop-hold', 'drop-right']) {
        if (el.classList.contains(name) && !timings[name]) timings[name] = performance.now()
      }
      if (timings['drop-hold'] && timings['drop-right']) {
        el.setAttribute('data-time', String(timings['drop-right'] - timings['drop-hold']))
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
  await d.snap(info.outputPath('half-row.png'))
  await p.mouse.move(dest.x + 61, dest.y + 18)
  await expect(second).toHaveClass(/drop-left/)
  await p.mouse.up()
  await expect(p.locator('.split-tab')).toHaveCount(1)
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
  expect(await p.locator('.drag-preview.split').boundingBox()).toMatchObject({ width: 216, height: 238 })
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
