import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { virtualDisplay, windowPixel } from './windowCapture'
import { virtualPointer } from './virtualPointer'
import { primaryPalette } from '../../src/shared/colors'
import { createWorkspace, newFolder, newSpace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import type { CDPSession } from 'playwright'
import { sidebarFill, expect, mod, test, type Desktop } from './browser'

// An Intel Mac's 1× Cocoa surface can wrap at the original 640-pixel
// bottom edge during 2× emulation. Keep our tallest 740px measurement
// inside the physical window even when the emulated viewport is smaller.
async function roomForRetina(d: Desktop) {
  const host = await d.app.browserWindow(d.page)
  try {
    const height = await host.evaluate((w) => {
      w.setContentSize(1024, 820)
      return w.getContentSize()[1]
    })
    // The Dock and menu can leave only 677 pt of work area on a
    // 1024 × 768 Mac. Use the complete display for the same pixel checks.
    if (height < 740) await d.setWindowFullScreen(true)
    await expect.poll(() => d.page.evaluate(() => innerHeight)).toBeGreaterThanOrEqual(740)
    return height < 740
  } finally {
    await host.dispose()
  }
}

async function sidebarPixels(
  d: Desktop,
  session: CDPSession,
  scale: number,
  width: number,
  height: number,
  y = 0,
) {
  // A CDP clip with captureBeyondViewport can resize the document to
  // the clip, making Favorites wrap to a second row. Settle the density
  // change, then crop the actual composed frame in device pixels.
  const viewport = await d.page.evaluate(
    () =>
      new Promise<number[]>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve([innerWidth, innerHeight]))),
      ),
  )
  const { data: frame } = await session.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  })
  return d.app.evaluate(
    ({ nativeImage }, { frame, viewport, scale, width, height, y }) => {
      const screen = nativeImage.createFromBuffer(Buffer.from(frame, 'base64'))
      const size = screen.getSize()
      if (size.width !== viewport[0] * scale || size.height !== viewport[1] * scale)
        throw Error('Incorrect sidebar frame size: ' + JSON.stringify(size))
      return screen
        .crop({ x: 0, y: y * scale, width: width * scale, height: height * scale })
        .toPNG()
        .toString('base64')
    },
    { frame, viewport, scale, width, height, y },
  )
}

test('the narrow sidebar holds its row pitch and replaces a Peek badge with the close target at both scales', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.animations = false
  space.name = 'Space 1'
  space.icon = 'symbol:planet'
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    colors: ['#0f0f1d'],
    intensity: 1,
    palette: { shadedDark: '#1f2aff', shaded: '#4c57ff', midTone: '#8389ff', tintedLight: '#ecedff' },
  }
  const spaceId = space.id
  delete data.items[space.pinned.shift()!]
  for (const url of ['https://www.youtube.com/', 'https://mail.google.com/']) {
    const tab = openTab(data, url, { spaceId, zone: 'favorites' }, '', false)
    tab.sleeping = true
  }
  const tab = openTab(data, d.url, { spaceId, zone: 'today' })
  tab.name = 'Example Domain'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const expanded = await roomForRetina(d)
  const grip = (await p.getByRole('separator', { name: 'Resize Sidebar' }).boundingBox())!
  const start = grip.x + grip.width / 2
  const sidebarWidth = () => p.locator('.sidebar').evaluate((s) => s.clientWidth)
  const width = await sidebarWidth()
  await p.mouse.move(start, 180)
  await p.mouse.down()
  await p.mouse.move(start + 163 - width, 180, { steps: 7 })
  await p.mouse.up()
  await expect.poll(sidebarWidth).toBe(164)
  await p.mouse.move(600, 300)
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const session = await p.context().newCDPSession(p)
  const row = p.locator('.side-row.tab.current')
  const badge = row.locator('.peek-badge')
  const boxes = () =>
    p.evaluate(() =>
      Object.fromEntries(
        [
          '.sidebar .address',
          '.favorite',
          '.favorite-slot + .favorite-slot .favorite',
          '.space-heading',
          '.side-row.folder',
          '.rule',
          '.new-tab',
          '.side-row.current',
          '.side-row.current .row-title',
          '.peek-badge',
        ].map((key) => {
          const { x, y, width, height } = document.querySelector(key)!.getBoundingClientRect()
          return [key, [x, y, width, height]]
        }),
      ),
    )
  try {
    for (const scale of [1, 2]) {
      // A density-only CDP update can leave previously matched CSS media
      // queries cached. Cross the resolution boundary during a resize.
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1023,
        height: 639,
        deviceScaleFactor: scale,
      })
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1024,
        height: 640,
        deviceScaleFactor: scale,
      })
      await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(scale)
      await p.mouse.move(600, 300)
      await expect(badge).toBeVisible()
      const saved = await boxes()
      await expect(p.locator('.folder-glyph svg').first()).toHaveCSS(
        'stroke-width',
        scale === 1 ? '1px' : '1.5px',
      )
      const art = await p.locator('.favorite-icon [data-tray-icon]').evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return [node.getAttribute('data-tray-icon'), x + width / 2, y + height / 2, width, height]
        }),
      )
      const centerY = scale === 1 ? 113 : 113.5
      expect(art).toEqual([
        ['youtube', 43, centerY, 20, 14],
        ['gmail', 121, centerY, 14.5, 12],
      ])
      const png = await sidebarPixels(d, session, scale, 164, 350)
      await writeFile(info.outputPath('narrow-' + scale + 'x.png'), Buffer.from(png, 'base64'))
      // A centered 1 pt CSS stroke previously occupied y=233 at 1× and
      // two device pixels at 2×. Scan the actual pane, including its ends.
      const line = await d.app.evaluate(
        ({ nativeImage }, { png, scale }) => {
          const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
          const width = image.getSize().width
          const pixels = image.toBitmap()
          const green = (x: number, y: number) => pixels[4 * (width * y + x) + 1]
          const mid = scale * 233
          const first = 18 * scale
          const end = 146 * scale
          const on = (x: number, y: number) => green(x, y) - green(x, mid - 6) > 15
          return {
            rows: [-3, -2, -1, 0, 1, 2].filter((dy) => on(50 * scale, mid + dy)),
            ends: [first - 1, first, end - 1, end].map((x) => on(x, mid - 1)),
            contrast:
              (green(first + 8, mid - 1) - green(first + 8, mid - 6)) /
              (255 - green(first + 8, mid - 6)),
          }
        },
        { png, scale },
      )
      expect(line.rows).toEqual([-1])
      expect(line.ends).toEqual([false, true, true, false])
      expect(line.contrast).toBeCloseTo(0.15, 2)
      expect(saved).toEqual({
        '.sidebar .address': [8, 46, 148, 36],
        '.favorite': [8, 90, 70, 47],
        '.favorite-slot + .favorite-slot .favorite': [86, 90, 70, 47],
        '.space-heading': [8, 145, 148, 36],
        '.side-row.folder': [8, 186, 148, 36],
        '.rule': [18, 222, 128, 22],
        '.new-tab': [8, 244, 148, 36],
        '.side-row.current': [8, 285, 148, 36],
        '.side-row.current .row-title': [
          44,
          process.platform === 'darwin' && scale === 2 ? 293.5 : 293,
          80,
          20,
        ],
        '.peek-badge': [126, 291, 24, 24],
      })
      if (process.platform === 'darwin') {
        const tracking = await p.evaluate(() =>
          ['.space-name', '.new-tab-label', '.side-row.current .row-title'].map((selector) => {
            const style = getComputedStyle(document.querySelector(selector)!)
            return (parseFloat(style.letterSpacing) || 0) / parseFloat(style.fontSize)
          }),
        )
        expect(tracking[0]).toBeCloseTo(scale === 1 ? -0.0086 : -0.005, 4)
        expect(tracking[1]).toBeCloseTo(scale === 1 ? -0.0045 : -0.005, 4)
        expect(tracking[2]).toBeCloseTo(scale === 1 ? 0.0015 : 0, 4)
        await expect(row.locator('.row-title')).toHaveCSS('text-indent', scale === 1 ? '-0.25px' : '0px')
      }
      const tint = await p.locator('.new-tab').evaluate((e) => getComputedStyle(e).color)
      await expect(p.locator('.space-heading')).toHaveCSS('color', tint)
      await expect(p.locator('.new-tab .row-icon')).toHaveCSS('color', tint)
      await row.hover()
      const close = row.locator('.row-close')
      await expect(close).toBeVisible()
      await expect(badge).toBeHidden()
      expect(await close.boundingBox()).toMatchObject({ x: 126, width: 24, height: 24 })
      await p.mouse.move(600, 300)
      await expect(badge).toBeVisible()
      await expect.poll(boxes).toEqual(saved)
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
    if (expanded) await d.setWindowFullScreen(false)
  }
  await p.getByLabel('Close Peek').click()
  await d.ready('Hotel de Russie')
  await expect(row).toHaveText(/Example Domain/)
  await expect(badge).toHaveCount(0)
})

test('Favorite artwork honors the chosen page, custom icons and exact site names', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.appearance = 'dark'
  space.theme = { ...emptyTheme, appearance: 'dark', colors: ['#0f0f1d'], intensity: 1 }
  const urls = [
    'mail.google.com/mail',
    'www.youtube.com/watch',
    'open.spotify.com/',
    'x.com/home',
    'web.whatsapp.com/',
    'www.nytimes.com/games/wordle/index.html',
    'www.nytimes.com/',
    'mail.google.com.test/',
    'www.youtube.com/user',
    'calendar.google.com/calendar/u/0',
    'app.slack.com/client',
    'notslack.com/',
  ]
  for (const name of urls) {
    const tab = openTab(data, 'https://' + name, { spaceId: space.id, zone: 'favorites' }, '', false)
    tab.sleeping = true
    if (name.endsWith('/user')) tab.icon = '🍭'
  }
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const tiles = d.page.locator('.favorite')
  await expect(tiles).toHaveCount(12)
  const art = await tiles.evaluateAll((nodes) =>
    nodes.map((n) => n.querySelector('[data-tray-icon]')?.getAttribute('data-tray-icon') ?? null),
  )
  expect(art).toEqual([
    'gmail',
    'youtube',
    'spotify',
    'x',
    'whatsapp',
    'wordle',
    null,
    null,
    null,
    'calendar',
    'slack',
    null,
  ])
  await expect(tiles.nth(8).locator('.item-emoji')).toHaveText('🍭')
  await expect(tiles.nth(8).locator('.item-emoji')).toHaveCSS('width', '16px')
  await expect(tiles.locator('.favicon-placeholder')).toHaveCount(3)
  const calendar = tiles.locator('[data-tray-icon="calendar"]')
  await expect(calendar).toHaveText(String(new Date().getDate()))
  expect(await calendar.boundingBox()).toMatchObject({ width: 14, height: 14 })
  expect(await tiles.locator('[data-tray-icon="slack"]').first().boundingBox()).toMatchObject({
    width: 16,
    height: 16,
  })
  await d.page.mouse.move(600, 300)
  await d.snap(info.outputPath('favorite-artwork.png'))
  const divider = d.page.getByRole('separator', { name: 'Resize Sidebar' })
  await expect(divider).toHaveAttribute('aria-valuenow', '228')
  await divider.press('ArrowRight')
  await divider.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', '230')
  // A 230-point sidebar has alternating whole/half-point slot origins.
  // Align in window coordinates so every icon lands on a backing pixel.
  const centers = await tiles.evaluateAll((nodes) =>
    nodes.slice(0, 4).map((tile) => {
      const art = tile.querySelector('.favorite-icon')!.getBoundingClientRect()
      const box = tile.getBoundingClientRect()
      const center = (art.x + art.width / 2) * devicePixelRatio
      return [box.width, center - Math.round((box.x + box.width / 2) * devicePixelRatio)]
    }),
  )
  expect(centers).toEqual(Array(4).fill([47.5, 0]))
})

test('the last Space fills the plus from the rim on the same pull and clears it on reversal', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const profile = data.profiles[0].id
  data.spaces[0].icon = 'symbol:planet'
  data.spaces[1].icon = 'symbol:bookmark'
  const temp = newSpace('Temp', profile, {
    ...emptyTheme,
    appearance: 'dark',
    angle: 180,
    intensity: 1,
    colors: ['#454545', '#45434d'],
  })
  data.spaces.push(newSpace('Cloud', profile, undefined, 'symbol:cloud'), temp)
  const spaceId = (data.lastSpaceId = temp.id)
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.sidebarWidth = 263
  openTab(data, 'https://github.com/', { spaceId, zone: 'favorites' }, 'GitHub', false).sleeping = true
  openTab(data, 'https://example.com/', { spaceId, zone: 'pinned' }, 'Example Domain', false).sleeping =
    true
  const page = openTab(data, d.url, { spaceId, zone: 'today' })
  page.name = 'Cra - Free, open-source Arc alternative'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const win = await d.app.browserWindow(p)
  // Arc's reference is 785 pt high. AppKit can leave just 677 pt above
  // the Dock. Keep the 263 pt rail and 1183 pt width on both displays.
  const height = await d.app.evaluate(({ screen }) =>
    Math.min(785, screen.getPrimaryDisplay().workArea.height),
  )
  expect(height).toBeGreaterThanOrEqual(640)
  await win.evaluate((w, h) => {
    w.setContentSize(1183, h)
    w.webContents.send('arc:notice:buildNotice', { number: 888888, kind: 'available' })
  }, height)
  await win.dispose()
  await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([1183, height])
  const rail = p.locator('.sidebar')
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== 263) {
    const start = (await grip.boundingBox())!
    const x = start.x + start.width / 2
    await p.mouse.move(x, 185)
    await p.mouse.down()
    await p.mouse.move(x + 263 - width, 185, { steps: 4 })
    await p.mouse.up()
  }
  await p.mouse.move(650, 300)
  await expect(rail).toHaveCSS('width', '263px')
  await expect(rail.locator('.space-name')).toHaveText('Temp')
  await expect(rail.locator('.build-offer')).toBeVisible()
  const file = info.outputPath('sidebar-last.png')
  await d.snap(file)
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const { sampleSidebarLabels } = await import('./sidebarLabels')
    await sampleSidebarLabels(p, info)
  }
  if (process.env.ARC_NATIVE_PAGES !== '0')
    await expect(rail.locator('.window-header button:focus-visible')).toHaveCount(0)
  await expect(rail.locator('.pinned .side-row.tab')).toHaveCSS('color', 'rgb(224, 224, 224)')
  const retina = await p.evaluate(() => matchMedia('(min-resolution: 1.5dppx)').matches)
  if (process.platform === 'darwin') {
    const field = rail.locator('.address:not(.empty) .address-body')
    await expect(field).toHaveCSS('font-weight', retina ? '500' : '600')
    const host = (await field.locator('span').boundingBox())!
    expect(host.x).toBe(21)
    expect(host.y + host.height / 2).toBe(64)
  }
  expect(await rail.locator('[data-tray-icon="github"]').boundingBox()).toEqual({
    x: retina ? 123.5 : 124,
    y: retina ? 105.5 : 105,
    width: 16,
    height: 16,
  })
  // The two URL actions share their centers with Arc's 263 pt rail even
  // when there are no pinned extensions to the left.
  await p.mouse.move(78, 157)
  await expect(rail.locator('.url-actions')).toHaveCSS('opacity', '1')
  const actions = info.outputPath('sidebar-actions.png')
  await d.snap(actions)
  // Compare the rendered shapes with the measured 263 pt rail. A CSS
  // box alone won't catch a shifted viewBox or overlapping half-tones.
  const icons = await d.app.evaluate(({ nativeImage }, file) => {
    const image = nativeImage.createFromPath(file)
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    const scale = width / 1183
    const footerOffset = height - Math.round(785 * scale)
    return [
      [77, 111, 10, 39],
      [157, 190, 10, 39],
      [191, 222, 10, 39],
      [225, 258, 10, 39],
      [197, 219, 53, 75],
      [225, 247, 53, 75],
      [12, 38, 250, 277],
      [169, 197, 744, 777],
      [223, 254, 744, 777],
      [67, 95, 744, 777],
      [101, 129, 744, 777],
      [135, 163, 744, 777],
      [9, 44, 744, 777],
    ].map(([left, right, top, bottom]) => {
      // The reference regions and centroids stay in the 785 pt coordinate
      // system. Sample bottom controls at the same inset in either frame.
      const offset = top === 744 ? footerOffset : 0
      const samples: number[] = []
      const values: number[][] = []
      for (let y = Math.round(top * scale); y < bottom * scale; y++) {
        for (let x = Math.round(left * scale); x < right * scale; x++) {
          const i = 4 * (width * (y + offset) + x)
          const value = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3
          samples.push(value)
          values.push([(x + 0.5) / scale, (y + 0.5) / scale, value])
        }
      }
      const bg = samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)]
      let area = 0,
        sx = 0,
        sy = 0
      for (const [x, y, value] of values) {
        const w = Math.max(0, value - bg - 2) / (253 - bg)
        area += w
        sx += x * w
        sy += y * w
      }
      return {
        x: sx / area,
        y: sy / area,
        ink: area / (scale * scale),
        peak: (samples.at(-1)! - bg) / (255 - bg),
      }
    })
  }, actions)
  for (const [index, [x, y, ink, peak]] of [
    [92.59, 23.6, 63.49, 0.6],
    [171.76, 23.96, 10.86, 0.25],
    [209.01, 23.96, 10.93, 0.25],
    [240.42, 24.31, 36.33, 0.6],
    // Arc at 2× has brighter Copy and Site Controls glyphs than the
    // standard-density 263 pt reference. Both retain their centers.
    [208.08, 64.38, retina ? 40 : 33.83, retina ? 0.65 : 0.54],
    [236.35, 64.09, retina ? 56 : 45.12, retina ? 0.65 : 0.54],
    [25.84, 262.57, 16.36, 0.46],
    // Four 34 pt cells center on a 263 pt sidebar. The final dot is
    // exactly 51 pt past the midpoint before whole-pixel snapping.
    [retina ? 182.5 : 183, 760, 24.6, 0.5],
    [239, 760, 28.92, 0.6],
    [retina ? 80.5 : 81, 759.82, 12.82, 0.18],
    [retina ? 114.5 : 115, 759.39, 15.46, 0.18],
    [retina ? 148.37 : 148.87, 760.69, 16.45, 0.18],
    ...(retina ? [] : [[23.84, 761.45, 71.11, 0.59]]),
  ].entries()) {
    const icon = icons[index]
    const sample = 'Sidebar glyph ' + index + ' at ' + x + ', ' + y + ' ' + JSON.stringify(icon)
    expect(Math.abs(icon.x - x), sample).toBeLessThan(0.45)
    expect(Math.abs(icon.y - y), sample).toBeLessThan(0.45)
    expect(Math.abs(icon.ink / ink - 1), sample).toBeLessThan(0.14)
    expect(Math.abs(icon.peak - peak), sample).toBeLessThan(0.05)
  }
  if (!retina) {
    // Use all four corners, not just the bounding box. The first four
    // pixels in Arc 1.178.2's 14 pt icon rise to the same ink as its center.
    const square = await d.app.evaluate(({ nativeImage }, filename) => {
      const sample = nativeImage
        .createFromPath(filename)
        .crop({ x: 16, y: 194, width: 20, height: 20 })
        .toBitmap()
      const value = (x: number, y: number) => {
        const i = (20 * y + x) * 4
        return (sample[i] + sample[i + 1] + sample[i + 2]) / 3
      }
      const bg = Array.from({ length: 14 }, (_, x) => value(3 + x, 1)).reduce((a, b) => a + b) / 14
      const edge = [0.006, 0.136, 0.217, 0.246]
      let error = 0,
        center = 0
      for (let y = 0; y < 14; y++)
        for (let x = 0; x < 14; x++) {
          const dx = Math.min(x, 13 - x),
            dy = Math.min(y, 13 - y)
          const expected = Math.min(dx, dy) === 0 ? (edge[Math.max(dx, dy)] ?? 0.258) : 0.258
          const ink = (value(x + 3, y + 3) - bg) / (255 - bg)
          error += (ink - expected) ** 2
          if (dx >= 3 && dy >= 3) center += ink / 64
        }
      return { center, error: Math.sqrt(error / 196) }
    }, file)
    expect(square.center).toBeCloseTo(0.258, 1)
    expect(square.error).toBeLessThan(0.015)
  }
  expect(await rail.locator('.pinned .favicon-placeholder').boundingBox()).toEqual({
    x: 19,
    y: 197,
    width: 14,
    height: 14,
  })
  expect(await rail.locator('.side-row.current').boundingBox()).toEqual({
    x: 8,
    y: 285,
    width: 247,
    height: 36,
  })
  const hint = p.getByRole('tooltip')
  for (const [label, center] of [
    ['Site Control Center', 236],
    ['Copy URL', 208],
  ] as const) {
    const target = rail.getByRole('button', { name: label, exact: true })
    expect(await target.boundingBox()).toEqual({ x: center - 15, y: 49, width: 30, height: 30 })
    await target.hover()
    await expect(hint).toContainText(label)
    expect(await hint.boundingBox()).toMatchObject({ x: center + 8, y: 72, height: 28 })
    await d.snap(info.outputPath(label === 'Copy URL' ? 'sidebar-copy.png' : 'sidebar-site.png'))
  }
  await p.mouse.move(650, 300)
  await expect(hint).toHaveCount(0)
  await d.scrollPhase('begin')
  // Pause in the input task so that even a slow compositor samples the
  // same point in the pulse. The translation stays outside that pulse.
  const pull = (dx: number, ms: number) =>
    rail.evaluate(
      (node, { dx, ms }) => {
        node.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, bubbles: true, cancelable: true }))
        const disc = node.querySelector<HTMLElement>('.space-disc')!
        const circle = disc.querySelector('circle')!
        const animations = disc.getAnimations({ subtree: true })
        for (const a of animations) {
          a.pause()
          a.currentTime = ms
        }
        const style = getComputedStyle(circle)
        const radius = parseFloat(style.r)
        const half = parseFloat(style.strokeWidth) / 2
        const box = disc.getBoundingClientRect()
        return {
          full: !!disc.closest('.full'),
          inner: radius - half,
          outer: radius + half,
          diameter: box.width,
          height: box.height,
          cx: box.x + box.width / 2,
          cy: box.y + box.height / 2,
          fraction: Number(
            disc.closest<HTMLElement>('.new-space-edge')!.style.getPropertyValue('--ring'),
          ),
        }
      },
      { dx, ms },
    )
  const partial = await pull(216, 0)
  expect(partial.full).toBe(false)
  expect(partial.fraction).toBeCloseTo(0.678, 2)
  expect(partial.cx).toBeCloseTo(236, 1)
  expect(partial.inner).toBeCloseTo(12.5, 1)
  await d.snap(info.outputPath('sidebar-partial.png'))
  const peak = await pull(156, 108)
  expect(peak.full).toBe(true)
  expect(peak.cx).toBeCloseTo(236, 1)
  expect(peak.cy).toBeCloseTo(height / 2, 1)
  expect(peak.diameter).toBeCloseTo(34.5, 1)
  expect(peak.height).toBeCloseTo(peak.diameter, 1)
  expect(peak.outer).toBeCloseTo(15, 2)
  expect(peak.inner).toBeCloseTo(3, 0)
  await d.snap(info.outputPath('sidebar-pulse.png'))
  await rail.evaluate((el) =>
    el
      .querySelector('.space-disc')!
      .getAnimations({ subtree: true })
      .forEach((a) => a.finish()),
  )
  await d.snap(info.outputPath('sidebar-full.png'))
  const back = await pull(-156, 100)
  expect(back.full).toBe(false)
  expect(back.cx).toBeCloseTo(236, 1)
  expect(back.diameter).toBe(30)
  expect(back.outer).toBeCloseTo(15, 2)
  expect(back.inner).toBeCloseTo(8.25, 0)
  await d.snap(info.outputPath('sidebar-reversal.png'))
  // Deliver two consecutive phases before the first return finishes.
  // A new gesture can grab the moving column on its first wheel event.
  await p.evaluate(() => {
    const off = window.arc.on('scrollPhase', (phase) => {
      if (phase === 'begin') {
        document.body.dataset.resumed = 'true'
        off()
      }
    })
  })
  const handle = await d.app.browserWindow(p)
  await handle.evaluate((w) => {
    w.webContents.send('arc:notice:scrollPhase', 'end')
    w.webContents.send('arc:notice:scrollPhase', 'begin')
  })
  await handle.dispose()
  await expect(p.locator('body')).toHaveAttribute('data-resumed', 'true')
  const again = await pull(448, 0)
  expect(again.full).toBe(true)
  await pull(-448, 0)
  await d.scrollPhase('end')
  await expect(rail.locator('.new-space-edge')).toHaveCount(0)
  await expect(rail.locator('.space-name')).toHaveText('Temp')
  expect((await d.snapshot()).spaces).toHaveLength(4)
  // A real keyboard move between the controls still gets a focus ring.
  if (process.platform !== 'darwin') {
    const close = rail.locator('.window-header .close-light')
    await close.focus()
    await p.keyboard.press('Tab')
    await expect(rail.locator('.window-header .min-light:focus-visible')).toHaveCount(1)
    await p.keyboard.press('Shift+Tab')
    await expect(rail.locator('.window-header .close-light:focus-visible')).toHaveCount(1)
  }
})

test('the empty Favorites border wraps from the right and the first tile replaces the dragged title', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.animations = false
  data.settings.sidebarWidth = 253
  data.spaces[0].theme = {
    ...emptyTheme,
    appearance: 'dark',
    intensity: 1,
    colors: ['#19192a'],
    palette: { shadedDark: '#1a1c64', shaded: '#32337e', midTone: '#7979ad', tintedLight: '#ecedff' },
  }
  data.spaces[1].theme = { ...emptyTheme, appearance: 'light', intensity: 1, colors: ['#e0e0e0'] }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const card = p.locator('.empty-favorites').first()
  await expect(card).toBeVisible()
  await d.resizeSidebar(253)
  await p.evaluate(() => document.fonts.ready.then(() => true))
  if (process.platform === 'darwin') {
    await expect(card.locator('[data-system-symbol="emptyFavoriteStar"]')).toBeVisible()
    await expect(card.locator('[data-system-symbol="emptyFavoriteDismiss"]')).toBeVisible()
  }
  const session = await p.context().newCDPSession(p)
  try {
    for (const scale of [1, 2]) {
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1024,
        height: 640,
        deviceScaleFactor: scale,
      })
      await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(scale)
      await p.mouse.move(750, 370)
      for (const [i, name] of ['dark', 'light'].entries()) {
        await p.locator('.sidebar .space-dot').nth(i).click()
        await expect(p.locator('.space-name').first()).toHaveText(data.spaces[i].name)
        await expect(card).toBeVisible()
        const edge = card.locator('.dashes path')
        await expect(edge).toHaveCSS('stroke-dasharray', '5.5px, 4.5px')
        const geometry = await card.evaluate((el) => {
          const shape = el.querySelector('path') as SVGPathElement
          const pathStart = shape.getPointAtLength(0)
          const { x, y, width, height } = el.getBoundingClientRect()
          const heading = el.querySelector('strong')!.getBoundingClientRect()
          const hint = el.querySelector('.favorite-hint')!.getBoundingClientRect()
          return {
            x,
            y,
            width,
            height,
            border: [pathStart.x, pathStart.y],
            title: heading.height,
            hint: [hint.width, hint.height, hint.y - y],
          }
        })
        expect(geometry).toEqual({
          x: 8,
          y: 90,
          width: 237,
          height: 93.5,
          border: [237.5, 46.75],
          title: 16,
          hint: [150, 30, 53],
        })
        const shot = await sidebarPixels(d, session, scale, 253, 110, 82)
        const file = info.outputPath('empty-card-' + name + '-' + scale + 'x.png')
        await writeFile(file, Buffer.from(shot, 'base64'))
        if (name === 'dark' && scale === 2) {
          // A reference card 237 pt wide has the long join halfway
          // down the right edge. Check the first whole dash on each side.
          const centers = await d.app.evaluate(({ nativeImage }, file) => {
            const image = nativeImage.createFromPath(file)
            const bitmap = image.toBitmap()
            const width = image.getSize().width
            return [
              [0, 14, 28],
              [0, 203, 24],
              [14, 0, 22],
              [490, 0, 24],
            ].map(([x, y, start]) => {
              const values = Array.from({ length: 18 }, (_, i) => {
                const t = 16 + i + start
                const offset = 4 * ((x || t) + width * (y || t))
                return bitmap[offset] + bitmap[offset + 1] + bitmap[offset + 2]
              })
              const base = Math.min(...values)
              const ink = values.map((v) => v - base)
              const mass = ink.reduce((s, k) => s + k, 0)
              return (start + ink.reduce((s, k, i) => s + (i + 0.5) * k, 0) / mass) / 2
            })
          }, file)
          for (const [i, target] of [18.75, 16.75, 15.75, 16.25].entries())
            expect(Math.abs(centers[i] - target), JSON.stringify(centers)).toBeLessThan(0.24)
        }
      }
      if (process.env.ARC_TYPE_SAMPLES === '1') {
        const { sampleEmptyCard } = await import('./emptyCardLabels')
        await sampleEmptyCard(p, session, info, scale)
      }
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
  await p.locator('.sidebar .space-dot').first().click()
  const from = p.locator('.side-row').filter({ hasText: 'Getting Started' }).first()
  await from.hover()
  await p.mouse.down()
  await p.mouse.move(130, 141, { steps: 13 })
  await expect(p.locator('.empty-favorites.receiving')).toBeVisible()
  const preview = p.locator('.drag-preview')
  await expect(preview).toHaveClass(/first-favorite/)
  expect(await preview.boundingBox()).toEqual({ x: 106.5, y: 117.5, width: 47, height: 47 })
  await expect(preview.locator('.row-title')).toHaveCount(0)
  await expect(preview.locator('.welcome-icon')).toBeVisible()
  await expect(card.locator('.dashes path')).toHaveCSS('stroke-dasharray', 'none')
  await expect(card.getByRole('button')).toHaveCount(0)
  await expect(card.locator('.favorite-hint')).toHaveCSS('opacity', '0.35')
  await d.snap(info.outputPath('empty-card-drop.png'))
  await p.mouse.move(120, 305, { steps: 7 })
  await expect(preview.locator('.row-title')).toHaveText('Getting Started')
  await p.mouse.move(130, 141, { steps: 7 })
  await expect(preview).toHaveClass(/first-favorite/)
  await p.mouse.up()
  await expect(p.locator('.favorite')).toHaveCount(1)
  await expect(card).toHaveCount(0)
})

test('a Retina sidebar keeps the palette title on all three folders and the selected tab', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.toolbar = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.animations = false
  space.theme = {
    ...emptyTheme,
    palette: primaryPalette(),
    appearance: 'dark',
    colors: ['#0f0f1d'],
    intensity: 1,
  }
  space.name = 'Space'
  space.icon = 'symbol:planet'
  for (const id of space.pinned.splice(0)) {
    const item = data.items[id]
    if (item.kind === 'folder') for (const child of item.children) delete data.items[child]
    delete data.items[id]
  }
  for (const [name, icon] of [
    ['Tools', 'symbol:flash'],
    ['Repos', ''],
    ['Very Interesting', 'symbol:heart'],
  ]) {
    const folder = newFolder(name)
    if (icon) folder.icon = icon
    folder.open = false
    data.items[folder.id] = folder
    space.pinned.push(folder.id)
  }
  const spaceId = space.id
  for (const site of [
    'mail.google.com/mail/u/0/',
    'calendar.google.com/',
    'mail.google.com/mail/u/1/',
    'chatgpt.com/',
  ]) {
    openTab(data, 'https://' + site, { spaceId, zone: 'favorites' }, '', false).sleeping = true
  }
  const tab = openTab(data, d.url, { spaceId, zone: 'today' })
  tab.name = 'Google'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const expanded = await roomForRetina(d)
  if (await p.locator('.sidebar .address').isVisible()) await p.keyboard.press(mod + '+Shift+d')
  await expect(p.locator('.sidebar .address')).toHaveCount(0)
  await p.mouse.move(650, 300)
  const session = await p.context().newCDPSession(p)
  try {
    await session.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 1010,
      height: 695,
      deviceScaleFactor: 2,
    })
    await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(2)
    const sidebar = p.locator('.sidebar')
    await expect(sidebar).toHaveCSS('width', '228px')
    const folders = sidebar.locator('.side-row.folder')
    await expect(folders).toHaveText(['Tools', 'Repos', 'Very Interesting'])
    const row = sidebar.locator('.side-row.tab.current')
    await expect(row).toHaveText('Google')
    await expect(sidebar.locator('.favorite')).toHaveCount(4)
    expect(await sidebar.locator('[data-tray-icon="chatgpt"]').boundingBox()).toEqual({
      x: 189.5,
      y: 60.5,
      width: 14,
      height: 14,
    })
    const png = await sidebarPixels(d, session, 2, 228, 370)
    await writeFile(info.outputPath('sidebar-retina.png'), Buffer.from(png, 'base64'))
    const rows = await sidebar.locator('.side-row.folder, .side-row.tab.current').evaluateAll((rs) =>
      rs.map((r) => {
        const b = r.getBoundingClientRect()
        return b.y + b.height / 2
      }),
    )
    const { peak, offsets } = await d.app.evaluate(
      ({ nativeImage }, { png, rows }) => {
        const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
        if (image.getSize().width !== 456) throw Error('Expected a two-pixel-per-point sidebar')
        // Layout boxes remain centered even if the nested SVG's paint
        // origin snaps a full pixel away. Check the center of the ink on
        // each of the four 94-pixel squares against the tile background.
        const offsets = [63, 173, 283, 393].map((center) => {
          const pixels = image.crop({ x: center - 24, y: 135 - 24, width: 48, height: 48 }).toBitmap()
          let total = 0
          let dx = 0
          let dy = 0
          for (let i = 0; i < 48 * 48; i++) {
            let ink = 0
            for (let c = 0; c < 3; c++)
              ink += Math.max(0, pixels[4 * i + c] - pixels[c]) / (255 - pixels[c])
            total += ink
            dx += ((i % 48) + 0.5 - 24) * ink
            dy += (Math.floor(i / 48) + 0.5 - 24) * ink
          }
          return [dx / total, dy / total]
        })
        const peak = rows.map((y) => {
          const area = image.crop({ x: 88, y: y * 2 - 18, width: 190, height: 36 }).toBitmap()
          let brightest = 0
          for (let off = 4; off < area.length; off += 4)
            if (area[off + 2] > area[brightest + 2]) brightest = off
          return Array.from<number>(area.subarray(brightest, brightest + 3)).reverse()
        })
        return { peak, offsets }
      },
      { png, rows },
    )
    for (const offset of offsets)
      expect(Math.max(...offset.map(Math.abs)), String(offset)).toBeLessThan(0.65)
    for (const rgb of peak) {
      for (const [channel, value] of [221, 223, 255].entries())
        expect(Math.abs(rgb[channel] - value), String(rgb)).toBeLessThan(6)
    }
    expect(rows).toEqual([158, 199, 240, 339])
    if (process.env.ARC_DETAIL_SAMPLES === '1') {
      const { sampleRetinaRows } = await import('./sidebarLabels')
      await sampleRetinaRows(p, session, info)
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
    if (expanded) await d.setWindowFullScreen(false)
  }
})

test('hover on New Tab keeps the label muted and reserves the selected fill for the Command Bar', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'light'
  data.settings.animations = false
  data.spaces[0].theme = { ...emptyTheme, appearance: 'light', colors: ['#f2e09b'], intensity: 1 }
  data.spaces[1].theme = { ...emptyTheme, appearance: 'dark', colors: ['#0f0f1d'], intensity: 1 }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const row = p.locator('.side-row.new-tab').first()
  await expect(row).toBeVisible()
  await p.mouse.move(580, 310)
  const resting = await row.boundingBox()
  await row.hover()
  await d.snap(info.outputPath('new-tab-light-hover.png'))
  await expect(row).toHaveAttribute('aria-pressed', 'false')
  await expect(row).toHaveCSS('box-shadow', 'none')
  await expect(row.locator('.row-icon')).toHaveCSS('color', 'rgba(0, 0, 0, 0.5)')
  await expect(row.locator('.new-tab-label')).toHaveCSS('color', 'rgba(0, 0, 0, 0.3)')
  expect(await row.boundingBox()).toEqual(resting)
  const pixel = await windowPixel(d, resting!.x + 130, resting!.y + 16)
  for (const [index, channel] of [233, 216, 149].entries()) {
    expect(Math.abs(pixel[index] - channel), pixel.join(',')).toBeLessThanOrEqual(2)
  }
  await row.click()
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await expect(row).not.toHaveCSS('box-shadow', 'none')
  await sidebarFill(row).toBe('rgba(255, 255, 255, 0.68)')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  const muted = await row.evaluate((el) => getComputedStyle(el).color)
  await row.hover()
  await sidebarFill(row).toBe('rgba(255, 255, 255, 0.09)')
  await expect(row).toHaveCSS('box-shadow', 'none')
  await expect(row.locator('.new-tab-label')).toHaveCSS('color', muted)
  await d.snap(info.outputPath('new-tab-dark-hover.png'))
})

test('closed folders share the Space symbol tint and keep their two panels on the row grid', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.settings.appearance = 'dark'
  data.settings.animations = false
  data.onboarded = true
  data.profiles[0].dismissedFavorites = true
  const space = data.spaces[0]
  space.name = 'Daily'
  space.icon = 'symbol:flash'
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    colors: ['#181818'],
    intensity: 1,
    palette: primaryPalette('#000000'),
  }
  const items = ['Stuff', 'AI', 'Watchlist'].map((name) => ({ ...newFolder(name), open: false }))
  for (const item of items) data.items[item.id] = item
  space.pinned.unshift(...items.map((item) => item.id))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.mouse.move(400, 326)
  const row = p.getByRole('button', { name: 'Stuff', exact: true })
  await expect(row).toBeVisible()
  const session = await p.context().newCDPSession(p)
  try {
    for (const scale of [2, 1]) {
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1024,
        height: 690,
        deviceScaleFactor: scale,
      })
      await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(scale)
      const bounds = (await row.boundingBox())!
      const y = bounds.y - 46
      expect(await row.locator('.folder-glyph').boundingBox()).toMatchObject({
        x: 17,
        y: y + 55,
        width: 18,
        height: 18,
      })
      const centers = await p
        .locator('.side-row.folder')
        .evaluateAll((nodes) => nodes.slice(0, 3).map((node) => node.getBoundingClientRect().y + 18))
      expect(centers).toEqual([y + 64, y + 105, y + 146])
      const png = await sidebarPixels(d, session, scale, 196, 177, y)
      await writeFile(info.outputPath('folder-' + scale + 'x.png'), Buffer.from(png, 'base64'))
      const sample = await d.app.evaluate(
        ({ nativeImage }, { png, scale }) => {
          const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
          const width = image.getSize().width
          const pixels = image.toBitmap()
          const at = (x: number, y: number) => pixels[4 * (width * y + x) + 1]
          let brightest = 0
          let ink = 0
          for (let y = 15 * scale; y < 31 * scale; y++) {
            for (let x = 18 * scale; x < 34 * scale; x++) {
              const value = at(x, y)
              brightest = Math.max(brightest, value)
              ink += (value - 24) / (240 - 24)
            }
          }
          // Away from the curves, at 2x the four rows in the rear tab
          // should be a flat midtone with two solid rows of ink above.
          const strip = (center: number) =>
            Array.from({ length: 10 }, (_, i) => at(23 * scale, (center - 9) * scale + i))
          return { brightest, ink: ink / (scale * scale), strip: [64, 105, 146].map(strip) }
        },
        { png, scale },
      )
      expect(Math.abs(sample.brightest - 240)).toBeLessThanOrEqual(2)
      // The 2× black and red reference bolts cover 69 and 69.4 pt².
      // The unadjusted SVG is about 64 pt².
      if (scale === 2) {
        expect(Math.abs(sample.ink - 69)).toBeLessThan(2.5)
        for (const strip of sample.strip) {
          expect(strip.slice(0, 2)).toEqual([240, 240])
          expect(strip.slice(3, 7)).toEqual([150, 150, 150, 150])
          expect(strip.slice(8, 10)).toEqual([240, 240])
        }
      }
    }
  } finally {
    await session.detach()
  }
})

test('a pinned tab marks navigation with a slash and slides its title for the reset preview', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.settings.appearance = 'dark'
  data.settings.animations = true
  data.settings.sidebarWidth = 229
  data.onboarded = true
  data.profiles[0].dismissedFavorites = true
  const space = data.spaces[0]
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    colors: ['#2c2c2c'],
    intensity: 1,
    palette: primaryPalette('#000000'),
  }
  const pos = { spaceId: space.id, zone: 'pinned' as const }
  const away = openTab(data, 'https://docs.example/page', pos, 'Developer bar: Console logs', false)
  away.sleeping = true
  away.pages[0].home = { url: 'https://docs.example/home', title: 'Docs' }
  const folder = newFolder('Project')
  space.pinned.push(folder.id)
  data.items[folder.id] = folder
  const child = openTab(data, d.url + 'next', { ...pos, folderId: folder.id })
  child.pages[0].home = { url: d.url, title: 'Home' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Italian Gardens')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // A slow drag to 229 snaps to the default 228. Use the same
  // one-point adjustment regardless of the host's pointer delivery rate.
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  await grip.dblclick()
  await expect(grip).toHaveAttribute('aria-valuenow', '228')
  await grip.press('ArrowRight')
  await expect(grip).toHaveAttribute('aria-valuenow', '229')
  await grip.blur()
  await p.mouse.move(400, 326)
  const pin = p.locator('.side-row.away:not(.developer)')
  const nested = p.locator('.side-row.away.current.developer')
  const label = pin.locator('.row-title')
  const icon = pin.locator('.return-pin')
  const subtitle = pin.locator('.pin-subtitle')
  const host = nested.locator('.row-title small')
  await expect(label).toHaveText('Developer bar: Console logs')
  await expect(host).toHaveText(new URL(d.url).host)
  await expect(nested.locator('.developer-outline')).toHaveCount(1)
  const session = await p.context().newCDPSession(p)
  try {
    await session.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 1024,
      height: 640,
      deviceScaleFactor: 2,
    })
    await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(2)
    await pin.evaluate(async (row) => {
      await Promise.allSettled(row.getAnimations().map((anim) => anim.finished))
    })
    const bounds = (await pin.boundingBox())!
    expect(bounds).toMatchObject({ x: 8, width: 213, height: 36 })
    expect(await nested.boundingBox()).toMatchObject({ x: 24, width: 197, height: 36 })
    const slash = pin.locator('.pin-slash')
    await expect(slash).toHaveCSS('color', 'rgba(255, 255, 255, 0.3)')
    await expect(slash).toHaveCSS('opacity', '1')
    expect(await slash.boundingBox()).toEqual({ x: 38, y: bounds.y + 10.5, width: 4, height: 15 })
    if (process.platform === 'darwin') {
      await expect(label).toHaveCSS('font-weight', '390')
      await expect(host).toHaveCSS('font-size', '11px')
      await expect(host).toHaveCSS('opacity', '0.64')
      await expect(slash).toHaveCSS('translate', '0px 0.5px')
      const detail = (await host.boundingBox())!
      const title = (await nested.locator('.row-title').boundingBox())!
      expect(detail.y - title.y).toBe(17)
      expect(detail.y + detail.height).toBeLessThanOrEqual(title.y + title.height)
    }
    const title = (await label.boundingBox())!
    expect(title.x).toBe(44)
    expect(bounds.x + bounds.width - title.x - title.width).toBe(8)
    await expect(label).toHaveCSS('padding-right', '2px')
    const png = await sidebarPixels(d, session, 2, 229, 140, bounds.y - 5)
    await writeFile(info.outputPath('away-pin-2x.png'), Buffer.from(png, 'base64'))
    // Listen from before pointer entry so even a busy host that skips
    // animation frames can confirm both directions ran.
    const moves = await pin.evaluateHandle((row) => {
      const events: string[] = []
      row.addEventListener('transitionrun', (event) => {
        if (!(event instanceof TransitionEvent) || !(event.target instanceof Element)) return
        if (event.target.matches('.row-title') && event.propertyName === 'transform')
          events.push('title')
        if (event.target.matches('.pin-subtitle') && event.propertyName === 'opacity')
          events.push('subtitle')
      })
      return events
    })
    await expect(label).toHaveCSS('transition-duration', '0.16s')
    await expect(subtitle).toBeHidden()
    await icon.hover()
    await expect(label).toHaveCSS('transform', 'matrix(1, 0, 0, 1, -2, -6)')
    await expect(subtitle).toHaveCSS('opacity', '0.58')
    await expect(slash).toHaveCSS('opacity', '0')
    await expect(pin.locator('.row-close')).toBeHidden()
    await sidebarFill(pin).toBe('rgba(0, 0, 0, 0)')
    expect(await subtitle.boundingBox()).toMatchObject({
      x: 44,
      y: bounds.y + 20.5,
      width: 167,
      height: 12,
    })
    await label.hover()
    await sidebarFill(pin).toBe('rgba(255, 255, 255, 0.09)')
    expect(await pin.evaluate((row) => getComputedStyle(row, '::before').left)).toBe('30px')
    await expect(label).toHaveCSS('transform', 'none')
    await expect(subtitle).toBeHidden()
    // Both halves hide the navigation mark. Only the icon shifts
    // the title and replaces the trailing control with a subtitle.
    await expect(slash).toHaveCSS('opacity', '0')
    const button = (await pin.locator('.row-close').boundingBox())!
    const body = (await label.boundingBox())!
    expect(button.x - body.x - body.width).toBe(13)
    expect(await moves.evaluate((events) => events.slice().sort())).toEqual([
      'subtitle',
      'subtitle',
      'title',
      'title',
    ])
    await moves.dispose()
    // The compact two-line variant trades the host for the action in
    // place. Reduced Motion also needs the same final positions.
    await p.emulateMedia({ reducedMotion: 'reduce' })
    const childLabel = nested.locator('.row-title')
    const y = (await childLabel.boundingBox())!.y
    await nested.locator('.return-pin').hover()
    await expect(slash).toHaveCSS('opacity', '1')
    await expect(host).toBeHidden()
    await expect(nested.locator('.pin-subtitle')).toBeVisible()
    expect((await childLabel.boundingBox())!.y).toBe(y)
    // CDP cannot reliably dispatch a leave from the sidebar into the
    // sibling WebContentsView. Stay in the same renderer for this check.
    await childLabel.hover()
    await expect(host).toBeVisible()
    await expect(nested.locator('.pin-subtitle')).toBeHidden()
    expect((await childLabel.boundingBox())!.y).toBe(y)
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
  // Also cross directly to a live webpage with a system pointer on
  // the disposable desktop, after returning to native display metrics.
  if (virtualDisplay) {
    const win = await d.app.browserWindow(p)
    const area = await win.evaluate((w) => w.getContentBounds())
    await win.dispose()
    const { cursor, scale } = await d.app.evaluate(
      ({ screen }, bounds) => ({
        cursor: screen.getCursorScreenPoint(),
        scale: screen.getDisplayMatching(bounds).scaleFactor,
      }),
      area,
    )
    const move = virtualPointer({ x: area.x * scale, y: area.y * scale })
    const button = (await nested.locator('.return-pin').boundingBox())!
    const point = { x: (button.x + button.width / 2) * scale, y: (button.y + button.height / 2) * scale }
    try {
      move(point)
      await expect(host).toBeHidden()
      await expect(nested.locator('.pin-subtitle')).toBeVisible()
      move({ x: 400 * scale, y: point.y })
      await expect(host).toBeVisible()
      await expect(nested.locator('.pin-subtitle')).toBeHidden()
    } finally {
      move({ x: (cursor.x - area.x) * scale, y: (cursor.y - area.y) * scale })
    }
  }
})

test('Developer Mode dashes follow the row through both width thresholds and a tab switch', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const outline = p.locator('.side-row.current .developer-outline rect:last-child')
  const divider = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (const [width, below, above] of [
    [225, 60, 80],
    [361, 80, 100],
  ]) {
    await d.resizeSidebar(width)
    await expect(outline).toHaveAttribute('pathLength', String(below))
    await divider.press('ArrowRight')
    await expect(divider).toHaveAttribute('aria-valuenow', String(width + 1))
    await expect(outline).toHaveAttribute('pathLength', String(above))
  }
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(outline).toHaveAttribute('pathLength', '100')
  await d.resizeSidebar(220)
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(outline).toHaveAttribute('pathLength', '60')
  await expect(p.locator('.developer-outline')).toHaveCount(1)
})
