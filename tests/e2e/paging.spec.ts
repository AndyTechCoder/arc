import { test, expect, primary } from './browser'
import type { Page } from 'playwright'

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
  expect(mid.alpha).toBeCloseTo(1 - 1.9 * (150 / 417 - 0.05), 2)
  await expect(p.locator('.app')).toHaveClass(/with-library/)
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 417, width: 786 })
  await expect(p.getByLabel('Search Archive')).toBeFocused()
  await p.locator('.library-button').filter({ hasText: 'Spaces' }).click()
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 736, width: 786 })
  await d.snap(info.outputPath('library-paged.png'))
  expect(await d.guest('[innerWidth,innerHeight]')).toEqual(original)
  expect(await d.guest('sizes')).toEqual([])
  await p.getByText('Archived Tabs', { exact: true }).click()
  await expect(p.getByLabel('Search Archive')).toBeFocused()
  await p.mouse.move(100, 300)
  await p.mouse.wheel(235, 0)
  await expect(p.locator('.library')).toHaveCount(0)
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 228, width: 786 })
  expect(await d.guest('sizes')).toEqual([])
  await d.guestKey('S', [primary])
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
  await d.guestKey('L', [primary, 'shift'])
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 417, width: 1004 })
  await p.keyboard.press('Escape')
  await expect.poll(() => frame.boundingBox()).toMatchObject({ x: 10, width: 1004 })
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

async function phase(
  d: import('./browser').Desktop,
  name: import('../../src/shared/bridge').Events['scrollPhase'],
) {
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((window, name) => window.webContents.send('arc:notice:scrollPhase', name), name)
  await d.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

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
  await phase(d, 'begin')
  await wheel(p, '.sidebar', 208)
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
  await phase(d, 'end')
  await phase(d, 'momentum')
  await wheel(p, '.sidebar', 850)
  await phase(d, 'stop')
  await expect(edge).toHaveCount(0)
  await expect(draft).toHaveCount(0)
  await phase(d, 'begin')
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
  await phase(d, 'end')
  await expect(draft).toBeVisible()
  await expect(draft.getByLabel('Space name', { exact: true })).toBeFocused()
  expect((await d.snapshot()).spaces).toHaveLength(2)
  await draft.getByRole('button', { name: 'Cancel' }).click()
  await expect(p.locator('.space-name')).toHaveText('Work')
})
