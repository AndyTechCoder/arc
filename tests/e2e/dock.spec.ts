import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newSpace } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, type Desktop } from './browser'
import { windowPixel } from './windowCapture'

test('the dock has continuous 34pt targets and themed tips with Profile and keycaps', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const work = p.getByRole('button', { name: 'Switch to Work', exact: true })
  const personal = p.getByRole('button', { name: 'Switch to Personal', exact: true })
  const library = p.getByRole('button', { name: 'Library', exact: true })
  const tip = p.getByRole('tooltip')
  expect(await personal.boundingBox()).toMatchObject({ width: 34, height: 32, x: 80, y: 599 })
  expect(await work.boundingBox()).toMatchObject({ width: 34, height: 32, x: 114, y: 599 })
  expect(await library.boundingBox()).toMatchObject({ width: 32, height: 32, x: 8, y: 599 })
  await personal.hover()
  await expect(tip).toHaveCount(0)
  await expect(tip).toContainText('PersonalDefault')
  await expect(tip.locator('kbd')).toHaveCount(2)
  await expect(tip.locator('kbd').last()).toHaveText('1')
  const personalBackground = await tip.evaluate((el) => getComputedStyle(el).backgroundColor)
  const rect = (await tip.boundingBox())!
  expect(rect.height).toBe(28)
  expect(rect.y).toBeCloseTo(567.25, 1)
  await d.snap(info.outputPath('dock-profile.png'))
  await work.hover()
  await expect(tip).toContainText('WorkDefault', { timeout: 450 })
  expect(await tip.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(personalBackground)
  await expect(tip.locator('kbd').last()).toHaveText('2')
  await library.hover()
  await expect(tip).toContainText('View Library', { timeout: 450 })
  await expect(tip.locator('kbd')).toHaveCount(3)
  expect(await tip.boundingBox()).toMatchObject({ x: 43.5, y: 601, height: 28 })
  await d.snap(info.outputPath('library-icon.png'))
  await work.click()
  await expect(tip).toHaveCount(0)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await personal.hover()
  await expect(tip).toContainText('PersonalDefault')
  expect(await tip.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(personalBackground)
})

test('dragging a Space moves the gap, can cancel away from the dock, and persists without changing selection', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const names = async () => (await d.snapshot()).spaces.map((s) => s.name)
  const personal = p.getByLabel('Switch to Personal', { exact: true })
  const work = p.getByLabel('Switch to Work', { exact: true })
  await personal.hover()
  await p.mouse.down()
  await p.mouse.move(130, 527, { steps: 4 })
  await expect(p.locator('.floating-space')).toBeVisible()
  await p.mouse.up()
  await expect(p.locator('.floating-space')).toHaveCount(0)
  expect(await names()).toEqual(['Personal', 'Work'])
  await work.hover()
  await p.mouse.down()
  await p.mouse.move(97, 605, { steps: 5 })
  await expect(p.locator('.dragging-space .space-dot.lifted')).toHaveAttribute(
    'aria-label',
    'Switch to Work',
  )
  await d.snap(info.outputPath('space-drag.png'))
  await p.mouse.up()
  await expect.poll(names).toEqual(['Work', 'Personal'])
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await d.restart()
  expect(await names()).toEqual(['Work', 'Personal'])
  await d.page.getByLabel('Switch to Personal', { exact: true }).press('Shift+ArrowLeft')
  await expect.poll(names).toEqual(['Personal', 'Work'])
})

test('row and toolbar tips yield to the innermost control and dismiss on key or wheel', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.side-row.tab.current')
  await row.locator('.row-title').hover()
  const tip = p.getByRole('tooltip')
  await expect(tip.locator('.truncate')).toHaveText('Getting Started')
  await expect(tip.locator('small')).toHaveText('Double-click to rename')
  await row.locator('.row-close').hover()
  await expect(tip).toContainText('Close and Keep Pinned', { timeout: 450 })
  await expect(tip.locator('small')).toHaveCount(0)
  await expect(tip.locator('kbd').last()).toHaveText('W')
  await p.keyboard.press('Shift')
  await expect(tip).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  await p.getByLabel('Hide Sidebar', { exact: true }).hover()
  await expect(tip).toContainText('Hide Sidebar')
  await p.mouse.wheel(0, 10)
  await expect(tip).toHaveCount(0)
})

test('the creation menu opens at the dock, aligns all six rows and skips disabled items', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const create = p.getByLabel('Create', { exact: true })
  const menu = p.getByRole('menu', { name: 'Create' })
  await create.click()
  await expect(menu).toBeFocused()
  await expect(menu.getByRole('menuitem')).toHaveCount(6)
  await expect(menu.getByRole('menuitem', { name: 'New Boost' })).toBeDisabled()
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Tab')
  await d.snap(info.outputPath('creation-menu.png'))
  const rect = (await menu.boundingBox())!
  expect(rect).toMatchObject({ x: 6.5, y: 287, width: 210, height: 290 })
  const split = menu.getByRole('menuitem', { name: 'New Split' })
  await expect(split.locator('kbd')).toHaveText(process.platform === 'darwin' ? '⌃⇧=' : 'Ctrl++')
  expect(await split.locator('svg').boundingBox()).toMatchObject({
    x: rect.x + 16,
    y: rect.y + 210,
    width: 24,
    height: 24,
  })
  expect(
    await menu.getByRole('menuitem').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect()
        return [r.y - node.parentElement!.getBoundingClientRect().y, r.height, r.width]
      }),
    ),
  ).toEqual([8, 48, 105, 145, 202, 242].map((y) => [y, 40, 194]))
  await p.keyboard.press('ArrowUp')
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Split')
  await p.keyboard.press('ArrowUp')
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Easel')
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await create.click()
  await expect(menu.getByRole('menuitem', { name: 'New Split' })).toBeDisabled()
  await p.keyboard.press('Enter')
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  await create.click()
  await expect(menu.getByRole('menuitem', { name: 'New Boost' })).toBeEnabled()
  await expect(menu.getByRole('menuitem', { name: 'New Split' })).toBeEnabled()
  await p.keyboard.press('Home')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  await expect(p.getByLabel('Folder name')).toBeFocused()
})

async function crowded(d: Desktop, count = 12, selected = 0) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.sidebarWidth = 300
  while (data.spaces.length < count) {
    const i = data.spaces.length + 1
    data.spaces.push(newSpace('Space ' + i, data.profiles[0].id, undefined, i % 2 ? '🌊' : ''))
  }
  data.lastSpaceId = data.spaces[selected].id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  // A restored window can carry the initial width from the setup run.
  const grip = d.page.getByRole('separator', { name: 'Resize Sidebar' })
  const initial = Number(await grip.getAttribute('aria-valuenow'))
  if (initial !== 300) {
    const rect = (await grip.boundingBox())!
    const x = rect.x + rect.width / 2
    await d.page.mouse.move(x, 185)
    await d.page.mouse.down()
    await d.page.mouse.move(x + 300 - initial, 185, { steps: 4 })
    await d.page.mouse.up()
    await expect(grip).toHaveAttribute('aria-valuenow', '300')
  }
  await d.page.mouse.move(570, 300)
  const dock = d.page.locator('.space-dots.squeezed')
  await expect(dock).toBeVisible()
  return dock
}

test('a crowded dock lends the wide cell to the hovered dot and gives it back on exit', async ({
  desktop: d,
}, info) => {
  const dock = await crowded(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const cells = dock.locator('.space-dot')
  const personal = cells.first()
  const third = cells.nth(2)
  const fourth = cells.nth(3)
  const width = async (i: number) => (await cells.nth(i).boundingBox())!.width
  await expect.poll(() => width(0)).toBe(22)
  expect(await width(2)).toBe(17.5)
  expect(await dock.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  const narrow = (await third.boundingBox())!
  const dot = (await third.locator('i').boundingBox())!
  expect(dot.width).toBe(4)
  expect(dot.x + 2).toBeCloseTo(narrow.x + 8.75, 1)
  await expect(third.locator('.dock-glyph')).toHaveCSS('opacity', '0')
  await d.snap(info.outputPath('space-dots.png'))
  await third.hover()
  await expect.poll(() => width(2)).toBe(22)
  expect(await width(0)).toBe(17.5)
  await expect(personal.locator('.dock-glyph')).toHaveCSS('opacity', '0')
  await expect(third.locator('.dock-glyph')).toHaveCSS('opacity', '1')
  await expect(third).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(p.getByRole('tooltip')).toContainText('Space 3Default')
  await d.snap(info.outputPath('space-dots-emoji.png'))
  await fourth.hover()
  await expect.poll(() => width(3)).toBe(22)
  await expect.poll(async () => (await fourth.locator('i').boundingBox())!.width).toBe(8)
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(390, 400)
  await expect.poll(() => width(0)).toBe(22)
  await expect(personal.locator('.dock-glyph')).toHaveCSS('opacity', '1')
  await fourth.click()
  await p.mouse.move(390, 400)
  await expect(fourth).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => width(3)).toBe(22)
  await fourth.press('ArrowLeft')
  await expect(third).toBeFocused()
  await expect.poll(() => width(2)).toBe(22)
  await p.keyboard.press('Enter')
  await expect(third).toHaveAttribute('aria-pressed', 'true')
})

test('a drag in a compressed dock can reach the last cell and cancel a return trip', async ({
  desktop: d,
}, info) => {
  const dock = await crowded(d, 22)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const work = p.getByLabel('Switch to Work', { exact: true })
  const first = dock.locator('.space-dot').first()
  const last = dock.locator('.space-dot').last()
  const names = async () => (await d.snapshot()).spaces.map((s) => s.name)
  await work.hover()
  await expect(work).toHaveCSS('flex-basis', '22px')
  expect((await last.boundingBox())!.width).toBe(9)
  const end = (await last.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(end.x + 4, end.y + 16, { steps: 8 })
  await expect(last).toHaveCSS('translate', '-22px')
  await d.snap(info.outputPath('space-dots-move.png'))
  await p.mouse.up()
  await expect.poll(async () => (await names()).at(-1)).toBe('Work')
  await expect(last).toHaveAccessibleName('Switch to Work')
  const start = (await first.boundingBox())!
  await work.hover()
  await p.mouse.down()
  await p.mouse.move(start.x + 4, start.y + 16, { steps: 8 })
  await expect(first).toHaveCSS('translate', '22px')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.floating-space')).toHaveCount(0)
  expect((await names()).at(-1)).toBe('Work')
  await expect(first).toHaveAttribute('aria-pressed', 'true')
})

test('a crowded dock slides its opening continuously with a Space swipe', async ({ desktop: d }) => {
  const dock = await crowded(d)
  const p = d.page
  const mid = await dock.evaluate((rail) => {
    const event = new WheelEvent('wheel', { deltaX: 150, bubbles: true, cancelable: true })
    rail.dispatchEvent(event)
    return {
      taken: event.defaultPrevented,
      cells: [...rail.querySelectorAll('.space-dot')].slice(0, 3).map((slot) => {
        const glyph = getComputedStyle(slot.querySelector('.dock-glyph')!)
        return [slot.getBoundingClientRect().width, Number(glyph.opacity)]
      }),
    }
  })
  expect(mid.taken).toBe(true)
  expect(mid.cells).toEqual([
    [19.75, 0.5],
    [19.75, 0.5],
    [17.5, 0],
  ])
  await expect(p.getByLabel('Switch to Work', { exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(dock.locator('.space-dot').nth(1)).toHaveCSS('flex-basis', '22px')
  // Widen the sidebar until all twelve individual icons fit again.
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const rect = (await grip.boundingBox())!
  const x = rect.x + rect.width / 2
  await p.mouse.move(x, 170)
  await p.mouse.down()
  await p.mouse.move(x + 95, 170, { steps: 5 })
  await p.mouse.up()
  await expect(dock).toHaveCount(0)
  const regular = p.locator('.space-dots')
  await expect(regular.locator('.space-dot')).toHaveCount(12)
  await expect(regular.locator('.space-dot.current')).toHaveCSS('width', '26px')
  expect((await regular.locator('i').first().boundingBox())!.width).toBe(8)
})

test('eighty Spaces stop at eight-point cells, scroll independently and center a new selection', async ({
  desktop: d,
}, info) => {
  const dock = await crowded(d, 80, 40)
  const p = d.page
  const cells = dock.locator('.space-dot')
  const target = cells.nth(41)
  await expect(cells).toHaveCount(80)
  await expect(target).toHaveCSS('flex-basis', '8px')
  expect(await dock.evaluate((node) => [node.scrollWidth, node.clientWidth])).toEqual([654, 217])
  expect(await dock.evaluate((node) => node.scrollLeft)).toBe(0)
  const bounds = (await dock.boundingBox())!
  expect(bounds.x).toBe(40)
  await p.mouse.move(bounds.x + bounds.width / 2, bounds.y + 16)
  await p.mouse.wheel(250, 0)
  await expect.poll(() => dock.evaluate((node) => node.scrollLeft)).toBe(250)
  await expect(cells.nth(40)).toHaveAttribute('aria-pressed', 'true')
  await expect(dock.locator('.expanded')).toHaveAttribute('aria-pressed', 'true')
  await target.click()
  await p.mouse.move(640, 350)
  await expect(target).toHaveAttribute('aria-pressed', 'true')
  await expect(target).toHaveCSS('flex-basis', '22px')
  await expect
    .poll(async () => {
      const rect = (await target.boundingBox())!
      return rect.x + rect.width / 2
    })
    .toBe(143)
  await d.snap(info.outputPath('space-dots-eighty.png'))
  const plus = p.getByRole('button', { name: 'Create', exact: true })
  const library = p.getByRole('button', { name: 'Library', exact: true })
  expect((await library.boundingBox())!.x + 32).toBeLessThanOrEqual(bounds.x)
  expect((await plus.boundingBox())!.x).toBeGreaterThanOrEqual(bounds.x + bounds.width)
  await plus.click()
  await expect(p.getByRole('menuitem', { name: 'New Space' })).toBeVisible()
  await p.keyboard.press('Escape')
  await library.click()
  await expect(p.locator('.library')).toBeVisible()
})

test('the Library tooltip changes to Exit Library under a stationary pointer', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const show = p.getByRole('button', { name: 'Library', exact: true })
  const tip = p.getByRole('tooltip')
  await show.hover()
  await expect(tip).toContainText('View Library')
  const original = (await tip.boundingBox())!
  await p.mouse.down()
  await p.mouse.up()
  // The host may stall during the first Library mount. Wait for the
  // replacement target without sending any more motion to the window.
  const back = p.getByRole('button', { name: 'Back to Sidebar' })
  await expect(back).toBeVisible()
  await expect(tip).toHaveText('Exit Library')
  await expect(tip.locator('kbd')).toHaveCount(0)
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  const rect = (await back.boundingBox())!
  expect(await tip.boundingBox()).toMatchObject({ x: original.x, y: rect.y + 2, height: 28 })
  await d.snap(info.outputPath('library-exit-tip.png'))
  await p.mouse.move(260, 304)
  await expect(tip).toHaveCount(0)
  await back.hover()
  await expect(tip).toHaveText('Exit Library')
  await back.click()
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await expect(show).toBeVisible()
  await expect(tip).toHaveCount(0)
  await p.mouse.move(260, 304)
  await show.hover()
  await expect(tip).toContainText('View Library')
  await p.mouse.down()
  await p.mouse.up()
  await p.mouse.move(260, 304)
  await expect(back).toBeVisible()
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await expect(tip).toHaveCount(0)
})

test('a Space’s hover fill and inactive icon fade together on a normal-width dock', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.mouse.move(640, 380)
  const dot = p.getByRole('button', { name: 'Switch to Work', exact: true })
  await dot.evaluate((el) => {
    el.addEventListener(
      'transitionrun',
      () => {
        for (const effect of el.getAnimations({ subtree: true })) {
          effect.pause()
          effect.currentTime = 45
        }
        el.setAttribute('data-held', 'true')
      },
      { once: true },
    )
  })
  await dot.hover()
  await expect(dot).toHaveAttribute('data-held', 'true')
  const phases = await dot.evaluate((el) => {
    const effects = el.getAnimations({ subtree: true })
    function sample(ms: number) {
      for (const effect of effects) effect.currentTime = ms
      const style = getComputedStyle(el)
      const group = +style.opacity
      const glyph = el.firstElementChild
      const ink = group * (glyph ? +getComputedStyle(glyph).opacity : 1)
      const fill =
        group * Number(getComputedStyle(el, '::before').backgroundColor.match(/, ([.\d]+)\)$/)?.[1])
      return { ink, fill }
    }
    const from = sample(0)
    const mid = sample(45)
    const to = sample(150)
    return {
      durations: effects.map((a) => a.effect!.getTiming().duration),
      fill: (mid.fill - from.fill) / (to.fill - from.fill),
      ink: (mid.ink - from.ink) / (to.ink - from.ink),
    }
  })
  expect(new Set(phases.durations)).toEqual(new Set([150]))
  expect(phases.ink).toBeGreaterThan(0.35)
  expect(phases.ink).toBeLessThan(0.65)
  // At 5% opacity the fill has only 13 distinct 8-bit alpha steps.
  expect(Math.abs(phases.fill - phases.ink)).toBeLessThan(0.06)
})

test('the narrow Create menu keeps its six point inset and points directly at the plus', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const side = p.locator('.sidebar')
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const start = (await grip.boundingBox())!
  const x = start.x + start.width / 2
  await p.mouse.move(x, 182)
  await p.mouse.down()
  await p.mouse.move(x - 72, 182, { steps: 10 })
  await p.mouse.up()
  await expect(grip).toHaveAttribute('aria-valuenow', '164')
  const create = p.getByRole('button', { name: 'Create', exact: true })
  const menu = p.getByRole('menu', { name: 'Create' })
  for (const floating of [false, true]) {
    if (floating) {
      await p.mouse.move(618, 315)
      for (const id of ['sidebar', 'reveal'])
        await p.evaluate((id) => window.arc.request('command', { id }), id)
      await expect.poll(async () => (await side.boundingBox())?.x).toBe(5.5)
    }
    const plus = (await create.boundingBox())!
    await create.click()
    await expect(menu).toBeFocused()
    await menu.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((m) => m.finished))
    })
    const rect = (await menu.boundingBox())!
    const pointer = (await menu.locator('.plus-tail').boundingBox())!
    expect(rect).toMatchObject({ x: 6, width: 210, height: 290 })
    expect(pointer).toMatchObject({ width: 12, height: 6 })
    expect(pointer.x + pointer.width / 2).toBeCloseTo(plus.x + plus.width / 2, 1)
    expect(pointer.y).toBeCloseTo(rect.y + rect.height, 1)
    expect(plus.y - pointer.y - pointer.height).toBeCloseTo(10, 1)
    await d.snap(info.outputPath('create-menu-' + (floating ? 'floating' : 'narrow') + '.png'))
    await p.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }
})

test('the dark Create menu keeps Arc’s blue paper and selected row on a light Space', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.spaces[0].theme = { ...emptyTheme, appearance: 'light' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const menu = p.getByRole('menu', { name: 'Create' })
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(menu).toBeFocused()
  await expect(menu.locator('.chosen')).toHaveAttribute('aria-label', 'New Tab')
  await d.snap(info.outputPath('create-menu-dark.png'))
  const rect = (await menu.boundingBox())!
  // Sample between the label and the shortcut, outside both glyph bounds.
  const paper = await windowPixel(d, rect.x + 137, rect.y + 79)
  const selected = await windowPixel(d, rect.x + 119, rect.y + 262)
  // Compare through the same display profile. Hosted Macs map very
  // dark red and green channels near black when capturing the window.
  // Read the original menu first and keep both swatches out of the saved shots.
  await menu.evaluate(async (el) => {
    for (const [name, color, top] of [
      ['paper', 'rgb(5,7,39)', 79],
      ['selected', 'rgb(46,51,145)', 262],
    ] as const) {
      const probe = document.createElement('span')
      probe.dataset.swatch = name
      Object.assign(probe.style, {
        position: 'absolute',
        top: top - 5 + 'px',
        left: '124px',
        width: '10px',
        height: '10px',
        background: color,
      })
      el.appendChild(probe)
    }
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
  })
  const paperRef = await windowPixel(d, rect.x + 129, rect.y + 79)
  const selectedRef = await windowPixel(d, rect.x + 129, rect.y + 262)
  const report = JSON.stringify({ paper, selected, paperRef, selectedRef })
  expect(selectedRef[2] - paperRef[2], report).toBeGreaterThan(95)
  for (const [actual, reference] of [
    [paper, paperRef],
    [selected, selectedRef],
  ])
    actual.forEach((value, i) => expect(Math.abs(value - reference[i]), report).toBeLessThanOrEqual(3))
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    await menu.evaluate((el) => el.querySelectorAll('[data-swatch]').forEach((node) => node.remove()))
    const session = await p.context().newCDPSession(p)
    try {
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1024,
        height: 640,
        deviceScaleFactor: 2,
        mobile: false,
      })
      await p.waitForFunction(() => devicePixelRatio === 2)
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 280, width: 230, height: 340, scale: 1 },
      })
      const png = Buffer.from(data, 'base64')
      await writeFile(info.outputPath('create-menu-2x.png'), png)
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([460, 680])
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  }
})

test('a long custom Create shortcut keeps its entire label on one line beside the icon', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const mac = process.platform === 'darwin'
  data.settings.shortcuts.newFolder = mac ? 'Mod+Ctrl+Alt+Shift+F12' : 'Mod+Alt+Shift+F12'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const create = p.getByRole('button', { name: 'Create', exact: true })
  await create.click()
  const menu = p.getByRole('menu', { name: 'Create' })
  await expect(menu).toBeFocused()
  const item = menu.getByRole('menuitem', { name: 'New Folder' })
  await expect(item.locator('kbd')).toHaveText(mac ? '⌃⌥⇧⌘F12' : 'Ctrl+Alt+Shift+F12')
  await d.snap(info.outputPath('create-menu-long.png'))
  const bounds = await item.evaluate((item) => {
    const text = document.createRange()
    text.selectNodeContents(
      Array.from(item.childNodes).find((node) => node.textContent === 'New Folder')!,
    )
    return {
      lines: text.getClientRects().length,
      gap: item.querySelector('kbd')!.getBoundingClientRect().left - text.getBoundingClientRect().right,
      end: item.getBoundingClientRect().right - item.querySelector('kbd')!.getBoundingClientRect().right,
    }
  })
  expect(bounds, JSON.stringify(bounds)).toMatchObject({ lines: 1 })
  expect(bounds.gap).toBeGreaterThanOrEqual(3.9)
  expect(bounds.end).toBeGreaterThan(10)
  const tip = (await menu.locator('.plus-tail').boundingBox())!
  const button = (await create.boundingBox())!
  expect(Math.abs(tip.x + tip.width / 2 - (button.x + button.width / 2))).toBeLessThan(4)
})

test('holding the Library, Space and Create buttons changes the drawings within the same targets', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const footer = p.locator('.sidebar-footer')
  const work = footer.getByRole('button', { name: 'Switch to Work', exact: true })
  const library = footer.getByRole('button', { name: 'Library', exact: true })
  const plus = footer.getByRole('button', { name: 'Create', exact: true })
  for (const [label, button, field, icon] of [
    ['library', library, 0.9375, 0.95],
    ['space', work, 0.96, 0.96],
    ['create', plus, 1, 1],
  ] as const) {
    await button.hover()
    const original = (await button.boundingBox())!
    expect(original.width).toBe(label === 'space' ? 34 : 32)
    const read = () =>
      button.evaluate((el) => {
        const glyph = el.firstElementChild!
        const icon = getComputedStyle(glyph)
        const ink = getComputedStyle(el.querySelector('.library-box') ?? glyph).color
        const background = getComputedStyle(el, '::before')
        return {
          pressure: parseFloat(background.scale) || 1,
          scale: parseFloat(icon.scale) || 1,
          alpha: Number(ink.match(/, ([.\d]+)\)$/)?.[1] ?? 1),
        }
      })
    await p.mouse.down()
    try {
      await expect.poll(() => button.boundingBox()).toEqual(original)
      await expect.poll(async () => (await read()).pressure).toBeCloseTo(field, 4)
      await expect.poll(async () => (await read()).scale).toBeCloseTo(icon, 3)
      if (label !== 'space') await expect.poll(async () => (await read()).alpha).toBeCloseTo(0.92, 2)
      expect(await button.boundingBox()).toEqual(original)
      await expect(plus).toHaveAttribute('aria-expanded', 'false')
      await expect(work).toHaveAttribute('aria-pressed', label === 'create' ? 'true' : 'false')
      await d.snap(info.outputPath('dock-held-' + label + '.png'))
      if (label === 'library') {
        await p.mouse.move(640, 380)
        await expect.poll(async () => (await read()).pressure).toBe(1)
        await expect.poll(async () => (await read()).alpha).toBeLessThan(0.65)
      }
    } finally {
      await p.mouse.up()
    }
    await expect.poll(async () => (await read()).pressure).toBe(1)
    await expect.poll(async () => (await read()).scale).toBe(1)
    if (label === 'library') await expect(library).toBeVisible()
    if (label === 'space') {
      await expect(work).toHaveAttribute('aria-pressed', 'true')
    }
    if (label === 'create') {
      await expect(plus).toHaveAttribute('aria-expanded', 'true')
      await expect(p.locator('.plus-menu')).toBeVisible()
      await expect.poll(async () => (await read()).alpha).toBeLessThan(0.65)
      await p.keyboard.press('Escape')
      await expect(plus).toHaveAttribute('aria-expanded', 'false')
    }
  }
})
