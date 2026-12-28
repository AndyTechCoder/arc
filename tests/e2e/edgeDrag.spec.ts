import { test, expect, type Desktop } from './browser'

async function lift(d: Desktop) {
  const p = d.page
  const row = p.locator('.side-row.current')
  // The new tab can still be sliding into Today after a fast local navigation.
  await row.hover({ position: { x: 63, y: 18 } })
  const box = (await row.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(box.x + 77, box.y + 18)
  await expect(p.locator('.drag-preview')).toBeVisible()
  await expect(p.locator('.drag-close')).toBeVisible()
  await expect(row).toHaveClass(/drag-source/)
}

test('the edge slides to the next Space while a tab is held, then the page moves without a reload', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.keepMe='draft'")
  const p = d.page
  const data = await d.snapshot()
  const id = data.spaces[0].activeId!
  await lift(d)
  await p.mouse.move(226, 385, { steps: 6 })
  const work = p.getByLabel('Switch to Work')
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-preview')).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toContain(id)
  await d.snap(info.outputPath('drag-across-spaces.png'))
  const target = (await p.locator('.side-row.new-tab').boundingBox())!
  await p.mouse.move(target.x + 80, target.y + 16, { steps: 6 })
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(p.locator('.today .current')).toContainText('Hotel de Russie')
  const moved = await d.snapshot()
  expect(moved.spaces[0].today).not.toContain(id)
  expect(moved.spaces[1].activeId).toBe(id)
  expect(moved.spaces[1].today).toEqual([id])
  expect(await d.guest('window.keepMe')).toBe('draft')
  await lift(d)
  await p.mouse.move(2, 335, { steps: 7 })
  await expect(p.getByLabel('Switch to Personal')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  expect((await d.snapshot()).spaces[1].today).toEqual([id])
  expect(await d.guest('window.keepMe')).toBe('draft')
})

test('a short brush leaves no edge timer and holding on a pane targets the split instead', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await lift(d)
  await p.mouse.move(230, 390)
  await p.mouse.move(300, 389)
  await expect(p.locator('.split-preview')).toHaveClass(/horizontal/)
  await p.waitForTimeout(610)
  await expect(p.getByLabel('Switch to Personal')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.drag-close')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
})

test('holding a lifted tab over a Space icon commits the Space in 150 ms, while Escape cancels the move', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.myDraft='keep this'")
  const p = d.page
  const data = await d.snapshot()
  const personal = p.getByLabel('Switch to Personal')
  const work = p.getByLabel('Switch to Work')
  const button = (await work.boundingBox())!
  const hover = () => p.mouse.move(button.x + button.width / 2, button.y + button.height / 2)
  await lift(d)
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 5000)
  await hover()
  await p.clock.fastForward(110)
  await p.mouse.move(90, 350)
  await p.clock.fastForward(520)
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await hover()
  await p.clock.fastForward(149)
  await expect(personal).toHaveAttribute('aria-pressed', 'true')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const lifted = await p.locator('.drag-preview').boundingBox()
  await work.evaluate((button) => {
    const observer = new MutationObserver(() => {
      if (button.getAttribute('aria-pressed') !== 'true') return
      observer.disconnect()
      for (const a of document.getAnimations()) {
        if (a.id === 'space-departure' || a.id === 'space-arrival') a.pause()
      }
    })
    observer.observe(button, { attributes: true })
  })
  await p.clock.fastForward(1)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await p.clock.resume()
  const list = p.locator('.space-page.outgoing > .space-list')
  await expect(list).toHaveAttribute('data-arriving', '')
  const sample = await list.evaluate(async (node) => {
    const departure = document.querySelector('.space-departure')!
    const slide = node.getAnimations().find((a) => a.id === 'space-arrival')!
    const exit = departure.getAnimations().find((a) => a.id === 'space-departure')!
    await Promise.all([slide.ready, exit.ready])
    const x = (n: Element) => new DOMMatrixReadOnly(getComputedStyle(n).transform).m41
    return [1, 3, 6, 9, 12, 15, 0, 3].map((frame) => {
      slide.currentTime = exit.currentTime = (frame * 1000) / 60
      return [x(node), x(departure)]
    })
  })
  const width = sample[6][0]
  expect(width).toBeGreaterThan(200)
  for (const [index, fraction] of [0.9, 0.55, 0.19, 0.057, 0.016, 0.004].entries()) {
    const [into, out] = sample[index]
    expect(Math.abs(into / width - fraction)).toBeLessThan(0.012)
    expect(into - out).toBeCloseTo(width, 2)
  }
  await expect(p.locator('.space-departure').locator('..')).toHaveAttribute('inert', '')
  expect(await p.locator('.drag-preview').boundingBox()).toEqual(lifted)
  // No document is active in Work. Sample the paused rail directly
  // from the shell so the OS does not return a pre-seek frame at 2×.
  await p.screenshot({
    path: info.outputPath('space-icon-arrival.png'),
    clip: (await p.locator('.sidebar').boundingBox())!,
  })
  await list.evaluate(() => {
    for (const a of document.getAnimations()) {
      if (a.id === 'space-departure' || a.id === 'space-arrival') a.play()
    }
  })
  await expect(p.locator('.space-departure')).toHaveCount(0)
  await d.snap(info.outputPath('space-icon-hold.png'))
  await expect(p.locator('.drag-preview')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual(data.spaces[0].today)
  expect(after.spaces[1].pinned).toEqual(data.spaces[1].pinned)
  expect(after.lastSpaceId).toBe(data.spaces[1].id)
  await personal.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.myDraft')).toBe('keep this')
  await lift(d)
  await hover()
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await d.ready('Hotel de Russie')
  const moved = await d.snapshot()
  expect(moved.spaces[0].today).not.toContain(data.spaces[0].activeId)
  expect(moved.spaces[1].pinned).toEqual([data.spaces[0].activeId])
  expect(moved.spaces[1].activeId).toBe(data.spaces[0].activeId)
  expect(await d.guest('window.myDraft')).toBe('keep this')
})

test('cancel after hovering another Space keeps the original row selected back home', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const data = await d.snapshot()
  const work = p.getByLabel('Switch to Work')
  const inactive = p.locator('.side-row').filter({ hasText: 'Getting Started' }).first()
  await inactive.hover()
  await p.mouse.down()
  const box = (await work.boundingBox())!
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  expect((await d.snapshot()).spaces[0].activeId).toBe(data.spaces[0].activeId)
  await p.getByLabel('Switch to Personal').click()
  await expect(p.locator('.side-row.current')).toContainText('Hotel de Russie')
})
