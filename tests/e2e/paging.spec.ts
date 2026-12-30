import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { test, expect, primary, mod } from './browser'
import type { Page } from 'playwright'
import { expectPageOrigin } from './pageOrigin'

async function wheel(p: Page, selector: string, dx: number) {
  return p.evaluate(
    ({ selector, dx }) => {
      const target = document.querySelector(selector)!
      const wheel = new WheelEvent('wheel', { deltaX: dx, bubbles: true, cancelable: true })
      target.dispatchEvent(wheel)
      // The wheel handler commits the incoming list synchronously. Read
      // before a stalled compositor frame can outlast the release delay.
      const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect()
      return {
        taken: wheel.defaultPrevented,
        panes: rect('.panes')?.x,
        width: rect('.panes')?.width,
        library: rect('.library')?.right,
        from: rect('.outgoing .space-name')?.x,
        to: rect('.incoming .space-name')?.x,
        fixed: rect('.favorites')?.x,
        alpha: document.querySelector('.sidebar')
          ? Number(getComputedStyle(document.querySelector('.sidebar')!).opacity)
          : null,
      }
    },
    { selector, dx },
  )
}

test('the Library translates the page during a swipe and keeps its layout when switching sections', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const frame = p.locator('.page-frame.active.visible')
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 228, width: 786 })
  // A title can arrive before Chromium delivers the initial macOS resize.
  // Start recording after the child surface has also presented its layout.
  const original = await d.guest<number[]>(`new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.sizes = []
      window.addEventListener('resize', () => sizes.push([innerWidth,innerHeight]))
      resolve([innerWidth,innerHeight])
    }))
  })`)
  expect(original[0]).toBe(786)
  const mid = await wheel(p, '.sidebar', -150)
  expect(mid.taken).toBe(true)
  expect(mid.width).toBe(786)
  expect(mid.library).toBeCloseTo(150, 0)
  expect(mid.panes).toBeCloseTo(228 + 189 * (150 / 417), 0)
  expect(mid.alpha).toBeCloseTo((0.43 * (0.5 - 150 / 417)) / 0.15, 2)
  await expect(p.locator('.app')).toHaveClass(/with-library/)
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 417, width: 786 })
  await expect(p.getByLabel('Search Archive')).toBeFocused()
  await p.locator('.library-button').filter({ hasText: 'Spaces' }).click()
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 744.5, width: 786 })
  await expectPageOrigin(d, 745)
  await d.snap(info.outputPath('library-paged.png'))
  expect(await d.guest('[innerWidth,innerHeight]')).toEqual(original)
  expect(
    await d.guest(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(sizes))))',
    ),
  ).toEqual([])
  await p.getByText('Archived Tabs', { exact: true }).click()
  await expect(p.getByLabel('Search Archive')).toBeFocused()
  await p.mouse.move(100, 300)
  await p.mouse.wheel(235, 0)
  await expect(p.locator('.library')).toHaveCount(0)
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 228, width: 786 })
  await expectPageOrigin(d, 228)
  expect(
    await d.guest(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(sizes))))',
    ),
  ).toEqual([])
  await d.guestKey('S', [primary])
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await d.guestKey('L', [primary, 'shift'])
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 417, width: 1004 })
  await p.keyboard.press('Escape')
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await expectPageOrigin(d, 10)
})
test('a Space swipe moves both lists with one row of Favorites, can cancel and commits only once', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  const left = (await p.locator('.space-name').boundingBox())!.x
  const mid = await wheel(p, '.sidebar', 92)
  expect(mid.taken).toBe(true)
  expect(mid.from).toBeCloseTo(left - 92, 0)
  expect(mid.to).toBeCloseTo(left + 228 - 92, 0)
  expect(mid.fixed).toBe(8)
  await expect(p.locator('.space-name')).toHaveCount(1)
  await expect(p.locator('.space-name')).toHaveText('Work')
  // A fresh drag in the opposite direction should remain reversible.
  const start = await wheel(p, '.sidebar', -7)
  expect(start.taken).toBe(true)
  expect(start.to).toBeCloseTo(left - 228 + 7, 0)
  await expect(p.locator('.space-name')).toHaveCount(1)
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect(p.locator('.library')).toHaveCount(0)
  await p.mouse.move(75, 155)
  await p.mouse.wheel(-148, 0)
  await expect(p.locator('.space-name')).toHaveText(['Personal'])
  await expect(p.locator('.side-row.current')).toHaveText(/Getting Started/)
  await expect(p.locator('.library')).toHaveCount(0)
})

test('a change of Profile moves Favorites with the Space, and reduced motion skips the release animation', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  await p.getByLabel('Space name', { exact: true }).fill('Study')
  await p.locator('#new-space-profile').selectOption('new')
  await p.getByLabel('New profile name').fill('Reading')
  await p.getByRole('button', { name: 'Create Space' }).click()
  await expect(p.locator('.space-name')).toHaveText('Study')
  await expect(p.getByText('New Space Created')).toHaveCount(0)
  await expect(p.locator('.drafting,.incoming')).toHaveCount(0)
  await p.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  await expect(p.locator('.app')).not.toHaveClass(/inactive/)
  const mid = await wheel(p, '.sidebar', -115)
  expect(mid.fixed).toBe(123)
  await expect(p.locator('.space-name')).toHaveText(['Work'])
  expect((await d.snapshot()).profiles).toHaveLength(2)
  const hold = await wheel(p, '.sidebar', -8)
  expect(hold.fixed).toBe(8)
  await expect(p.locator('.space-name')).toHaveText(['Work'])
  const finish = await wheel(p, '.sidebar', -142)
  expect(finish.to).toBeDefined()
  await expect(p.locator('.space-name')).toHaveText(['Personal'])
})

test('a quick pull past the last Space springs back, a held one shows the ring and opens an empty draft', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.getByLabel('Switch to Work').click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.snap(info.outputPath('last-space.png'))
  const edge = p.locator('.new-space-edge')
  const draft = p.getByRole('complementary', { name: 'New Space' })
  const left = (await p.locator('.space-name').boundingBox())!.x
  const fast = await wheel(p, '.sidebar', 420)
  expect(fast.taken).toBe(true)
  expect(fast.from).toBeCloseTo(left - (228 * 31.5) / (228 + 31.5), 1)
  await expect(edge).toHaveCount(0)
  await expect(draft).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.scrollPhase('begin')
  await wheel(p, '.sidebar', 208)
  const shown = await edge.evaluate((el) => +(el as HTMLElement).style.getPropertyValue('--shown'))
  expect(shown).toBeCloseTo(0.973, 2)
  const ring = () => edge.evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--ring')))
  expect(await ring()).toBeCloseTo(0.649, 2)
  await expect
    .poll(() => edge.evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--shown'))))
    .toBeGreaterThan(0.94)
  await d.snap(info.outputPath('new-space-partial.png'))
  await wheel(p, '.sidebar', 172)
  await expect(edge).toHaveClass(/full/)
  expect(await ring()).toBe(1)
  await wheel(p, '.sidebar', -150)
  await expect(edge).not.toHaveClass(/full/)
  await edge.evaluate((el) => {
    // Inspect the release in the event task, before the compositor can run
    // the return animation. Clearing the ring on lift creates a visible pop.
    const off = window.arc.on('scrollPhase', (phase) => {
      if (phase !== 'end') return
      document.body.dataset.liftRing = (el as HTMLElement).style.getPropertyValue('--ring')
      off()
    })
  })
  const partial = await ring()
  await d.scrollPhase('end')
  expect(Number(await p.locator('body').getAttribute('data-lift-ring'))).toBe(partial)
  await d.scrollPhase('momentum')
  await wheel(p, '.sidebar', 850)
  await d.scrollPhase('stop')
  await expect(edge).toHaveCount(0)
  await expect(draft).toHaveCount(0)
  await d.scrollPhase('begin')
  await wheel(p, '.sidebar', 365)
  await expect(edge).toHaveClass(/full/)
  await expect
    .poll(() => edge.evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--shown'))))
    .toBe(1)
  await d.snap(info.outputPath('new-space-held.png'))
  const disc = (await edge.locator('.space-disc').boundingBox())!
  expect(disc.width).toBeCloseTo(30, 1)
  expect(disc.x).toBeCloseTo(228 - 42, 0)
  expect(disc.y).toBe(305)
  await d.scrollPhase('end')
  await expect(draft).toBeVisible()
  const departure = draft.locator('.new-space-edge.exiting.full')
  await expect(departure).toBeAttached()
  await expect(departure).toHaveCSS('visibility', 'hidden')
  await expect(draft.getByLabel('Space name', { exact: true })).toBeFocused()
  expect((await d.snapshot()).spaces).toHaveLength(2)
  await draft.getByRole('button', { name: 'Cancel' }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
})

test('Create a Space can be pulled back, reversed or flicked away, without losing the current tab', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="A draft"')
  const active = p.locator('.side-row.current')
  const name = p.getByLabel('Space name', { exact: true })
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  await name.fill('Sketch')
  await d.snap(info.outputPath('new-space-draft.png'))
  await expect(active).not.toBeVisible()
  const origin = (await name.boundingBox())!.x
  await d.scrollPhase('begin')
  await wheel(p, '.draft-sidebar', -83)
  await expect(active).toBeVisible()
  expect((await name.boundingBox())!.x).toBeCloseTo(origin + 83, 0)
  expect((await active.boundingBox())!.x).toBeCloseTo(8 + 83 - 228, 0)
  await d.snap(info.outputPath('new-space-swipe.png'))
  await wheel(p, '.draft-sidebar', 58)
  await d.scrollPhase('end')
  await expect(active).not.toBeVisible()
  await expect(name).toHaveValue('Sketch')
  await d.scrollPhase('begin')
  await wheel(p, '.draft-sidebar', -143)
  await d.scrollPhase('end')
  await expect(name).toHaveCount(0)
  await expect(active).toBeVisible()
  expect(await d.guest('document.querySelector("input").value')).toBe('A draft')
  expect((await d.snapshot()).spaces).toHaveLength(2)
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  await expect(name).toHaveValue('')
  await name.press('Escape')
  await expect(name).toHaveCount(0)
})

test('Space creation keeps its artwork still at the press, turns edge-on and lands at the center', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const host = await d.app.browserWindow(p)
  await host.evaluate((w) => w.setContentSize(1024, 820))
  await host.dispose()
  const grip = p.getByLabel('Resize Sidebar')
  for (let i = 0; i < 7; i++) await grip.press('Shift+ArrowRight')
  await expect(grip).toHaveAttribute('aria-valuenow', '298')
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  const form = p.locator('.draft-form')
  await expect(form.locator('button[type=submit]')).toBeDisabled()
  await form.getByLabel('Space name', { exact: true }).fill('Postcards')
  await form.locator('[data-tip-profile]').hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toHaveText(/own logins/)
  expect(
    await tip.evaluate((el) => el.firstElementChild!.scrollWidth <= el.firstElementChild!.clientWidth),
  ).toBe(true)
  await d.snap(info.outputPath('draft-profile-tip.png'))
  await p.getByLabel('Choose a Space icon').click()
  await p.getByLabel('Search emoji').fill('cactus')
  await p.getByLabel('Search emoji').press('Enter')
  const button = form.locator('button[type=submit]')
  await button.hover()
  const normal = (await button.boundingBox())!
  expect(normal.width).toBeCloseTo(270, 1)
  expect(normal.x).toBeCloseTo(14, 1)
  await p.mouse.down()
  const held = (await button.boundingBox())!
  expect(held.width).toBeCloseTo(normal.width * 0.98, 1)
  expect(held.x + held.width / 2).toBeCloseTo(normal.x + normal.width / 2, 1)
  await d.snap(info.outputPath('draft-pressed.png'))
  await p.mouse.move(125, 392)
  await p.mouse.up()
  await expect(button).toBeEnabled()
  expect((await d.snapshot()).spaces).toHaveLength(2)
  expect((await form.locator('.draft-name').boundingBox())!.y).toBe(231)
  const windowHeight = await p.evaluate(() => innerHeight)
  const art = p.locator('.turning-card')
  const initial = (await art.boundingBox())!
  expect(initial.y).toBeCloseTo(79, 1)
  expect(initial.height).toBeCloseTo(41, 1)
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 1000)
  await form.evaluate((el: HTMLFormElement) => el.requestSubmit())
  await expect(p.locator('.draft-sidebar.creating')).toHaveCount(1)
  const sample = async (time: number) => {
    await p.evaluate((time) => {
      for (const anim of document.querySelector('.draft-form')!.getAnimations({ subtree: true })) {
        anim.pause()
        anim.currentTime = time
      }
    }, time)
    return (await art.boundingBox())!
  }
  const press = await sample(150)
  expect(press.height).toBeCloseTo(initial.height, 2)
  expect(press.y).toBeCloseTo(initial.y, 2)
  const front = await sample(400)
  expect(front.y).toBeGreaterThan(initial.y)
  await d.snap(info.outputPath('draft-front.png'))
  await sample(468)
  await expect(form.locator('.art-laptop b')).toHaveText('🌵')
  expect(
    await form.locator('.art-laptop b').evaluate((el) => +getComputedStyle(el).opacity),
  ).toBeGreaterThan(0.75)
  await d.snap(info.outputPath('draft-through.png'))
  const middle = await sample(530)
  expect(middle.height).toBeLessThan(4)
  expect(middle.y).toBeCloseTo((99.5 + windowHeight / 2 + 10.5) / 2, -1)
  await d.snap(info.outputPath('draft-edge.png'))
  await sample(715)
  await d.snap(info.outputPath('draft-fold.png'))
  await sample(1300)
  await d.snap(info.outputPath('draft-glow.png'))
  const back = await sample(1700)
  expect(back.y + back.height / 2).toBeCloseTo(windowHeight / 2 + 10.5, 0)
  expect(back.height).toBeCloseTo(80, 0)
  expect(back.width).toBeCloseTo(64, 0)
  await sample(1900)
  expect(await p.locator('.draft-art').evaluate((el) => +getComputedStyle(el).opacity)).toBeCloseTo(
    0.5,
    2,
  )
  await sample(2100)
  await expect(p.locator('.draft-art')).toHaveCSS('opacity', '0')
  await p.clock.fastForward(2369)
  await expect(form).toHaveCount(1)
  await p.clock.fastForward(1)
  await p.clock.resume()
  await expect(p.locator('.space-name')).toHaveText('Postcards')
})

test('a draft reached from a floating Sidebar leaves the hidden tab at its full width', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.getByLabel('Switch to Work').click()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('S', [primary])
  const frame = p.locator('.page-frame.active.visible')
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await expect.poll(() => d.guest('innerWidth')).toBe(1004)
  // Chromium exposes the new innerWidth before the next frame delivers
  // the resize from hiding the Sidebar. Observe only the draft transition.
  await d.guest(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    window.sizes = []
    addEventListener("resize", () => sizes.push(innerWidth))
    resolve(true)
  })))`)
  await p.mouse.move(2, 199)
  await expect(p.locator('.app')).toHaveClass(/\bedge\b/)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5.5, width: 228 })
  await d.scrollPhase('begin')
  await wheel(p, '.sidebar', 360)
  await expect
    .poll(() =>
      p
        .locator('.new-space-edge')
        .evaluate((el) => (el as HTMLElement).style.getPropertyValue('--shown')),
    )
    .toBe('1')
  // Simulate a deliberate hold. The ring itself is full on the first frame.
  await p.waitForTimeout(125)
  await d.scrollPhase('end')
  await expect(p.getByLabel('Space name', { exact: true })).toBeFocused()
  await d.snap(info.outputPath('draft-from-hidden.png'))
  expect(await frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  expect(await p.locator('.draft-blank').boundingBox()).toMatchObject({ x: 228, width: 786 })
  await p.keyboard.press('Escape')
  await expect(p.locator('.draft-sidebar')).toHaveCount(0)
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  expect(
    await d.guest(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(sizes))))',
    ),
  ).toEqual([])
  await expect(p.getByText('New Space Created')).toHaveCount(0)
})

test('a hidden Sidebar confirms the new Space only after its card has finished', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('S', [primary])
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await p.evaluate(() => window.arc.request('command', { id: 'newSpace' }))
  const input = p.getByLabel('Space name', { exact: true })
  await expect(input).toBeFocused()
  await input.fill('Library trips')
  const note = p.locator('.toast').filter({ hasText: 'New Space Created' })
  await expect(note).toHaveCount(0)
  await p.getByRole('button', { name: 'Create Space' }).click()
  await expect(p.locator('.draft-sidebar.creating')).toHaveCount(1)
  await expect(note).toHaveCount(0)
  await expect(note).toBeVisible()
  await expect(p.locator('.draft-sidebar')).toHaveCount(0)
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  await expect(p.getByRole('button', { name: 'Switch to Library trips', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.snap(info.outputPath('space-created-from-hidden.png'))
  await expect(note).toHaveCount(0)
  await p.keyboard.press(mod + '+z')
  await expect
    .poll(async () => (await d.snapshot()).spaces.some((space) => space.name === 'Library trips'))
    .toBe(false)
  await d.ready('Hotel de Russie')
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
})

test('the 165 point dark draft stacks Profile, wraps its subtitle and keeps every action reachable', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  const grip = p.getByLabel('Resize Sidebar')
  for (let i = 0; i < 6; i++) await grip.press('Shift+ArrowLeft')
  for (let i = 0; i < 3; i++) await grip.press('ArrowLeft')
  await expect(grip).toHaveAttribute('aria-valuenow', '165')
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  const draft = p.locator('.draft-sidebar')
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await expect(draft.getByLabel('Space name', { exact: true })).toBeFocused()
  await d.snap(info.outputPath('draft-narrow.png'))
  await expect(draft.locator('.draft-label-icon').first()).toBeHidden()
  expect(await draft.locator('.draft-profile').boundingBox()).toMatchObject({ height: 60 })
  expect((await draft.locator('p').boundingBox())!.height).toBeCloseTo(49.5, 1)
  expect(await draft.locator('.draft-form').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  const theme = draft.locator('.draft-theme')
  expect(
    await theme.evaluate(
      (el) =>
        el.getBoundingClientRect().right -
        el.querySelector(':scope > .draft-swatch')!.getBoundingClientRect().right,
    ),
  ).toBeCloseTo(8, 1)
  const submit = (await draft.locator('.create-space').boundingBox())!
  expect(submit.height).toBe(35.5)
  expect(640 - submit.y - submit.height).toBe(94)
  await draft.locator('#new-space-profile').selectOption('new')
  await draft.getByLabel('New profile name').fill('Design')
  await d.snap(info.outputPath('draft-narrow-profile.png'))
  await draft.getByRole('button', { name: 'Cancel' }).click()
  await expect(draft).toHaveCount(0)
  expect((await d.snapshot()).profiles).toHaveLength(1)
})

// Freeze the first compositor sample even on a busy CI machine. The
// input and the exit still go through the real click and Escape paths.
async function holdSlide(p: Page, time: number) {
  await p.evaluate((time) => {
    const observer = new MutationObserver(() => {
      const animations = document.getAnimations().filter((a) => a.id === 'library-slide')
      if (!animations.length) return
      observer.disconnect()
      for (const a of animations) {
        a.pause()
        a.currentTime = time
      }
    })
    observer.observe(document.querySelector('.app')!, { attributes: true, attributeFilter: ['class'] })
  }, time)
}

test('button reveal keeps the old Space behind the Library, and Escape can reverse it in place', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await holdSlide(p, 40)
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(p.getByLabel('Search Archive')).toBeFocused()
  const sample = () =>
    p.evaluate(() => {
      const side = document.querySelector('.sidebar')!
      const lib = document.querySelector('.library')!.getBoundingClientRect()
      const card = document.querySelector('.panes')!.getBoundingClientRect()
      return {
        fraction: lib.right / lib.width,
        scale: side.getBoundingClientRect().width / 228,
        opacity: +getComputedStyle(side).opacity,
        page: card.x,
        width: card.width,
      }
    })
  const mid = await sample()
  expect(mid.fraction).toBeCloseTo(1 - (1 + 1.224) * Math.exp(-1.224), 2)
  expect(mid.opacity).toBeCloseTo(1 - 2 * mid.fraction, 2)
  expect(mid.scale).toBeCloseTo(1 - 0.1 * mid.fraction, 3)
  expect(mid.page).toBeCloseTo(228 + 189 * mid.fraction, 1)
  expect(mid.width).toBe(786)
  await expect(p.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)
  const controls = p.locator('.library-titlebar .lights button')
  await expect(controls).toHaveCount(3)
  expect(
    await controls.evaluateAll((list) => {
      const rail = list[0].closest('.library-rail')!.getBoundingClientRect()
      return list.map((button) => {
        const box = button.getBoundingClientRect()
        return [Math.round(box.x + box.width / 2 - rail.x), box.y + box.height / 2 - rail.y]
      })
    }),
  ).toEqual([
    [23, 28],
    [46, 28],
    [69, 28],
  ])
  await expect(p.locator('.window-header .lights button')).toHaveCount(3)
  await d.snap(info.outputPath('library-reveal.png'))
  await holdSlide(p, 0)
  await p.keyboard.press('Escape')
  await expect(p.locator('.app')).not.toHaveClass(/with-library/)
  const back = await sample()
  expect(back.fraction).toBeCloseTo(mid.fraction, 3)
  expect(back.page).toBeCloseTo(mid.page, 0)
  await expect(p.getByRole('complementary', { name: 'Library' })).toHaveCount(0)
  await p.evaluate(() => {
    for (const anim of document.getAnimations().filter((a) => a.id === 'library-slide')) anim.play()
  })
  await expect(p.locator('.library')).toHaveCount(0)
  await expect.poll(() => p.locator('.panes').boundingBox()).toMatchObject({ x: 228, width: 786 })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(p.locator('.app')).not.toHaveClass(/library-sliding/)
  expect(await p.locator('.panes').boundingBox()).toMatchObject({ x: 417, width: 786 })
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
})

test('trackpad reveal follows 836 points on both pages and stretches only the outer edge of the rail', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.scrollPhase('begin')
  const quarter = await wheel(p, '.sidebar', -209)
  expect(quarter.library).toBeCloseTo(104.25, 1)
  expect(quarter.alpha).toBeCloseTo(0.62, 2)
  expect(quarter.panes).toBeCloseTo(228 + 189 * 0.25, 1)
  const mid = await wheel(p, '.sidebar', -209)
  expect(mid.alpha).toBe(0)
  const beyond = await wheel(p, '.sidebar', -718)
  expect(beyond.library).toBeCloseTo(438.24, 1)
  expect(beyond.panes).toBeCloseTo(438.24, 1)
  const rail = (await p.locator('.library-rail').boundingBox())!
  expect(rail.x).toBeCloseTo(0, 1)
  expect(rail.width).toBeCloseTo(134.24, 1)
  await d.snap(info.outputPath('library-overrun.png'))
  await d.scrollPhase('end')
  await expect(p.locator('.app')).toHaveClass(/with-library/)
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await p.locator('.library-button').filter({ hasText: 'Spaces' }).click()
  await expect.poll(() => p.locator('.panes').boundingBox()).toMatchObject({ x: 744.5 })
  await d.scrollPhase('begin')
  const half = await wheel(p, '.manager', 418)
  expect(half.library).toBeCloseTo(372.25, 1)
  expect(half.panes).toBeCloseTo(486.25, 1)
  const reversed = await wheel(p, '.manager', -209)
  expect(reversed.library).toBeCloseTo(558.375, 1)
  await d.scrollPhase('end')
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await expect.poll(() => p.locator('.panes').boundingBox()).toMatchObject({ x: 744.5 })
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
})

test('the floating sidebar retreats over the Library without fading, and full screen stays flush at both edges', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const app = p.locator('.app')
  const card = p.locator('.page-frame.active.visible')
  await d.guestKey('S', [primary])
  await expect.poll(() => card.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await p.mouse.move(2, 190)
  const sidebar = p.locator('.sidebar')
  await expect.poll(() => sidebar.boundingBox()).toMatchObject({ x: 5.5 })
  await d.scrollPhase('begin')
  const mid = await wheel(p, '.sidebar', -418)
  expect(mid.alpha).toBe(1)
  expect(mid.panes).toBeCloseTo(213.5, 1)
  expect((await sidebar.boundingBox())!.x).toBeCloseTo(5.5 - 407 / 3, 1)
  await d.snap(info.outputPath('library-from-edge.png'))
  await d.scrollPhase('cancel')
  await expect.poll(() => sidebar.boundingBox()).toMatchObject({ x: 5.5 })
  await d.scrollPhase('begin')
  await wheel(p, '.sidebar', -675)
  await d.scrollPhase('end')
  await expect(app).toHaveClass(/with-library/)
  await expect.poll(() => card.boundingBox()).toMatchObject({ x: 417, width: 1004 })
  await p.keyboard.press(mod + '+s')
  await expect(p.locator('.library')).toHaveCount(0)
  await expect.poll(() => card.boundingBox()).toMatchObject({ x: 228, width: 786 })
  try {
    await d.setWindowFullScreen(true)
    await expect(app).toHaveClass(/fullscreen/)
    await p.locator('.sidebar-button').first().click()
    const screen = await p.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }))
    await expect.poll(() => card.boundingBox()).toEqual(screen)
    await d.guestKey('L', [primary, 'shift'])
    await expect.poll(() => card.boundingBox()).toEqual({ ...screen, x: 417 })
    await expect(card).toHaveCSS('border-radius', '0px')
    await d.snap(info.outputPath('library-full.png'))
    await p.keyboard.press('Escape')
    await expect.poll(() => card.boundingBox()).toEqual(screen)
  } finally {
    await d.setWindowFullScreen(false)
  }
})

test('a wide floating sidebar clears its shadow before the Library button slide finishes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const grip = p.getByLabel('Resize Sidebar')
  for (let i = 0; i < 7; i++) await grip.press('Shift+ArrowRight')
  await expect(grip).toHaveAttribute('aria-valuenow', '298')
  await p.keyboard.press(mod + '+s')
  await expect.poll(() => p.locator('.panes').boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await p.mouse.move(2, 230)
  const side = p.locator('.sidebar')
  await expect.poll(() => side.boundingBox()).toMatchObject({ x: 5.5, width: 298 })
  await holdSlide(p, 289)
  await p.locator('.library-trigger').click()
  await expect(p.locator('.app')).toHaveClass(/library-floating-origin/)
  const frame = (await side.boundingBox())!
  expect(frame.x + frame.width).toBeLessThan(-35)
  await expect(side).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('library-wide-retreat.png'))
  await p.evaluate(() => {
    for (const a of document.getAnimations()) if (a.id === 'library-slide') a.finish()
  })
  await expect(side).toHaveCount(0)
  await expect.poll(() => p.locator('.panes').boundingBox()).toMatchObject({ x: 417, width: 1004 })
})

for (const appearance of ['light', 'dark'] as const)
  test(
    'Space color follows a swipe in the floating sidebar and on the frame without a second jump · ' +
      appearance,
    async ({ desktop: d }, info) => {
      const data = createWorkspace()
      const [personal, work] = data.spaces
      data.onboarded = true
      data.settings.appearance = appearance
      personal.theme = {
        ...personal.theme,
        appearance,
        colors: ['#ffd0b0'],
        grain: 0,
        intensity: 0.91,
        material: 'light',
      }
      work.theme = {
        ...work.theme,
        appearance,
        colors: ['#2244cc'],
        grain: 0,
        intensity: 0.68,
        material: 'dark',
      }
      openTab(data, d.url + 'next', { zone: 'today', spaceId: work.id }, 'Italian Gardens')
      openTab(data, d.url, { zone: 'today', spaceId: personal.id }, 'Hotel de Russie')
      await d.shutdown()
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
      const p = d.page
      await d.ready('Hotel de Russie')
      await d.guestKey('S', [primary])
      await expect(p.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
      const reveal = async () => {
        await p.mouse.move(2, 452)
        await expect(p.locator('.app')).toHaveClass(/\bedge\b/)
        await expect
          .poll(() => p.locator('.sidebar').boundingBox())
          .toMatchObject({ x: 5.5, width: 228 })
        await p.mouse.move(90, 490)
      }
      const readFrame = async (name: string) => {
        const file = info.outputPath(name + '.png')
        await d.snap(file)
        return d.app.evaluate(({ nativeImage }, file) => {
          const image = nativeImage.createFromPath(file)
          const scale = image.getSize().width / 1024
          function rgb(x: number, y: number) {
            const sample = image.crop({
              x: Math.round(x * scale),
              y: Math.round(y * scale),
              width: 3,
              height: 3,
            })
            return Array.from<number>(sample.toBitmap().subarray(0, 3)).reverse()
          }
          return { rail: rgb(56, 512), rim: rgb(615, 4), page: rgb(937, 211) }
        }, file)
      }
      const error = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
      // The window server can still be displaying the preceding frame
      // when the renderer has advanced. Wait for the sampled colors to
      // stabilize before comparing any endpoint or midpoint.
      const sample = async (name: string) => {
        let last = await readFrame(name)
        await expect
          .poll(async () => {
            const previous = last
            last = await readFrame(name)
            return Math.max(
              ...(['rim', 'rail', 'page'] as const).map((key) => error(previous[key], last[key])),
            )
          })
          .toBeLessThan(3)
        return last
      }
      await reveal()
      const warm = await sample('floating-before')
      await d.scrollPhase('begin')
      expect((await wheel(p, '.sidebar', 228)).taken).toBe(true)
      await expect(p.locator('.app')).toHaveCSS('--swipe-progress', '0.5')
      const mid = await sample('floating-swipe')
      await wheel(p, '.sidebar', 228)
      await expect(p.locator('.app')).toHaveCSS('--swipe-progress', '1')
      const end = await sample('floating-end')
      await d.scrollPhase('end')
      await expect(p.locator('.space-name')).toHaveText('Work')
      await d.ready('Italian Gardens')
      // When the native view takes focus Chromium can restore the physical
      // cursor's position. Sample the same exposed region after it settles.
      await reveal()
      const cool = await sample('floating-after')
      expect(error(warm.rail, cool.rail)).toBeGreaterThan(75)
      const half = warm.rail.map((v, i) => (v + cool.rail[i]) / 2)
      expect(error(mid.rail, half), JSON.stringify({ warm, mid, end, cool })).toBeLessThan(5)
      expect(error(mid.page, warm.page)).toBeLessThan(4)
      expect(error(end.page, warm.page)).toBeLessThan(4)
      expect(error(end.rim, cool.rim)).toBeLessThan(5)
      expect(error(end.rail, cool.rail)).toBeLessThan(3)

      await p.keyboard.press(mod + '+s')
      await expect(p.locator('.app')).not.toHaveClass(/sidebar-hidden/)
      await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 0, width: 228 })
      const docked = await sample('docked-before')
      await d.scrollPhase('begin')
      expect((await wheel(p, '.sidebar', -228)).taken).toBe(true)
      await expect(p.locator('.app')).toHaveCSS('--swipe-progress', '0.5')
      const reverse = await sample('docked-reverse')
      await wheel(p, '.sidebar', 228)
      const restored = await sample('docked-restored')
      await d.scrollPhase('cancel')
      await expect(p.locator('.space-blend')).toHaveCount(0)
      const cancelled = await sample('docked-cancel')
      expect(error(reverse.rail, docked.rail)).toBeGreaterThan(25)
      expect(error(reverse.rim, mid.rim)).toBeLessThan(6)
      expect(error(restored.rail, docked.rail)).toBeLessThan(4)
      expect(error(cancelled.rail, docked.rail)).toBeLessThan(4)
      await expect(p.locator('.space-name')).toHaveText('Work')
    },
  )
