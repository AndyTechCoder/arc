import { test, expect, mod, primary } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { virtualPointer } from './virtualPointer'
import { virtualDisplay } from './windowCapture'
import { buildFixture } from './macFixture'
import { applicationAction } from './nativeMenu'

test('Peek returns to its owner without reloading and expands into the same live page', async ({
  desktop: d,
}, info) => {
  const { page: p } = d
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary, 'shift'])
  await expect(p.locator('.sidebar .address')).toHaveCount(0)
  await d.guestClick('#link', ['shift'])
  const peek = p.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  await d.ready('Italian Gardens')
  await expect(peek.locator('.toolbar-url')).toContainText('/next')
  await d.snap(info.outputPath('peek.png'))
  const box = (await peek.boundingBox())!
  expect(box.y).toBe(12)
  expect(box.height).toBe(616)
  expect(box.width).toBeCloseTo((1024 - 228) * 0.8, 1)
  expect(box.x).toBeCloseTo(228 + (1024 - 228) * 0.1, 1)
  expect(await peek.locator('.peek-toolbar').boundingBox()).toMatchObject({ height: 32 })
  const close = (await p.getByLabel('Close Peek').boundingBox())!
  expect(close.width).toBe(34)
  expect(close.height).toBe(33)
  expect(close.x - box.x - box.width).toBeCloseTo(13, 1)
  expect(close.y - box.y).toBe(7)
  await d.guest("document.querySelector('input').value='writing';window.scrollPageId='kept'")
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(peek).toHaveCount(0)
  await expect(p.locator('.side-row .peek-badge')).toHaveCount(1)
  await p.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(peek).toBeVisible()
  expect(await d.guest("document.querySelector('input').value")).toBe('writing')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    const original = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const motion = original.apply(this, args)
      if (motion.id === 'peek-expand') {
        Element.prototype.animate = original
        motion.pause()
        motion.currentTime = 113
      }
      return motion
    }
  })
  await d.guestKey('O', [primary])
  await expect(peek).toHaveCount(0)
  const full = p.locator('.page-frame.visible.active')
  await expect.poll(async () => Math.round((await full.boundingBox())!.width)).toBe(805)
  await expect.poll(() => d.guest('innerWidth')).toBe(786)
  await d.snap(info.outputPath('peek-bounce.png'))
  await full.evaluate((el) =>
    el
      .getAnimations()
      .find((a) => a.id === 'peek-expand')!
      .finish(),
  )
  await expect.poll(async () => (await full.boundingBox())!.width).toBe(786)
  await d.ready('Italian Gardens')
  expect(await d.guest('window.scrollPageId')).toBe('kept')
  await expect(p.locator('.peek-badge')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today.length).toBe(3)
})

test('a pinned target blank link peeks, dismisses to the archive, and restores', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  await d.guestClick('#new')
  const card = d.page.locator('.page-frame.visible.peek')
  await expect(card).toBeVisible()
  await d.ready('Around Rome')
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  const archive = (await d.snapshot()).archive
  expect(archive[0].reason).toBe('peek')
  await d.guestKey('T', [primary, 'shift'])
  await expect(card).toBeVisible()
  await d.ready('Around Rome')
  await d.page.getByLabel('Open in Split View', { exact: true }).click()
  await expect(card).toHaveCount(0)
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('a Peek that uses Escape gets one key, then the user can confirm or let the pill return to its circle', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const card = p.locator('.page-frame.visible.peek')
  await d.guest(`window.kept=0;window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();window.kept++}
  },true);true`)
  // Keep the one-second confirmation visible while the native window
  // image is read back. The Mac compositor can take longer than the pill.
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 10000)
  await d.guestKey('Escape')
  const pill = p.getByRole('button', { name: 'Confirm Close Peek' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveCSS('background-color', 'rgb(245, 55, 20)')
  expect(await d.guest('window.kept')).toBe(1)
  await d.snap(info.outputPath('peek-confirm.png'))
  const box = (await pill.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(1024)
  await p.clock.runFor(999)
  await expect(pill).toBeVisible()
  await p.clock.runFor(1)
  await expect(p.getByLabel('Close Peek', { exact: true })).toBeVisible()
  await d.guestKey('Escape')
  await expect(pill).toBeVisible()
  expect(await d.guest('window.kept')).toBe(2)
  await d.guestKey('Escape')
  await p.clock.resume()
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})

test('a Peek with a microphone ignores repeated backdrop clicks until close is confirmed', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const card = p.locator('.page-frame.visible.peek')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest('navigator.mediaDevices.getUserMedia({audio:true}).then(s=>window.live=s);true')
  await p
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('!!window.live?.active')).toBe(true)
  const shade = p.locator('.peek-backdrop')
  const outside = () => shade.click({ position: { x: 30, y: 200 } })
  await outside()
  const confirm = p.getByRole('button', { name: 'Hang up', exact: true })
  await expect(confirm).toBeVisible()
  await outside()
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('peek-call.png'))
  await confirm.click()
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})

test('a Peek uses the sidebar address, navigates independently, and returns control without reloading its owner', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  // Use the ordinary layout for this local page.
  await p.locator('.page-frame.visible .dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await d.guest('window.ownerState="kept";true')
  const host = p.locator('.page-frame.visible:not(.peek)')
  const parent = await host.boundingBox()
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const peek = p.locator('.page-frame.visible.peek')
  const side = p.locator('.sidebar')
  const field = side.getByLabel('Edit URL')
  await expect(field).toHaveAttribute('data-tip', 'Italian Gardens')
  await expect(peek.locator('.page-toolbar')).toHaveCount(0)
  await expect(side.locator('.side-row.current .developer-outline')).toHaveCount(0)
  await expect(side.locator('.side-row.current .peek-badge')).toBeVisible()
  expect(
    await side.locator('.side-row.current .row-icon .favicon-placeholder').boundingBox(),
  ).toMatchObject({ x: 19, width: 14, height: 14 })
  await p.mouse.move(610, 380)
  await d.snap(info.outputPath('peek-sidebar.png'))
  const owner = await host.boundingBox()
  expect(owner!.x).toBeCloseTo(parent!.x + 9, 1)
  expect(owner!.y).toBeCloseTo(parent!.y + 9, 1)
  expect(owner!.width).toBeCloseTo(parent!.width - 18, 1)
  expect(await d.guest('innerWidth', '.page-frame.visible:not(.peek) webview')).toBe(parent!.width)
  const badge = await side.locator('.side-row.current .peek-badge').boundingBox()
  expect(badge).toMatchObject({ x: 190, width: 24, height: 24 })
  await field.hover()
  await side.getByRole('button', { name: 'Copy URL', exact: true }).click()
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toBe(d.url + 'next')
  await field.click()
  const bar = p.getByRole('combobox')
  await expect(bar).toHaveValue(d.url + 'next')
  await bar.fill(d.url + 'elsewhere')
  await bar.press('Enter')
  await d.ready('Around Rome')
  await expect(peek).toBeVisible()
  await side.getByLabel('Back', { exact: true }).click()
  await d.ready('Italian Gardens')
  await side.getByLabel('Forward', { exact: true }).click()
  await d.ready('Around Rome')
  await d.guest('window.state="test";true')
  await side.getByLabel('Reload', { exact: true }).click()
  await expect.poll(() => d.guest('window.state')).toBeUndefined()
  await d.ready('Around Rome')
  await p.getByLabel('Close Peek', { exact: true }).click()
  await expect(peek).toHaveCount(0)
  await expect(side.locator('.peek-badge,.developer-outline')).toHaveCount(0)
  await expect(field).toHaveAttribute('data-tip', 'Hotel de Russie')
  expect(await d.guest('window.ownerState')).toBe('kept')
  await expect.poll(() => host.boundingBox()).toEqual(parent)
  expect((await d.snapshot()).spaces[0].today.length).toBe(1)
})

test('a swipe on the area beside Peek can reverse, settle, or commit without changing the viewport', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const card = p.locator('.page-frame.visible.peek')
  const tools = p.locator('.peek-tools')
  await p.mouse.move(250, 315)
  const file = info.outputPath('peek-at-rest.png')
  await expect(card).not.toHaveAttribute('data-peek-motion', '')
  await expect(card.locator('.page-layer')).toHaveCount(0)
  const box = (await card.boundingBox())!
  await expect(async () => {
    await d.snap(file)
    // Sample an unmarked strip of the backdrop well below the controls.
    // Read ratios from the same row so Space tint, vibrancy and contrast
    // do not set a particular absolute target for the background.
    const profile = await d.app.evaluate(
      ({ nativeImage }, { file, box, width }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / width
        function strip(distance: number) {
          const samples = image
            .crop({
              x: Math.round((box.x - distance) * scale),
              y: Math.round((box.y + box.height - 145) * scale),
              width: Math.round(scale),
              height: Math.round(76 * scale),
            })
            .toBitmap()
          let sum = 0
          for (let i = 0; i < samples.length; i += 4) sum += samples[i] + samples[i + 1] + samples[i + 2]
          return sum / samples.length
        }
        const base = (strip(48) + strip(49) + strip(50)) / 3
        return [1, 3, 6, 9, 16, 24].map((offset) => Math.round(1000 * (1 - strip(offset) / base)) / 1000)
      },
      { file, box, width: await p.evaluate(() => innerWidth) },
    )
    for (const [i, target] of [0.14, 0.08, 0.025, 0.005, 0, 0].entries())
      expect(Math.abs(profile[i] - target), JSON.stringify(profile)).toBeLessThan(0.02)
  }).toPass({ timeout: 8000 })
  const column = (await tools.boundingBox())!
  const viewport = await d.guest('[innerWidth,innerHeight]')
  async function checkTravel() {
    const position = (await card.boundingBox())!
    const scale = position.width / box.width
    const center = position.x + position.width / 2
    expect(center - (box.x + box.width / 2)).toBeCloseTo((1 - scale) * 1000, 1)
    expect(position.y + position.height / 2).toBeCloseTo(box.y + box.height / 2, 1)
  }
  await d.scrollPhase('begin')
  await p.mouse.wheel(80, 0)
  await p.mouse.wheel(-245, 0)
  await d.scrollPhase('end')
  await expect(card).toBeVisible()
  expect(await card.boundingBox()).toEqual(box)
  await d.scrollPhase('begin')
  await p.mouse.wheel(-90, 0)
  await expect.poll(async () => (await card.boundingBox())!.x).toBeGreaterThan(box.x + 12)
  expect((await tools.boundingBox())!.x).toBeLessThan(column.x - 8)
  expect((await card.boundingBox())!.width).toBeLessThan(box.width * 0.98)
  expect(await d.guest('[innerWidth,innerHeight]')).toEqual(viewport)
  await checkTravel()
  await d.snap(info.outputPath('peek-grab.png'))
  expect(
    await tools.evaluate((el) => {
      const b = el.getBoundingClientRect()
      return !!document.elementFromPoint(b.x + 2, b.y + 16)?.closest('.page-frame.peek')
    }),
  ).toBe(true)
  await p.mouse.wheel(175, 0)
  await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(box.width * 1.02)
  expect((await tools.boundingBox())!.x).toBeGreaterThan(column.x + 8)
  await checkTravel()
  await d.snap(info.outputPath('peek-reverse.png'))
  await d.scrollPhase('end')
  await expect.poll(() => card.boundingBox()).toEqual(box)
  await d.scrollPhase('begin')
  await p.mouse.wheel(-120, 0)
  await expect.poll(async () => (await card.boundingBox())!.width).toBeLessThan(box.width * 0.97)
  await d.scrollPhase('cancel')
  await expect.poll(() => card.boundingBox()).toEqual(box)
  await d.scrollPhase('begin')
  await p.mouse.wheel(-90, 0)
  await expect.poll(async () => (await card.boundingBox())!.width).toBeLessThan(box.width * 0.98)
  await d.scrollPhase('end')
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).archive[0].reason).toBe('peek')
})

test('Peek follows the measured springs and returns to the exact link in the unscaled page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.guest(
    `document.querySelector('#link').style.cssText='position:fixed;bottom:54px;right:28px;width:124px;height:31px;margin:0;background:#e04828;color:white'; true`,
  )
  const source = (await p.locator('.page-frame.active webview').boundingBox())!
  const link = { x: source.x + source.width - 152, y: source.y + source.height - 85 }
  const owner = p.locator('.page-frame.visible:not(.peek)')
  const original = (await owner.boundingBox())!
  await p.evaluate(() => {
    const original = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const effect = original.apply(this, args)
      if (effect.id.startsWith('peek-')) {
        effect.pause()
        effect.currentTime = 0
      }
      return effect
    }
  })
  const sample = (ms: number) =>
    p.evaluate((ms) => {
      for (const motion of document.getAnimations()) {
        if (motion.id.startsWith('peek-')) motion.currentTime = ms
      }
      const read = (s: string) => {
        const el = document.querySelector(s)!
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height, opacity: Number(getComputedStyle(el).opacity) }
      }
      return {
        link: read('.peek-picture'),
        page: read('.page-frame.visible:not(.peek)'),
        card: read('.page-frame.visible.peek'),
        tools: read('.peek-tools'),
        shadow: read('.peek-motion-shadow'),
      }
    }, ms)
  const finish = () =>
    p.evaluate(() => {
      for (const motion of document.getAnimations()) if (motion.id.startsWith('peek-')) motion.finish()
    })
  await d.guestClick('#link', ['shift'])
  const picture = p.locator('.peek-picture')
  await expect(picture).toBeAttached()
  await expect(picture).toHaveCSS('object-fit', 'fill')
  const start = await sample(0)
  expect(start.link.x).toBeCloseTo(link.x, 1)
  expect(start.link.y).toBeCloseTo(link.y, 1)
  expect(start.link.width).toBeCloseTo(124, 1)
  expect(start.link.height).toBeCloseTo(31, 1)
  expect(start.page.opacity).toEqual(1)
  expect(start.page.x).toBeCloseTo(original.x, 1)
  const early = await sample(40)
  expect(early.link.opacity).toBeCloseTo(0.373, 2)
  expect(early.tools.opacity).toBe(0)
  expect(early.shadow.opacity).toBeCloseTo(0.3 * 0.292, 2)
  await d.snap(info.outputPath('peek-open-40.png'))
  const near = await sample(147)
  const rest = await sample(409)
  expect((near.card.x - link.x) / (rest.card.x - link.x)).toBeCloseTo(0.949, 2)
  expect((near.page.x - original.x) / 9).toBeCloseTo(0.957, 2)
  expect(near.tools.opacity).toBe(1)
  expect(rest.page.opacity).toBeCloseTo(0.3, 3)
  const checkBounds = (frame: typeof early) => {
    const { width, height, y } = frame.link
    const u = (width - start.link.width) / (rest.link.width - start.link.width)
    const center = (b: typeof frame.link) => b.y + b.height / 2
    const mix = (a: number, b: number) => a + u * (b - a)
    const ratio = mix(start.link.height / start.link.width, rest.link.height / rest.link.width)
    expect(Math.abs(height - width * ratio)).toBeLessThan(0.65)
    expect(Math.abs(y + height / 2 - mix(center(start.link), center(rest.link)))).toBeLessThan(0.65)
    expect(frame.shadow.y).toBeCloseTo(y, 1)
    expect(frame.shadow.height).toBeCloseTo(height, 1)
    expect(frame.card.y).toBeCloseTo(y, 1)
    expect(frame.card.width).toBeCloseTo(width, 1)
  }
  checkBounds(early)
  checkBounds(near)
  const over = await sample(245)
  expect((over.card.x - link.x) / (rest.card.x - link.x)).toBeCloseTo(1.0044, 3)
  // The link photograph starts asynchronously. Its animation may
  // finish a frame before the card removes it from the document.
  await picture.evaluate((el) =>
    el
      .getAnimations()
      .find((a) => a.id === 'peek-link')!
      .finish(),
  )
  await expect(picture).toHaveCSS('opacity', '0')
  await finish()
  await expect(picture).toHaveCount(0)
  await d.ready('Italian Gardens')
  await d.guestKey('Escape')
  await expect(picture).toBeAttached()
  const mid = await sample(76)
  expect(mid.link.opacity).toBe(0)
  expect(mid.tools.opacity).toBe(0)
  checkBounds(mid)
  const closing = await sample(119)
  expect(closing.link.opacity).toBeCloseTo(0.531, 2)
  await d.snap(info.outputPath('peek-close-119.png'))
  const end = await sample(260)
  expect(end.link.x).toBeCloseTo(link.x, 1)
  expect(end.link.y).toBeCloseTo(link.y, 1)
  expect(end.link.opacity).toBe(1)
  expect(end.page.opacity).toBe(1)
  await finish()
  await expect(p.locator('.page-frame.peek,.peek-picture,.peek-motion-shadow')).toHaveCount(0)
  await expect.poll(() => owner.boundingBox()).toEqual(original)
})

test('expanding a Peek follows the same Today insertion point as a Command-click, even after closing that child', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const row = p.locator('.side-row.current')
  const dash = row.locator('.developer-outline rect').last()
  const order = async () => {
    const { items, spaces } = await d.snapshot()
    return spaces[0].today.map((id) => {
      const tab = items[id]
      return tab.kind === 'tab' ? tab.pages[0].url.slice(d.url.length) : ''
    })
  }
  await expect(dash).toHaveAttribute('pathLength', '80')
  const handle = (await p.getByLabel('Resize Sidebar').boundingBox())!
  const x = handle.x + handle.width / 2
  await p.mouse.move(x, 180)
  await p.mouse.down()
  await p.mouse.move(x - 66, 180, { steps: 7 })
  await p.mouse.up()
  await expect(dash).toHaveAttribute('pathLength', '60')
  await p.locator('.page-frame.visible .dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await expect(dash).toHaveCount(0)
  await d.guestClick('#link', [primary])
  await expect.poll(order).toEqual(['', 'next', 'postcard'])
  const child = p.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' })
  await child.hover()
  await child.locator('.row-close').click()
  await expect.poll(order).toEqual(['', 'postcard'])
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await p.mouse.move(590, 300)
  await expect(dash).toHaveCount(0)
  const badge = row.locator('.peek-badge')
  await expect(badge).toBeVisible()
  await expect.poll(() => badge.boundingBox()).toMatchObject({ x: 126, width: 24, height: 24 })
  expect(await row.boundingBox()).toMatchObject({ x: 8, width: 148, height: 36 })
  await d.snap(info.outputPath('peek-narrow.png'))
  await d.guest("document.querySelector('input').value='An unfinished letter'")
  await p.getByLabel('Expand Peek', { exact: true }).click()
  await expect.poll(order).toEqual(['', 'next', 'postcard'])
  await expect(row).toContainText('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('An unfinished letter')
  // The link's block margin depends on viewport width. Verify expansion
  // has reached the live document before sampling its click coordinates.
  const expanded = p.locator('.page-frame.active:not(.peek) webview')
  const width = await expanded.evaluate((view) => view.clientWidth)
  await expect.poll(() => d.guest('innerWidth')).toBe(width)
  await d.guestClick('#new', ['shift'])
  await d.ready('Around Rome')
  await p.getByLabel('Expand Peek', { exact: true }).click()
  await expect.poll(order).toEqual(['', 'next', 'elsewhere', 'postcard'])
  await expect(row).toContainText('Around Rome')
  await child.click()
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('An unfinished letter')
})

test('a Favorite retains the Peek icon above the corner, including when parked, and springs it away on dismissal', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const tile = p.locator('.favorite')
  await expect(tile).toBeVisible()
  const box = (await tile.boundingBox())!
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    document.addEventListener('animationstart', (event) => {
      if (event.animationName !== 'badge-spring' && event.animationName !== 'badge-depart') return
      const el = event.target as HTMLElement
      if (!el.matches('.favorite .peek-badge')) return
      const fx = el.getAnimations()[0]
      fx.pause()
      fx.currentTime = 100
    })
  })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const badge = tile.locator('.peek-badge')
  // Freeze both directions on the same spring sample. The badge starts
  // above the icon on entry and returns to its center on dismissal.
  const checkFrame = async (x: number, y: number, size: number) => {
    await expect.poll(async () => Math.round((await badge.boundingBox())?.width || 0)).toBe(size)
    const b = (await badge.boundingBox())!
    expect(b.x + b.width / 2 - box.x).toBeCloseTo(x, 1)
    expect(b.y + b.height / 2 - box.y).toBeCloseTo(y, 1)
  }
  const half = box.width / 2
  await checkFrame(half - 9 + (half + 3) * 0.6016, 14.5 - 8.5 * 0.6016, 13)
  await badge.evaluate((el) => el.getAnimations()[0].finish())
  await expect
    .poll(() => badge.boundingBox())
    .toMatchObject({ x: box.x + box.width - 16, y: box.y - 4, width: 20, height: 20 })
  await expect(tile.locator('.developer-outline rect').last()).toHaveAttribute('pathLength', '80')
  await d.snap(info.outputPath('peek-favorite.png'))
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(badge).toBeVisible()
  await expect(tile.locator('.developer-outline')).toHaveCount(0)
  await tile.click()
  await d.ready('Italian Gardens')
  await p.getByLabel('Close Peek', { exact: true }).click()
  await d.ready('Hotel de Russie')
  await expect(badge).toHaveClass(/leaving/)
  await checkFrame(half + (half - 6) * 0.3984, 23.5 - 17.5 * 0.3984, 9)
  await badge.evaluate((el) => el.getAnimations()[0].finish())
  await expect(badge).toHaveCount(0)
  await expect(tile.locator('.developer-outline')).toBeVisible()
})

test('a reopened Peek owns both directions of navigation and ignores a secondary click outside the card', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.ownerPageMarker='intact'")
  const card = p.locator('.page-frame.visible.peek')
  const host = p.locator('.page-frame.visible:not(.peek)')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await d.guest("location.assign('/elsewhere')")
  await d.ready('Around Rome')
  const edge = (await card.boundingBox())!.x - 26
  await p.mouse.click(edge, 280, { button: 'right' })
  await expect(card).toBeVisible()
  expect((await d.snapshot()).archive).toHaveLength(0)
  await p.mouse.click(edge, 280)
  await expect(card).toHaveCount(0)
  expect((await d.snapshot()).archive[0].reason).toBe('peek')
  await d.guestKey('T', [primary, 'shift'])
  await expect(card).toBeVisible()
  await d.ready('Around Rome')
  await d.guestKey('[', [primary])
  await d.ready('Italian Gardens')
  await d.guestKey(']', [primary])
  await d.ready('Around Rome')
  expect(await d.guest('window.ownerPageMarker', '.page-frame.visible:not(.peek) webview')).toBe(
    'intact',
  )
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  await expect(host).toBeVisible()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.ownerPageMarker')).toBe('intact')
})

test('a pinned site can choose the destination of Peek from a link handler or a button', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.guest(`
    document.body.innerHTML = '<button id="go">Go</button><a id="route">Choose</a><a id="cancel">Cancel</a><a id="plain">Plain</a><button id="local">Next</button>'
    const other = ${JSON.stringify(other)}
    document.getElementById('go').onclick=()=>location.assign(other+'next')
    document.getElementById('local').onclick=()=>location.assign('/postcard')
    for (const id of ['route','cancel','plain']) document.getElementById(id).href=other+'elsewhere'
    document.getElementById('route').onclick=e=>{e.preventDefault();location.href=other+'postcard'}
    document.getElementById('plain').rel='noreferrer'
    window.cancelled=0
    document.getElementById('cancel').onclick=e=>{e.preventDefault();window.cancelled++}
    true`)
  const card = d.page.locator('.page-frame.visible.peek')
  await d.guestClick('#cancel')
  await expect.poll(() => d.guest('window.cancelled')).toBe(1)
  await expect(card).toHaveCount(0)
  for (const [id, title] of [
    ['go', 'Italian Gardens'],
    ['route', 'A postcard from Rome'],
    ['plain', 'Around Rome'],
  ]) {
    await d.guestClick('#' + id)
    await expect(card).toBeVisible()
    await d.ready(title)
    expect(await d.guest('location.hostname')).toBe('localhost')
    if (process.env.ARC_NATIVE_PAGES !== '0')
      expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([
        id === 'plain' ? '' : d.url,
        true,
      ])
    await d.guestKey('Escape')
    await expect(card).toHaveCount(0)
    await d.ready('Hotel de Russie')
    expect(await d.guest('window.cancelled')).toBe(1)
  }
  await d.guestClick('#local')
  await d.ready('A postcard from Rome')
  await expect(card).toHaveCount(0)
})

test('turning off automatic Peek still keeps external links out of the pinned page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  const before = (await d.snapshot()).spaces[0]
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('command', { id: 'settings' }))
  const settings = await opened
  await settings.getByRole('tab', { name: 'Links' }).click()
  const automatic = settings.getByRole('switch', { name: /when clicking on links to other sites/ })
  await expect(automatic).toBeChecked()
  await automatic.click()
  await expect.poll(async () => (await d.snapshot()).settings.peek).toBe(false)
  await settings.close()
  await d.page.bringToFront()
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.guest(`
    const away = ${JSON.stringify(other)}
    document.body.innerHTML='<a id="direct" rel="noreferrer">Leave</a><a id="retarget">Change</a><a id="cancel">Cancel</a><a id="self" href="/next">Local</a>'
    for(const a of document.querySelectorAll('a:not(#self)')) a.href=away+'postcard'
    document.body.append(document.createElement('textarea'))
    document.querySelector('textarea').value='Keep this draft.'
    window.calls=0
    document.getElementById('retarget').onclick=e=>{e.preventDefault(); window.calls++; location.assign(away+'elsewhere')}
    document.getElementById('cancel').onclick=e=>{e.preventDefault();window.calls++}
    true`)
  const card = d.page.locator('.page-frame.visible.peek')
  await d.guestClick('#cancel')
  await expect.poll(() => d.guest('window.calls')).toBe(1)
  expect((await d.snapshot()).spaces[0].today).toEqual(before.today)
  for (const [id, title] of [
    ['direct', 'A postcard from Rome'],
    ['retarget', 'Around Rome'],
  ]) {
    await d.guestClick('#' + id)
    await d.ready(title)
    await expect(card).toHaveCount(0)
    const space = (await d.snapshot()).spaces[0]
    expect(space.today).toHaveLength(before.today.length + 1)
    expect(space.today).toContain(space.activeId)
    if (process.env.ARC_NATIVE_PAGES !== '0')
      expect(await d.guest('[document.referrer,window.opener === null]')).toEqual([
        id === 'direct' ? '' : d.url,
        true,
      ])
    await d.guestKey('W', [primary])
    await d.ready('Hotel de Russie')
    expect((await d.snapshot()).spaces[0].activeId).toBe(before.activeId)
    expect(await d.guest("document.querySelector('textarea').value")).toBe('Keep this draft.')
  }
  expect(await d.guest('window.calls')).toBe(2)
  await d.guestClick('#self', ['shift'])
  await expect(card).toBeVisible()
  await d.ready('Italian Gardens')
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await d.guestClick('#self')
  await d.ready('Italian Gardens')
  const current = (await d.snapshot()).spaces[0]
  expect(current.activeId).toBe(before.activeId)
  expect(current.today).toEqual(before.today)
})

test('a pinned document posts its form intact and a later navigation stays in the tab', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  const other = d.url.replace('127.0.0.1', 'localhost')
  await d.guest(`
    document.body.innerHTML='<form method=post id="send"><input name="city" value="Rome"></form><button id="submit" form="send">Post</button>'
    document.querySelector('form').action=${JSON.stringify(other + 'submitted-form')};true`)
  await d.guestClick('#submit')
  await d.ready('Received POST')
  const card = d.page.locator('.page-frame.visible.peek')
  await expect(card).toHaveCount(0)
  expect(await d.guest('location.hostname')).toBe('localhost')
  await d.guest(`
    document.body.innerHTML='<button id="wait">Next</button>'
    document.querySelector('#wait').onclick=()=>setTimeout(()=>location.assign(${JSON.stringify(d.url + 'next')}),50);true`)
  await d.guestClick('#wait')
  await d.ready('Italian Gardens')
  await expect(card).toHaveCount(0)
  expect(await d.guest('location.hostname')).toBe('127.0.0.1')
})

test('a floating sidebar over Peek handles the click above its page and its backdrop', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest("window.postcardDraft='A note for home';true")
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  await d.guestKey('S', [primary])
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  const win = await d.app.browserWindow(p)
  const area = await win.evaluate((w) => w.getContentBounds())
  await win.dispose()
  const original = await d.app.evaluate(({ screen }) => screen.getCursorScreenPoint())
  const pointer = virtualDisplay ? virtualPointer(area) : undefined
  const fixture = process.platform === 'darwin' ? buildFixture(d) : undefined
  const row = p.locator('.today .side-row.tab').filter({ hasText: 'A postcard from Rome' })
  const pin = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  const move = async (x: number, y: number) => (pointer ? pointer({ x, y }) : p.mouse.move(x, y))
  const sidebar = p.locator('.sidebar')
  async function reveal() {
    await move(524, 280)
    await move(2, 280)
    await expect.poll(async () => (await sidebar.boundingBox())?.x).toBe(5.5)
  }
  async function press(x: number, y: number) {
    await move(x, y)
    if (pointer) pointer({ x, y }, 'click')
    else if (fixture) {
      const sent = await d.app.evaluate(
        (_electron, { fixture, x, y }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
          return req(fixture).editorClick(x, y)
        },
        { fixture, x, y },
      )
      expect(sent).toBe(true)
    } else await p.mouse.click(x, y)
  }
  try {
    // Let the post-⌘S viewport reach Chromium before measuring the
    // link. Reflow during a click can leave it on a different line.
    await expect
      .poll(async () => {
        const pane = await p.locator('.page-frame.visible webview').boundingBox()
        return pane?.x === 10 && pane.width === (await d.guest('innerWidth'))
      })
      .toBe(true)
    await d.guestClick('#new')
    await d.ready('Around Rome')
    const peek = p.locator('.page-frame.visible.peek webview')
    await d.guest(`document.body.innerHTML='<a href="/next" style="position:fixed;inset:0;cursor:pointer">Behind the sidebar</a>'
        window.overPage=0
        addEventListener('pointermove',e=>{ if(e.clientX<180) window.overPage++ })
        true`)
    for (const over of ['page', 'backdrop']) {
      await d.guest('window.overPage=0;true')
      await reveal()
      const box = (await row.boundingBox())!
      const card = (await peek.boundingBox())!
      const x = Math.round(box.x + (over === 'page' ? 158 : 32))
      const y = Math.round(box.y + box.height * 0.52)
      if (over === 'page') {
        expect(x).toBeGreaterThan(card.x)
        expect(y).toBeGreaterThan(card.y)
        expect(y).toBeLessThan(card.y + card.height)
      } else expect(x).toBeLessThan(card.x)
      await move(x, y)
      await expect.poll(() => row.evaluate((el) => el.matches(':hover'))).toBe(true)
      if (process.env.ARC_NATIVE_PAGES !== '0') {
        const handle = await d.app.browserWindow(p)
        try {
          await expect
            .poll(() =>
              handle.evaluate((win) => {
                const stack = win.contentView.children.filter((v: Electron.View) => v.getVisible())
                const top = stack.at(-1) as Electron.WebContentsView | undefined
                return top?.webContents === win.webContents
              }),
            )
            .toBe(true)
        } finally {
          await handle.dispose()
        }
      }
      await row.evaluate((el) => {
        el.removeAttribute('data-native-press')
        el.addEventListener('pointerdown', () => el.setAttribute('data-native-press', 'yes'), {
          once: true,
        })
      })
      await d.snap(info.outputPath('sidebar-over-peek-' + over + '.png'))
      expect(await d.guest('window.overPage')).toBe(0)
      await press(x, y)
      await expect(row).toHaveAttribute('data-native-press', 'yes')
      await expect(peek).toHaveCount(0)
      await d.ready('A postcard from Rome')
      expect(await d.guest('window.postcardDraft')).toBe('A note for home')
      if (over === 'page') {
        await reveal()
        await pin.click()
        // Selecting another tab parks the Peek with its owner.
        await d.ready('Around Rome')
        expect(await d.guest('document.links[0].textContent')).toBe('Behind the sidebar')
        await move(524, 280)
        await expect(p.locator('.app')).not.toHaveClass(/\bedge\b/)
      }
    }
  } finally {
    pointer?.({ x: original.x - area.x, y: original.y - area.y })
  }
})

test('Peek controls lift a point on hover, keep their fill and compress only on press', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await applicationAction(d, 'dark')
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const buttons = p.locator('.peek-tools button')
  await expect(buttons).toHaveCount(3)
  await p.mouse.move(240, 328)
  await d.snap(info.outputPath('peek-tools-dark.png'))
  const boxes = await buttons.evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect()
      const style = getComputedStyle(item)
      return {
        x: rect.x,
        y: rect.y,
        w: rect.width,
        h: rect.height,
        fill: style.backgroundColor,
        ink: style.color,
        tip: item.dataset.tip,
      }
    }),
  )
  const first = boxes[0]
  if (process.env.ARC_DETAIL_SAMPLES) {
    await p.screenshot({
      path: info.outputPath('peek-tools-detail.png'),
      clip: { x: Math.floor(first.x) - 15, y: Math.floor(first.y) - 10, width: 64, height: 140 },
    })
  }
  expect(boxes.map((box) => box.tip)).toEqual(['Close', 'Expand', 'Add To Split'])
  for (const [i, box] of boxes.entries()) {
    expect(box).toMatchObject({
      x: first.x,
      y: first.y + 43.5 * i,
      w: 34,
      h: 33,
      fill: first.fill,
      ink: first.ink,
    })
  }
  if (process.platform === 'darwin') {
    await expect(buttons.locator('[data-system-symbol]')).toHaveCount(3)
  }
  const close = buttons.first()
  await close.hover()
  await expect
    .poll(() => close.boundingBox())
    .toEqual({ x: first.x, y: first.y - 1, width: 34, height: 33 })
  await expect(close).toHaveCSS('background-color', first.fill)
  await expect(close).toHaveCSS('color', first.ink)
  await expect(p.getByRole('tooltip')).toContainText('Close')
  await p.mouse.down()
  await expect(close).toHaveCSS('scale', '0.95')
  await expect(close).toHaveCSS('background-color', first.fill)
  await p.mouse.move(240, 328)
  await p.mouse.up()
  await expect.poll(() => close.boundingBox()).toEqual({ x: first.x, y: first.y, width: 34, height: 33 })
  await expect(p.locator('.page-frame.visible.peek')).toBeVisible()
})

function holdPeekSpring(at: number) {
  const animate = Element.prototype.animate
  Element.prototype.animate = function (...args) {
    const run = animate.apply(this, args)
    if (run.id.startsWith('peek-')) {
      run.pause()
      run.currentTime = at
    }
    return run
  }
}

test('a Peek replaces a stalled first frame and releases its still when live updates resume', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Native view composition')
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(holdPeekSpring, 340)
  // Hold a single real video frame while changing the document. Nothing
  // ends the live track or reports an error when the compositor stalls.
  await p.evaluate(() => {
    const proto = HTMLVideoElement.prototype
    const request = proto.requestVideoFrameCallback
    proto.requestVideoFrameCallback = function (callback) {
      if (!this.matches('.page-frame.peek video.page-layer')) return request.call(this, callback)
      proto.requestVideoFrameCallback = request
      return request.call(this, (time, metadata) => {
        this.pause()
        this.dataset.stalled = 'true'
        this.addEventListener('deliver-first-frame', () => callback(time, metadata), { once: true })
      })
    }
  })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const card = p.locator('.page-frame.visible.peek')
  const video = card.locator('video[data-stalled]')
  await expect(video).toBeAttached()
  await d.guest("document.body.style.background='#2381af';true")
  await video.dispatchEvent('deliver-first-frame')
  await expect(video).toHaveClass(/painted/)
  // The original still is removed by the first presentation. A new
  // still must come from this tab and contain its changed background.
  const backup = card.locator('img.page-layer.still')
  await expect(backup).toHaveCount(1)
  const [red, green, blue, alpha] = await backup.evaluate((el: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    const paint = canvas.getContext('2d')!
    paint.drawImage(el, 0, 0, 100, 100)
    return Array.from(paint.getImageData(92, 48, 1, 1).data)
  })
  // Native stills are encoded at JPEG quality 94.
  expect(alpha).toBe(255)
  expect(Math.max(Math.abs(red - 35), Math.abs(green - 129), Math.abs(blue - 175))).toBeLessThanOrEqual(
    3,
  )
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await d.guest("document.body.style.background='#408a46';true")
  await expect(backup).toHaveCount(0)
  await p.evaluate(() => {
    for (const run of document.getAnimations()) if (run.id.startsWith('peek-')) run.finish()
  })
  await expect(card.locator('.page-layer')).toHaveCount(0)
})

test('the native page stays clipped to an unfinished Peek even when the spring is near its resting size', async ({
  desktop: d,
}, info) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Native view composition')
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // Near the end of the spring, the transformed viewport is less than
  // a point from its layout size. Its clip and shadow are still moving.
  await p.evaluate(holdPeekSpring, 340)
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const shadow = p.locator('.peek-motion-shadow')
  const card = p.locator('.page-frame.visible.peek')
  const page = card.locator('.page-layer.painted')
  await expect(shadow).toBeAttached()
  await expect(page.first()).toBeVisible()
  // Paint a distinctive strip in just the child. Sample the composed
  // window on both sides of the actual clip, clear of text and tools.
  await d.guest("document.body.style.background='#2381af';true")
  const file = info.outputPath('peek-composed.png')
  const width = await p.evaluate(() => innerWidth)
  const capture = async (small: boolean) => {
    await d.snap(file)
    const ink = await d.app.evaluate(
      ({ nativeImage }, { file, width }) => {
        const shot = nativeImage.createFromPath(file)
        const scale = shot.getSize().width / width
        function blue(y: number) {
          const [b, g, r] = shot
            .crop({ x: Math.round(width * 0.81 * scale), y: Math.round(y * scale), width: 1, height: 1 })
            .toBitmap()
          return b > 145 && g > 95 && r < 66
        }
        return [blue(132), blue(338), blue(502)]
      },
      { file, width },
    )
    expect(ink).toEqual([!small, true, !small])
  }
  await expect(() => capture(false)).toPass({ timeout: 8000 })
  await p.evaluate(() => {
    for (const run of document.getAnimations()) if (run.id.startsWith('peek-')) run.currentTime = 40
  })
  await expect.poll(async () => (await shadow.boundingBox())!.height).toBeLessThan(260)
  await expect(page.first()).toBeVisible()
  await expect(() => capture(true)).toPass({ timeout: 8000 })
  await p.evaluate(() => {
    for (const run of document.getAnimations()) if (run.id.startsWith('peek-')) run.finish()
  })
  await expect(shadow).toHaveCount(0)
  await expect(page).toHaveCount(0)
  await d.guestClick('input')
  expect(await d.guest('document.activeElement.tagName')).toBe('INPUT')
})

test('Peek buttons use the browser appearance even if the Space stays dark', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'light'
  data.settings.animations = false
  data.spaces[0].theme = { ...emptyTheme, appearance: 'dark' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const buttons = p.locator('.peek-tools button')
  await expect(buttons).toHaveCount(3)
  await p.mouse.move(260, 340)
  const tones = () =>
    buttons.evaluateAll((items) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      function rgb(css: string) {
        c.fillStyle = css
        c.fillRect(0, 0, 1, 1)
        return [...c.getImageData(0, 0, 1, 1).data]
      }
      return items.map((el) => {
        const style = getComputedStyle(el)
        return [rgb(style.backgroundColor), rgb(style.color)]
      })
    })
  const paper = Array.from({ length: 3 }, () => [
    [253, 253, 255, 255],
    [47, 57, 255, 255],
  ])
  const dark = Array.from({ length: 3 }, () => [
    [9, 13, 79, 255],
    [236, 237, 255, 255],
  ])
  await d.snap(info.outputPath('peek-tools-light.png'))
  await expect.poll(tones).toEqual(paper)
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await d.guest('document.querySelector("input").value="Capture a thought"')
  await applicationAction(d, 'dark')
  await expect.poll(tones).toEqual(dark)
  await applicationAction(d, 'light')
  await expect.poll(tones).toEqual(paper)
  await expect(p.locator('.app')).toHaveClass(/dark/)
  expect(await d.guest('document.querySelector("input").value')).toBe('Capture a thought')
})

test('Add To Split keeps the pin available for another automatic Peek after closing the new pane', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  const pin = p.locator('.pinned .side-row.tab').filter({ hasText: 'Hotel de Russie' })
  await expect(pin).toBeVisible()
  const space = (await d.snapshot()).spaces[0]
  const pinId = space.activeId!
  const peek = p.locator('.page-frame.visible.peek')
  const target = d.url.replace('127.0.0.1', 'localhost') + 'next'
  const follow = async () => {
    await d.guest('document.querySelector("#new").href=' + JSON.stringify(target))
    await d.guestClick('#new')
    await d.ready('Italian Gardens')
  }
  await follow()
  await expect(peek).toBeVisible()
  await d.guest('document.querySelector("input").value="In the garden"')
  await p.getByLabel('Open in Split View', { exact: true }).click()
  const panes = p.locator('.page-frame.visible.split')
  await expect(panes).toHaveCount(2)
  await expect(peek).toHaveCount(0)
  expect(await d.guest('document.querySelector("input").value')).toBe('In the garden')
  const split = (await d.snapshot()).spaces[0]
  expect(split.pinned).toEqual(space.pinned)
  expect(split.today).toHaveLength(space.today.length + 1)
  expect(split.today[0]).toBe(split.activeId)
  await panes.last().getByLabel('Close Split View Pane').click()
  await expect(panes).toHaveCount(0)
  await d.ready('Hotel de Russie')
  const after = (await d.snapshot()).spaces[0]
  expect(after.activeId).toBe(split.activeId)
  await follow()
  await expect(peek).toHaveCount(0)
  await pin.click()
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(pinId)
  await follow()
  await expect(peek).toBeVisible()
  expect((await d.snapshot()).spaces[0].activeId).toBe(pinId)
})

test('Peek lifts all four painted link edges at 90% page zoom', async ({ desktop: d }, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const scale = await p.evaluate(() => devicePixelRatio)
  await d.guestKey('-', [primary])
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(scale * 0.9, 3)
  await d.guest(
    `document.body.innerHTML='<a id="link" href="/next" style="position:fixed;left:125.94px;top:93.7px;width:128.19px;height:31.5px;margin:0;padding:0;border:0;border-radius:0;background:#ff006c"></a>';true`,
  )
  const view = (await p.locator('.page-frame.active webview').boundingBox())!
  // Measure the actual paint, including any fractional site zoom. The
  // window compositor can resample one row before the page goes live.
  await d.snap(info.outputPath('link-at-90.png'))
  const guestId = await p
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const ink = await d.app.evaluate(async ({ webContents }, id) => {
    const shot = await webContents.fromId(id)!.capturePage(undefined, { stayHidden: true })
    const { width, height } = shot.getSize()
    const bgra = shot.toBitmap()
    let x = width,
      y = height,
      right = 0,
      bottom = 0
    for (let i = 0; i < height * width; i++) {
      if (bgra[4 * i + 2] < 236 || bgra[4 * i + 1] > 28 || bgra[4 * i] > 130 || bgra[4 * i] < 85)
        continue
      x = Math.min(x, i % width)
      y = Math.min(y, Math.floor(i / width))
      right = Math.max(right, (i % width) + 1)
      bottom = Math.max(bottom, Math.floor(i / width) + 1)
    }
    return { width, x, y, right, bottom }
  }, guestId)
  expect(ink.width).toBe(Math.round(view.width * scale))
  expect(ink.right - ink.x).toBeGreaterThan(100 * scale)
  await p.evaluate(holdPeekSpring, 0)
  await d.guestClick('#link', ['shift'])
  const pic = p.locator('.peek-picture')
  for (const ms of [0, 260]) {
    await expect(pic).toBeAttached()
    const sample = await pic.evaluate(async (image: HTMLImageElement, ms) => {
      await image.decode()
      for (const motion of document.getAnimations())
        if (motion.id.startsWith('peek-')) motion.currentTime = ms
      const { left, top, right, bottom } = image.getBoundingClientRect()
      const c = document.createElement('canvas').getContext('2d')!
      const width = (c.canvas.width = image.naturalWidth)
      const height = (c.canvas.height = image.naturalHeight)
      c.drawImage(image, 0, 0)
      const rgba = c.getImageData(0, 0, width, height).data
      // Even one column of the surrounding paper would be visible.
      const paper = rgba.some((v, i) => i % 4 === 1 && v > 28)
      return { left, top, right, bottom, width, height, paper }
    }, ms)
    expect(sample).toMatchObject({ width: ink.right - ink.x, height: ink.bottom - ink.y, paper: false })
    expect(
      [sample.left - view.x, sample.top - view.y, sample.right - view.x, sample.bottom - view.y].map(
        (v) => Math.round(v * scale),
      ),
    ).toEqual([ink.x, ink.y, ink.right, ink.bottom])
    await p.evaluate(() => {
      for (const motion of document.getAnimations()) if (motion.id.startsWith('peek-')) motion.finish()
    })
    await expect(pic).toHaveCount(0)
    if (!ms) {
      await d.ready('Italian Gardens')
      await d.guestKey('Escape')
    }
  }
})

test('a rebound Exit closes Peek from the page or the sidebar while Escape can still cancel a field', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['settings', 'shortcuts'], value: { escape: 'Mod+Alt+Shift+U' } },
    ])
  })
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.escape).toBe('Mod+Alt+Shift+U')
  await d.open()
  await d.ready('Hotel de Russie')
  const card = p.locator('.page-frame.visible.peek')
  const confirm = p.getByRole('button', { name: 'Confirm Close Peek' })
  const open = async () => {
    await d.guestClick('#link', ['shift'])
    await d.ready('Italian Gardens')
    await expect(card).toBeVisible()
  }
  await open()
  await d.guest(`window.used=[];window.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.code==='KeyU'){e.preventDefault();window.used.push(e.code)}
  },true);true`)
  await d.guestKey('Escape')
  await expect.poll(() => d.guest('used')).toEqual(['Escape'])
  await expect(confirm).toHaveCount(0)
  await expect(card).toBeVisible()
  await d.guestKey('U', [primary, 'alt', 'shift'])
  await expect(confirm).toBeVisible()
  await d.guestKey('U', [primary, 'alt', 'shift'])
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await open()
  await d.guestKey('L', [primary])
  const field = p.locator('.command input')
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(card).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(card).toBeVisible()
  await p.keyboard.press(mod + '+Alt+Shift+U')
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})
