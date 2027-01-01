import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Locator } from '@playwright/test'
import { test, expect, mod, primary, type Desktop } from './browser'
import { createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { THEMES } from '../../src/shared/themes'
import { nativeCaptureAvailable } from './windowCapture'
import { buildFixture } from './macFixture'
import { expectPageOrigin } from './pageOrigin'

// Use the same two Favorites, three folders, two tabs and window size
// as the pinning film. The actual page and its title come from loopback.
async function journal(d: Desktop, more = 0, insideFolder = 0, scrollers?: 'Always' | 'WhenScrolling') {
  const data = createWorkspace()
  const space = data.spaces[0]
  const spaceId = space.id
  data.items = {}
  space.theme = THEMES.Graphite
  space.pinned = []
  data.onboarded = true
  data.settings.devLocalhost = false
  for (const [title, host] of [
    ['YouTube', 'youtube.com'],
    ['Google Calendar', 'calendar.google.com'],
  ]) {
    const tab = openTab(data, 'https://' + host + '/', { zone: 'favorites', spaceId }, title, false)
    tab.sleeping = true
  }
  for (const name of ['Interesting Finds', 'Dinner Ideas', 'Family Trip']) {
    const folder = newFolder(name)
    folder.open = name === 'Family Trip'
    data.items[folder.id] = folder
    space.pinned.push(folder.id)
    if (name === 'Interesting Finds' && insideFolder) {
      for (let i = 0; i < insideFolder; i++) {
        openTab(
          data,
          d.url + 'saved/' + i,
          { spaceId, zone: 'pinned', folderId: folder.id },
          'Saved article ' + i,
          false,
        ).sleeping = true
      }
      folder.open = false
    }
  }
  const today = { spaceId, zone: 'today' as const }
  openTab(data, d.url, today, 'Hotel de Russie', false)
  for (let i = 0; i < more; i++) {
    const extra = openTab(
      data,
      d.url + 'archive/' + i,
      { ...today, index: i + 1 },
      'Article ' + i,
      false,
    )
    extra.sleeping = true
  }
  openTab(data, d.url + 'hotels', { ...today, index: more + 1 }, 'Top 10 Hotels in Rome')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch('.', undefined, { scrollers })
  const p = d.page
  await d.ready('A postcard from Rome')
  await d.guest('document.title = "Top 10 Hotels in Rome"')
  await p.mouse.move(700, 355)
  await expect(p.locator('.side-row.current')).toContainText('Top 10 Hotels')
  return p
}

test('the sidebar keeps the measured address, tile and tab frames before and after pinning a tab', async ({
  desktop: d,
}, info) => {
  const p = await journal(d)
  const rows = p.locator('.side-row')
  const boxes = () =>
    p
      .locator('.sidebar .address,.favorite,.space-heading,.side-row,.rule i,.sidebar-footer')
      .evaluateAll((els) =>
        els.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height]
        }),
      )
  await d.snap(info.outputPath('pinning-start.png'))
  const hairline = await p.evaluate(() => (devicePixelRatio >= 1.5 ? 0.5 : 1))
  expect(await boxes()).toEqual([
    [8, 46, 212, 36],
    [8, 90, 102, 47],
    [118, 90, 102, 47],
    [8, 145, 212, 36],
    [8, 186, 212, 36],
    [8, 227, 212, 36],
    [8, 268, 212, 36],
    [18, 315 - hairline, 192, hairline],
    [8, 326, 212, 36],
    [8, 367, 212, 36],
    [8, 408, 212, 36],
    [8, 590, 212, 50],
  ])
  const web = p.locator('.page-frame.visible webview')
  expect(await web.boundingBox()).toEqual({ x: 228, y: 10, width: 786, height: 620 })
  await p.mouse.move(98, 426)
  await p.mouse.down()
  await p.mouse.move(104, 286, { steps: 12 })
  await expect(p.locator('.drag-preview')).toBeVisible()
  await p.mouse.up()
  const nested = rows.filter({ hasText: 'Top 10 Hotels' })
  await expect(p.locator('.pinned .current')).toContainText('Top 10 Hotels')
  await p.mouse.move(700, 355)
  await d.snap(info.outputPath('pinning-end.png'))
  expect(await nested.boundingBox()).toEqual({ x: 24, y: 309, width: 196, height: 36 })
  expect((await p.locator('.new-tab').boundingBox())?.y).toBe(367)
  expect(await web.boundingBox()).toEqual({ x: 228, y: 10, width: 786, height: 620 })
})

test('the tab scrollbar follows the Mac setting, leaves the rows in place as it fades and can be dragged', async ({
  desktop: d,
}, info) => {
  const p = await journal(d, 18, 0, 'Always')
  const box = p.locator('.space-scroll')
  const viewport = p.locator('.tab-viewport')
  const owner = await d.app.browserWindow(p)
  const setLegacy = (legacyScrollers: boolean) =>
    owner.evaluate((w, legacyScrollers) => {
      w.webContents.send('arc:notice:appearance', { dark: false, systemDark: false, legacyScrollers })
    }, legacyScrollers)
  const row = p.locator('.side-row.folder').first()
  const gutter = () => box.evaluate((el) => el.getBoundingClientRect().width - el.clientWidth)
  const width = () => row.evaluate((el) => el.getBoundingClientRect().width)
  const opacity = () =>
    box.evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--tab-scroll-opacity')))
  const offset = () => box.evaluate((el) => el.scrollTop)
  if (process.platform !== 'darwin') await setLegacy(true)
  await expect(viewport).toHaveAttribute('data-legacy-scrollers', 'true')
  await expect(box).toHaveClass(/overflowing/)
  await expect.poll(width).toBe(204)
  expect(await gutter()).toBe(10)
  expect(await opacity()).toBe(0.5)
  await box.evaluate((el) => {
    el.scrollTop = 0
  })
  const always = info.outputPath('sidebar-scroll-always.png')
  await d.snap(always)
  const rect = (await box.boundingBox())!
  const x = rect.x + rect.width - 5
  const y = rect.y + 35
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x, y + 110, { steps: 6 })
  await p.mouse.up()
  await expect.poll(offset).toBeGreaterThan(180)
  expect((await p.locator('.sidebar').boundingBox())!.width).toBe(228)
  await p.mouse.move(700, 300)
  const before = await offset()
  await expect(viewport).toHaveClass(/above/)
  await expect(viewport).toHaveClass(/below/)
  await setLegacy(false)
  await expect(viewport).not.toHaveAttribute('data-legacy-scrollers', 'true')
  await expect.poll(width).toBe(212)
  expect(await gutter()).toBe(8)
  expect(await offset()).toBe(before)
  await expect(viewport).toHaveClass(/above/)
  await expect(viewport).toHaveClass(/below/)
  await box.evaluate((el) => {
    el.scrollTop = 0
  })
  await expect.poll(opacity, { intervals: [20] }).toBe(0.49)
  await d.snap(info.outputPath('sidebar-scroll-overlay.png'))
  await expect.poll(opacity).toBe(0)
  expect(await width()).toBe(212)
  const hidden = info.outputPath('sidebar-scroll-hidden.png')
  await d.snap(hidden)
  if (nativeCaptureAvailable) {
    // At the same scroll offset, only the legacy knob should change
    // these pixels. Leave the last three points clear of the content.
    const columns = await d.app.evaluate(
      ({ nativeImage }, { always, hidden }) => {
        const first = nativeImage.createFromPath(always)
        const width = first.getSize().width
        const scale = width / 1024
        const before = first.toBitmap()
        const after = nativeImage.createFromPath(hidden).toBitmap()
        const changes: number[] = []
        for (let x = 218; x < 228; x++) {
          const i = (Math.floor(210 * scale) * width + Math.floor((x + 0.5) * scale)) * 4
          if (Math.abs(before[i + 1] - after[i + 1]) > 50) changes.push(x)
        }
        return changes
      },
      { always, hidden },
    )
    expect(columns).toEqual([220, 221, 222, 223, 224])
  }
  await setLegacy(true)
  await expect.poll(width).toBe(204)
  await owner.dispose()
})

test('closing a long folder clears both scroll hairlines and the extra space below the last row', async ({
  desktop: d,
}) => {
  const p = await journal(d, 0, 24)
  const folder = p.locator('.side-row.folder').filter({ hasText: 'Interesting Finds' })
  const box = p.locator('.space-scroll')
  const viewport = p.locator('.tab-viewport')
  const edges = () =>
    viewport.evaluate((el) =>
      ['::before', '::after'].map((pseudo) => getComputedStyle(el, pseudo).opacity),
    )
  const fits = async () => {
    await expect.poll(edges).toEqual(['0', '0'])
    await expect(box).not.toHaveClass(/overflowing/)
    await expect
      .poll(() => box.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight]))
      .toEqual([0, 0])
    await expect(viewport).not.toHaveClass(/above|below/)
    expect(await box.evaluate((el) => el.getBoundingClientRect().width - el.clientWidth)).toBe(0)
    expect((await folder.boundingBox())!.width).toBe(212)
  }
  await fits()
  for (const scrolled of [false, true]) {
    await folder.click()
    await expect(box).toHaveClass(/overflowing/)
    await expect.poll(edges).toEqual(['0', '1'])
    if (scrolled) {
      // Keep enough of the folder visible to collapse it with the mouse.
      await box.evaluate((el) => {
        el.scrollTop = 9
      })
      await expect.poll(edges).toEqual(['1', '1'])
    }
    await folder.click()
    await fits()
  }
})

test('only tab rows move, New Tab takes and returns the selection, and a manual gesture interrupts the reveal', async ({
  desktop: d,
}, info) => {
  const p = await journal(d, 40)
  const box = p.locator('.space-scroll')
  const viewport = p.locator('.tab-viewport')
  const last = p.locator('.side-row.tab').last()
  const fresh = p.locator('.side-row.new-tab')
  const jump = p.getByRole('button', { name: 'Scroll to Current Tab' })
  const bottom = async () => {
    const b = (await last.boundingBox())!
    return b.y + b.height
  }
  const fixed = () =>
    p
      .locator('.favorite,.space-heading,.sidebar-footer')
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().y))
  const scrollTop = () => box.evaluate((node) => node.scrollTop)
  await expect.poll(bottom).toBe(590)
  expect(await fixed()).toEqual([90, 90, 145, 590])
  const active = (await d.snapshot()).spaces[0].activeId
  await box.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect.poll(bottom).toBe(590 - 121)
  await expect(viewport).toHaveClass(/above/)
  await expect(viewport).not.toHaveClass(/below/)
  await d.snap(info.outputPath('sidebar-last.png'))
  await d.guestKey('T', [primary])
  await expect(fresh).toHaveAttribute('aria-pressed', 'true')
  await expect(last).toHaveAttribute('aria-pressed', 'false')
  const top = (await box.boundingBox())!.y
  await expect.poll(async () => (await fresh.boundingBox())?.y).toBe(top)
  expect((await d.snapshot()).spaces[0].activeId).toBe(active)
  await expect(jump).toHaveClass(/down/)
  await expect(viewport).toHaveClass(/below/)
  await d.snap(info.outputPath('sidebar-new.png'))
  await p.keyboard.press('Escape')
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(bottom).toBe(590)
  await expect(jump).toHaveCount(0)
  const end = await scrollTop()
  await d.guestKey('L', [primary])
  await expect(p.locator('.command input')).toBeFocused()
  expect(await scrollTop()).toBe(end)
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  // An in-flight automatic scroll yields to the next user scroll.
  await box.evaluate((el) => {
    const trigger = document.querySelector<HTMLElement>('.new-tab')!
    trigger.click()
    return new Promise<void>((done) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          el.dispatchEvent(new WheelEvent('wheel', { deltaY: -31, bubbles: true }))
          el.scrollTop = 460
          done()
        }),
      ),
    )
  })
  await expect(fresh).toHaveAttribute('aria-pressed', 'true')
  await d.snap(info.outputPath('sidebar-override.png'))
  expect(await scrollTop()).toBe(460)
  await p.keyboard.press('Escape')
  await expect.poll(bottom).toBe(590)
  await box.evaluate((el) => (el.scrollTop = 0))
  await expect(jump).toHaveClass(/down/)
  await expect(viewport).not.toHaveClass(/above/)
  await jump.click()
  await expect.poll(bottom).toBe(590)
  expect(await fixed()).toEqual([90, 90, 145, 590])
})
test('a page opened behind the current one scrolls into view and the jump button keeps the active page', async ({
  desktop: d,
}) => {
  const p = await journal(d, 40)
  const box = p.locator('.space-scroll')
  await box.evaluate((el) => (el.scrollTop = 0))
  await p.locator('.side-row.tab').first().click()
  await d.ready('Hotel de Russie')
  await box.evaluate((el) => (el.scrollTop = el.scrollHeight))
  const jump = p.getByRole('button', { name: 'Scroll to Current Tab' })
  await expect(jump).toHaveClass(/up/)
  await d.guestClick('#link', [primary])
  const next = p.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' })
  await expect(next).toHaveCount(1)
  const top = (await box.boundingBox())!.y
  await expect.poll(async () => (await next.boundingBox())!.y).toBe(top)
  await expect(p.locator('.side-row.current')).toContainText('Hotel de Russie')
  await expect(jump).toHaveClass(/up/)
  await jump.click()
  await expect.poll(async () => (await p.locator('.side-row.current').boundingBox())!.y).toBe(top)
  await expect(jump).toHaveCount(0)
})

const command = (d: Desktop, id: string) =>
  d.page.evaluate((id) => window.arc.request('command', { id }), id)

test('Reveal gives the field the keys, wraps through visible rows and keeps a folder in focus as it opens', async ({
  desktop: d,
}, info) => {
  const p = await journal(d)
  const ring = p.locator('#sidebar-key-target')
  const field = p.getByRole('textbox', { name: 'Search Sidebar' })
  const reveal = async () => {
    await command(d, 'reveal')
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('placeholder', 'Search...')
    await expect(ring).toHaveAccessibleName('Top 10 Hotels in Rome')
  }
  await reveal()
  const active = (await d.snapshot()).spaces[0].activeId
  const step = async (key: string, name: string) => {
    await field.press(key)
    await expect(ring).toHaveAccessibleName(name)
    await expect(field).toBeFocused()
  }
  await step('ArrowDown', 'YouTube')
  await step('ArrowDown', 'Google Calendar')
  await step('ArrowDown', 'Interesting Finds')
  await step('Enter', 'Interesting Finds')
  await expect(ring).toHaveAttribute('aria-expanded', 'true')
  await step('Enter', 'Interesting Finds')
  await expect(ring).toHaveAttribute('aria-expanded', 'false')
  await d.snap(info.outputPath('sidebar-ring.png'))
  await step('ArrowUp', 'Google Calendar')
  await step('ArrowUp', 'YouTube')
  await step('ArrowUp', 'Top 10 Hotels in Rome')
  await step('ArrowUp', 'Hotel de Russie')
  await step('ArrowUp', 'New Tab')
  await step('ArrowUp', 'Family Trip')
  expect((await d.snapshot()).spaces[0].activeId).toBe(active)
  await field.press('Escape')
  await expect(ring).toHaveCount(0)
  await expect(p.locator('.sidebar .address')).toContainText('127.0.0.1')
  await expect.poll(() => d.guest('document.hasFocus()')).toBeTruthy()
  await reveal()
  await field.press('h')
  const input = p.locator('.command input')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('h')
  expect((await p.locator('.command').boundingBox())!.x).toBe(8)
  await expect(ring).toHaveCount(0)
  // Reopen immediately as Chromium is returning focus to the guest.
  for (let n = 0; n < 3; n++) {
    if (n) {
      await field.press('h')
      await expect(input).toBeFocused()
    }
    await input.press('Escape')
    await reveal()
  }
  await d.guestClick('input')
  await expect(ring).toHaveCount(0)
  await expect.poll(() => d.guest('document.activeElement.tagName')).toBe('INPUT')
  await reveal()
  await p.mouse.click(28, 490)
  await expect(ring).toHaveCount(0)
  await reveal()
  await step('ArrowUp', 'Hotel de Russie')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(ring).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await expect(p.locator('.side-row.current')).toHaveAccessibleName('Hotel de Russie')
})

test('Reveal scrolls to an off-screen row, and with the toolbar visible leaves the keys on the page', async ({
  desktop: d,
}) => {
  const p = await journal(d, 32)
  const box = p.locator('.space-scroll')
  const current = p.locator('.side-row.current')
  const field = p.getByRole('textbox', { name: 'Search Sidebar' })
  await box.evaluate((el) => (el.scrollTop = 0))
  await d.guestKey('Space', ['control'])
  await expect(field).toBeFocused()
  await expect.poll(async () => (await current.boundingBox())?.y).toBe(554)
  await field.press('ArrowDown')
  await expect(p.locator('#sidebar-key-target')).toHaveAccessibleName('YouTube')
  await field.press('Escape')
  await command(d, 'toolbar')
  await expect(p.locator('.sidebar .address')).toHaveCount(0)
  await box.evaluate((el) => (el.scrollTop = 0))
  await command(d, 'reveal')
  await expect.poll(async () => (await current.boundingBox())?.y).toBe(554)
  await expect(field).toHaveCount(0)
  await expect(p.locator('#sidebar-key-target')).toHaveCount(0)
  await expect.poll(() => d.guest('document.hasFocus()')).toBeTruthy()
})

test('with the sidebar hidden, Control-Space toggles a temporary overlay and keeps the page width', async ({
  desktop: d,
}) => {
  const p = await journal(d, 18)
  const root = p.locator('.app')
  await command(d, 'sidebar')
  await expect(root).toHaveClass(/sidebar-hidden/)
  const web = p.locator('.page-frame.active webview')
  await expect.poll(async () => (await web.boundingBox())?.width).toBe(1004)
  const toggle = () => d.guestKey('Space', ['control'])
  async function open() {
    await toggle()
    await expect(root).toHaveClass(/\bedge\b/)
    await expect(p.locator('#sidebar-key-target')).toHaveCount(0)
    await expect(p.locator('.side-row.current')).toBeInViewport()
    expect((await web.boundingBox())?.width).toBe(1004)
  }
  await open()
  await toggle()
  await expect(root).not.toHaveClass(/\bedge\b/)
  await open()
  await d.guestKey('Escape')
  await expect(root).not.toHaveClass(/\bedge\b/)
  await open()
  await d.guestClick('input')
  await expect(root).not.toHaveClass(/\bedge\b/)
  expect(await d.guest('document.activeElement.tagName')).toBe('INPUT')
  await open()
  const stamp = performance.now()
  await expect(root).not.toHaveClass(/\bedge\b/, { timeout: 5200 })
  expect(performance.now() - stamp).toBeGreaterThan(2350)
  await expect(root).toHaveClass(/sidebar-hidden/)
})

test('a held tab opens on the plain press and bounces to 99.2 percent while modifiers preserve the selection', async ({
  desktop: d,
}) => {
  const p = await journal(d)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const first = p.locator('.side-row.tab').first()
  const last = p.locator('.side-row.tab').last()
  const animation = (row: typeof first) =>
    row.evaluate((el) => {
      const press = el.getAnimations().find((a) => a.id === 'sidebar-press')!
      press.pause()
      press.currentTime = 116
      const peak = Number(getComputedStyle(el).scale)
      press.finish()
      return { peak, end: Number(getComputedStyle(el).scale) }
    })
  await p.mouse.move(94, 381)
  await p.mouse.down()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  const sample = await animation(first)
  expect(sample.peak).toBeCloseTo(0.9907, 4)
  expect(sample.end).toBeCloseTo(0.992, 4)
  await d.ready('Hotel de Russie')
  await p.mouse.up()
  await expect(first).toHaveCSS('scale', 'none')
  await p.keyboard.down(mod)
  await p.mouse.move(98, 426)
  await p.mouse.down()
  await expect(last).toHaveAttribute('aria-pressed', 'false')
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.up()
  await p.keyboard.up(mod)
  await expect(p.locator('.side-row.multi')).toHaveCount(2)
  await p.mouse.move(94, 422)
  await p.mouse.down()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(97, 409)
  await expect(p.locator('.drag-preview')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(61, 114)
  await p.mouse.down()
  const favorite = await animation(p.locator('.favorite').first())
  expect(favorite.peak).toBeCloseTo(0.9884, 4)
  expect(favorite.end).toBeCloseTo(0.99, 4)
  // Cancel the lift without navigating to an external site.
  await p.mouse.move(50, 130)
  await expect(p.locator('.drag-preview')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  // Hold the button down until the tile has sprung back. The click
  // synthesized on release still belongs to the cancelled lift.
  await p
    .locator('.favorite')
    .first()
    .evaluate(async (el) => {
      const press = el.getAnimations().find((a) => a.id === 'sidebar-press')
      if (press) await press.finished.catch(() => {})
    })
  await p.mouse.up()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.move(111, 200)
  await p.mouse.down()
  expect(
    await p
      .locator('.side-row.folder')
      .first()
      .evaluate((el) => el.getAnimations().some((a) => a.id === 'sidebar-press')),
  ).toBeFalsy()
  await p.mouse.up()
  await p.mouse.click(120, 500)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.mouse.move(93, 422)
  await p.mouse.down()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  expect(
    await last.evaluate((el) => el.getAnimations().some((a) => a.id === 'sidebar-press')),
  ).toBeFalsy()
  await p.mouse.up()
})

test('a held drag scrolls the rows in either direction, stops by Favorites and cancels without dropping', async ({
  desktop: d,
}) => {
  const p = await journal(d, 28)
  const view = p.locator('.space-scroll')
  const last = p.locator('.side-row.tab').last()
  const offset = () => view.evaluate((node) => node.scrollTop)
  const start = await offset()
  expect(start).toBeGreaterThan(500)
  const { x, y } = (await last.boundingBox())!
  await p.mouse.move(x + 65, y + 18)
  await p.mouse.down()
  await p.mouse.move(x + 70, y + 12)
  await p.mouse.move(80, 184)
  await expect.poll(offset).toBeLessThan(start - 160)
  const top = await offset()
  await p.mouse.move(72, 588)
  await expect.poll(offset).toBeGreaterThan(top + 95)
  await p.mouse.move(60, 112)
  await expect(p.locator('.drag-preview.favorite-drag')).toHaveCount(1)
  const still = await offset()
  await view.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  )
  expect(await offset()).toBe(still)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.drag-preview')).toHaveCount(0)
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  expect((await d.snapshot()).profiles[0].favorites).toHaveLength(2)
})

test('the current-tab disc follows the row title, changes size under the pointer and hides before a 200 ms reveal', async ({
  desktop: d,
}, info) => {
  const p = await journal(d, 40)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const box = p.locator('.space-scroll')
  const jump = p.getByRole('button', { name: 'Scroll to Current Tab' })
  const row = p.locator('.side-row.current')
  const top = () => box.evaluate((el) => el.scrollTop)
  const end = await top()
  await box.evaluate((el) => (el.scrollTop = 0))
  await expect(jump).toHaveClass(/down/)
  await expect(jump).toHaveAttribute('data-tip', (await row.getAttribute('aria-label'))!)
  await d.guest('document.title="The courtyard of the hotel"')
  await expect(jump).toHaveAttribute('data-tip', 'The courtyard of the hotel')
  await d.snap(info.outputPath('jump-rest.png'))
  const rest = (await jump.boundingBox())!
  const frame = (await box.boundingBox())!
  expect(rest.width).toBe(28)
  expect(rest.height).toBe(28)
  expect(rest.y + rest.height).toBeCloseTo(frame.y + frame.height - 5)
  expect(rest.x + rest.width / 2).toBeCloseTo(frame.x + frame.width / 2)
  await jump.hover()
  await expect(jump).toHaveCSS('scale', '1.07')
  await expect(p.getByRole('tooltip')).toContainText('The courtyard of the hotel')
  await d.snap(info.outputPath('jump-hover.png'))
  await p.mouse.down()
  await expect(jump).toHaveCSS('scale', '0.93')
  await d.snap(info.outputPath('jump-held.png'))
  const mark = new Date()
  await p.clock.install({ time: mark })
  await p.clock.pauseAt(new Date(mark.getTime() + 1500))
  await p.mouse.up()
  await expect(jump).toHaveCount(0)
  await p.clock.runFor(100)
  expect(await top()).toBeLessThan(end)
  expect(await top()).toBeGreaterThan(end * 0.83)
  await p.clock.runFor(120)
  expect(await top()).toBe(end)
  // Keyboard, scrollbar and assistive actions may change the offset
  // without a wheel or pointerdown on the sidebar.
  await box.evaluate((el) => (el.scrollTop = 0))
  await expect(jump).toHaveCount(1)
  await jump.evaluate((el) => (el as HTMLElement).click())
  await p.clock.runFor(112)
  expect(await top()).toBeGreaterThan(end * 0.83)
  await box.evaluate((el) => (el.scrollTop = 7))
  await p.clock.runFor(120)
  expect(await top()).toBe(7)
  await expect(jump).toHaveCount(1)
  await p.clock.resume()
  await box.evaluate((el) => (el.scrollTop = 0))
  await expect(jump).toHaveCount(1)
  await jump.evaluate((el) => {
    ;(el as HTMLElement).click()
    document
      .querySelector('.space-scroll')!
      .dispatchEvent(new WheelEvent('wheel', { deltaY: -4, bubbles: true }))
  })
  await expect(jump).toHaveCount(1)
  expect(await top()).toBe(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await jump.click()
  expect(await top()).toBe(end)
  await expect(jump).toHaveCount(0)
})

test('native window buttons return to the header baseline after setup and each reveal', async ({
  desktop: d,
}, info) => {
  test.skip(
    process.platform !== 'darwin' || !nativeCaptureAvailable,
    'Requires a hosted Mac window capture',
  )
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.mouse.move(560, 320)
  const root = p.locator('.app')
  const path = buildFixture(d)
  const hover = (over: boolean) =>
    d.app.evaluate(
      (_electron, { path, over }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        return req(path).headerHover(over)
      },
      { path, over },
    )
  const measure = async (label: string) => {
    await expect.poll(() => hover(false)).toBe(true)
    const resting = info.outputPath('resting-buttons-' + label + '.png')
    await d.snap(resting)
    expect(await hover(true)).toBe(true)
    const file = info.outputPath('window-buttons-' + label + '.png')
    await d.snap(file)
    const width = await p.evaluate(() => innerWidth)
    const result = await d.app.evaluate(
      ({ nativeImage }, { file, width, resting }) => {
        const image = nativeImage.createFromPath(file)
        const size = image.getSize()
        const pixels = image.toBitmap()
        const scale = size.width / width
        const muted = nativeImage.createFromPath(resting).toBitmap()
        const samples = [0, 1, 2].map(() => ({ n: 0, x: 0, y: 0 }))
        for (let y = 0; y < 44 * scale; y++)
          for (let x = 0; x < 82 * scale; x++) {
            const i = (y * size.width + x) * 4
            const b = pixels[i],
              g = pixels[i + 1],
              r = pixels[i + 2]
            const button =
              r > 190 && r - g > 65 && g < 169 && b < 169
                ? 0
                : r > 170 && g > 120 && b < 75
                  ? 1
                  : g > 120 && g - r > 60 && g - b > 37
                    ? 2
                    : -1
            if (button === -1) continue
            samples[button].n++
            samples[button].x += (x + 0.5) / scale
            samples[button].y += (y + 0.5) / scale
          }
        return {
          tahoe: parseInt(process.getSystemVersion(), 10) >= 26,
          buttons: samples.map(({ n, x, y }) => {
            const cx = x / n
            const cy = y / n
            const at = (offset: number) => {
              const i = 4 * (Math.floor((cy + offset) * scale) * size.width + Math.floor(cx * scale))
              return Array.from(muted.subarray(i, i + 3))
            }
            // Sample inside both halves of the resting disc and on
            // the paint just outside it. A clear header is also gray.
            const contrast = (offset: number) =>
              at(offset).reduce((sum, v, j) => sum + Math.abs(v - at(Math.sign(offset) * 10)[j]), 0) / 3
            return { n, x: cx, y: cy, color: at(0), top: contrast(-4), bottom: contrast(4) }
          }),
        }
      },
      { file, width, resting },
    )
    for (const [i, button] of result.buttons.entries()) {
      expect(button.n, label).toBeGreaterThan(50)
      expect(Math.abs(button.y - 24), label).toBeLessThan(0.55)
      expect(Math.max(...button.color) - Math.min(...button.color), label).toBeLessThan(62)
      expect(button.top, label).toBeGreaterThan(9)
      expect(button.bottom, label).toBeGreaterThan(9)
      if (result.tahoe || !i) expect(Math.abs(button.x - 20 - i * 23), label).toBeLessThan(0.55)
    }
  }
  await measure('setup')
  await command(d, 'sidebar')
  await expect(root).toHaveClass(/sidebar-hidden/)
  await command(d, 'reveal')
  await expect(root).toHaveClass(/\bedge\b/)
  await expect.poll(() => hover(true)).toBe(false)
  await expect(p.locator('.window-header .lights button')).toHaveCount(3)
  await command(d, 'sidebar')
  await expect(root).not.toHaveClass(/sidebar-hidden/)
  await measure('restored')
})
test('the floating window controls travel with the sidebar and light up as a group', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.mouse.move(560, 320)
  await command(d, 'sidebar')
  await command(d, 'reveal')
  const lights = p.locator('.window-header .lights button')
  await expect(lights).toHaveCount(3)
  // After three seconds a keyboard reveal retreats unless the pointer
  // has entered it. Hold it in a neutral spot while capturing the window.
  await p.locator('.sidebar').hover({ position: { x: 90, y: 24 } })
  await d.snap(info.outputPath('window-buttons-floating.png'))
  const buttons = () =>
    lights.evaluateAll((list) =>
      list.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return { x: x + width / 2, y: y + height / 2, color: getComputedStyle(button).backgroundColor }
      }),
    )
  const quiet = await buttons()
  expect(quiet.map(({ x, y }) => [x, y])).toEqual([
    [25, 29],
    [47.5, 29],
    [70, 29],
  ])
  expect(new Set(quiet.map((b) => b.color)).size).toBe(1)
  await lights.first().hover()
  await expect
    .poll(async () => (await buttons()).map((b) => b.color))
    .toEqual(['rgb(255, 94, 89)', 'rgb(255, 189, 46)', 'rgb(40, 200, 64)'])
  await p.mouse.move(95, 29)
  await expect.poll(buttons).toEqual(quiet)
})

async function pauseSlide(root: Locator, at: number) {
  await root.evaluate((el, time) => {
    const side = el.querySelector('.sidebar')!,
      pane = el.querySelector('.panes')!
    const watch = new MutationObserver(() => {
      const slide = side
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'transform')
      if (!slide) return
      watch.disconnect()
      for (const a of [...side.getAnimations(), ...pane.getAnimations()]) {
        if (a instanceof CSSTransition) {
          a.pause()
          a.currentTime = time
        }
      }
    })
    watch.observe(el, { attributes: true, attributeFilter: ['class'] })
  }, at)
}

test('grabbing the divider during Show Sidebar follows its painted edge instead of the final width', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const root = p.locator('.app')
  const side = p.locator('.sidebar')
  await p.mouse.move(640, 349)
  await p.keyboard.press(mod + '+s')
  await expect(root).toHaveClass(/sidebar-hidden/)
  await expect(side).toHaveCSS('visibility', 'hidden')
  await pauseSlide(root, 1000 / 60)
  await p.keyboard.press(mod + '+s')
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  await expect(root).toHaveClass(/sidebar-toggling/)
  await grip.hover()
  const bounds = (await grip.boundingBox())!
  expect(bounds.x).toBeLessThan(112)
  await p.mouse.down()
  expect((await grip.boundingBox())!.x).toBeCloseTo(bounds.x, 0)
  await p.mouse.move(38, bounds.y + bounds.height / 2, { steps: 5 })
  await p.mouse.up()
  await expect(root).toHaveClass(/sidebar-hidden/)
  await expect(root).not.toHaveClass(/sidebar-toggling/)
  await pauseSlide(root, 1000 / 60)
  await p.keyboard.press(mod + '+s')
  await expect(grip).toHaveAttribute('aria-valuenow', '228')
  // A press that ends without any motion resumes the remaining slide.
  await grip.click()
  await expect(root).not.toHaveClass(/sidebar-toggling/)
  await expect(side).toHaveCSS('transform', 'none')
  expect((await side.boundingBox())!.x).toBe(0)
})

test('Toggle Sidebar carries all three window controls with the header in both directions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.mouse.move(755, 473)
  const root = p.locator('.app'),
    side = p.locator('.sidebar')
  const path = process.platform === 'darwin' ? buildFixture(d) : undefined
  const native = () =>
    d.app.evaluate((_electron, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return req(path).headerHover(false)
    }, path!)
  if (path) await expect.poll(native).toBe(true)
  const width = (await side.boundingBox())!.width
  for (const hide of [true, false]) {
    // Pause both CSS transitions before even a slow runner can miss the
    // short opening sample. Still use the normal page keyboard shortcut.
    await pauseSlide(root, 0.01)
    await d.guestKey('S', [primary])
    await expect
      .poll(() => side.evaluate((el) => el.getAnimations().some((a) => a.playState === 'paused')))
      .toBe(true)
    if (path) await expect.poll(native).toBe(false)
    const buttons = side.locator('.window-header .lights button')
    await expect(buttons).toHaveCount(3)
    const sample = (time: number) =>
      root.evaluate((el, time) => {
        const side = el.querySelector('.sidebar')!,
          pane = el.querySelector('.panes')!
        const active = [...side.getAnimations(), ...pane.getAnimations()].filter(
          (a) => a.playState === 'paused',
        )
        for (const a of active) a.currentTime = time
        const area = side.getBoundingClientRect()
        const buttons = [...side.querySelectorAll('.window-header .lights button')].map((button) => {
          const r = button.getBoundingClientRect()
          return [r.x + r.width / 2 - area.x, r.y + r.height / 2]
        })
        return {
          durations: active.map((a) => a.effect!.getTiming().duration),
          buttons,
          x: area.x,
          page: pane.getBoundingClientRect().x,
        }
      }, time)
    // Arc at 60 Hz, following the page edge across four runs in
    // each direction. Showing starts more slowly than hiding.
    for (const [time, progress] of [
      [0.01, 0],
      [1000 / 60, hide ? 0.43 : 0.3],
      [2000 / 60, hide ? 0.72 : 0.69],
      [3000 / 60, 0.89],
      [4000 / 60, 0.97],
      [5000 / 60, 1],
    ]) {
      const shape = await sample(time)
      expect(shape.durations.length).toBeGreaterThanOrEqual(2)
      expect(shape.durations.every((d) => d === 85)).toBe(true)
      for (const [i, [x, y]] of shape.buttons.entries()) {
        expect(x).toBeCloseTo(20 + i * 23, 1)
        expect(y).toBeCloseTo(24, 1)
      }
      const amount = hide ? progress : 1 - progress
      expect(Math.abs(shape.x + width * amount)).toBeLessThan(3)
      expect(Math.abs(shape.page - (width - (width - 10) * amount))).toBeLessThan(3)
      await expectPageOrigin(d, Math.round(shape.page))
    }
    await sample(hide ? 2 : 43)
    await d.snap(info.outputPath('sidebar-toggle-' + (hide ? 'hide' : 'show') + '.png'))
    await root.evaluate((el) => {
      for (const part of el.querySelectorAll(':scope > .sidebar, :scope > .panes'))
        for (const a of part.getAnimations()) if (a.playState === 'paused') a.finish()
    })
    await expect(root).not.toHaveClass(/sidebar-toggling/)
    await expect(side).toHaveCSS('visibility', hide ? 'hidden' : 'visible')
    if (path) await expect.poll(native).toBe(!hide)
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await command(d, 'sidebar')
  await expect(side).toHaveCSS('visibility', 'hidden')
  await command(d, 'sidebar')
  await expect(side).toHaveCSS('visibility', 'visible')
  await expect(root).not.toHaveClass(/sidebar-toggling/)
  if (path) await expect.poll(native).toBe(true)
})

test('a Space swipe hides either tab scrollbar without moving the rows or losing the scroll position', async ({
  desktop: d,
}) => {
  const p = await journal(d, 18, 0, 'Always')
  const owner = await d.app.browserWindow(p)
  try {
    for (const legacy of [true, false]) {
      await owner.evaluate((win, legacyScrollers) => {
        win.webContents.send('arc:notice:appearance', {
          dark: false,
          systemDark: false,
          legacyScrollers,
        })
      }, legacy)
      const viewport = p.locator('.tab-viewport')
      await expect
        .poll(() => viewport.evaluate((el) => el.hasAttribute('data-legacy-scrollers')))
        .toBe(legacy)
      const box = p.locator('.space-scroll')
      await expect(box).toHaveClass(/overflowing/)
      const measured = await box.evaluate((el: HTMLElement) => {
        el.scrollTop = 137
        el.dispatchEvent(new Event('scroll'))
        const read = () => ({
          opacity: Number(getComputedStyle(el).getPropertyValue('--tab-scroll-opacity')),
          width: el.querySelector('.side-row.folder')!.getBoundingClientRect().width,
          top: el.scrollTop,
          gutter: el.offsetWidth - el.clientWidth,
        })
        const before = read()
        // Record the same frame the wheel event produces, before cancellation settles.
        const wheel = new WheelEvent('wheel', { deltaX: 9, bubbles: true, cancelable: true })
        el.dispatchEvent(wheel)
        return {
          before,
          during: read(),
          taken: wheel.defaultPrevented,
          sliding: !!el.closest('.space-sliding'),
        }
      })
      expect(measured.taken && measured.sliding).toBe(true)
      expect(measured.before.opacity).toBeCloseTo(legacy ? 0.5 : 0.49, 2)
      expect(measured.before.top).toBe(137)
      expect(measured.before.gutter).toBe(legacy ? 10 : 8)
      expect(measured.during).toEqual({ ...measured.before, opacity: 0 })
      await expect(p.locator('.space-sliding')).toHaveCount(0)
      await expect(p.locator('.space-name')).toHaveText('Personal')
      expect(await box.evaluate((el) => el.scrollTop)).toBe(137)
      await expect
        .poll(() =>
          box.evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--tab-scroll-opacity'))),
        )
        .toBe(legacy ? 0.5 : 0)
    }
  } finally {
    await owner.dispose()
  }
})
