import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { THEMES, emptyTheme } from '../../src/shared/themes'
import { readArcTheme } from '../../src/shared/arcFormat'
import { expect, test, mod, primary, type Desktop } from './browser'

async function open(d: Desktop, dark = false) {
  if (dark) {
    const data = createWorkspace()
    data.onboarded = true
    data.settings.appearance = 'dark'
    data.spaces[0].theme = {
      ...THEMES.Graphite,
      appearance: 'dark',
      material: 'dark',
      colors: ['#313131'],
    }
    openTab(data, d.url, { spaceId: data.spaces[0].id, zone: 'today', index: 0 })
    await d.shutdown()
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    await d.launch()
  } else {
    await d.skip()
    await d.open()
  }
  await d.ready('Hotel de Russie')
  await d.page.emulateMedia({ reducedMotion: 'no-preference' })
  await d.page.locator('.sidebar .address').hover()
}

test('Capture shows a two-line hint on entry and depresses each held key without shifting its cap', async ({
  desktop: d,
}, info) => {
  await open(d, true)
  const p = d.page
  await p.locator('.sidebar .site-trigger').click()
  const capture = p.getByLabel('Capture a portion of this page', { exact: true })
  const tip = p.getByRole('tooltip')
  await capture.hover()
  await expect(tip).toHaveCount(0)
  await expect(tip).toContainText('Capture a portion of this page')
  const rect = (await capture.boundingBox())!
  const box = (await tip.boundingBox())!
  expect(box.x).toBeCloseTo(rect.x + rect.width / 2 + 18, 1)
  expect(box.y + box.height / 2).toBeCloseTo(rect.y + rect.height / 2 + 24.5, 1)
  expect(box.height).toBe(44)
  await expect(tip).toHaveCSS('background-color', 'rgb(38, 38, 38)')
  const shift = tip.locator('kbd').filter({ hasText: mod === 'Meta' ? '⇧' : 'Shift' })
  const cap = (await shift.boundingBox())!
  const glyph = (await shift.locator('span').boundingBox())!
  await p.keyboard.down('Shift')
  await expect(shift).toHaveAttribute('data-pressed', 'true')
  await expect(shift).toHaveCSS('transition-duration', '0.1s')
  await expect(shift.locator('span')).toHaveCSS('transition-duration', '0.1s')
  await expect.poll(async () => (await shift.locator('span').boundingBox())!.y).toBe(glyph.y + 1)
  expect(await shift.boundingBox()).toEqual(cap)
  await p.keyboard.down(mod)
  await expect(tip.locator('[data-pressed]')).toHaveCount(2)
  await p.keyboard.up('Shift')
  await expect(tip.locator('[data-pressed]')).toHaveCount(1)
  await p.keyboard.up(mod)
  await expect(tip.locator('[data-pressed]')).toHaveCount(0)
  await expect(shift).toHaveCSS('transition-duration', '0.11s')
  await expect(shift.locator('span')).toHaveCSS('transition-duration', '0.11s')
  await expect.poll(async () => (await shift.locator('span').boundingBox())!.y).toBe(glyph.y)
  await d.snap(info.outputPath('capture-tip.png'))
  await p.getByLabel('Capture the full page', { exact: true }).hover()
  await expect(tip).toHaveText('Capture the full page', { timeout: 450 })
  await capture.hover()
  await expect(tip).toContainText('Capture a portion of this page', { timeout: 450 })
  expect((await tip.boundingBox())!.height).toBe(28)
  await d.snap(info.outputPath('capture-tip-wide.png'))
  await d.guestKey('Escape')
  await expect(tip).toHaveCount(0)
  await p.locator('.dev-toolbar').getByLabel('Capture', { exact: true }).hover()
  await expect(tip).toContainText('Capture a portion of this page')
  await expect(tip.locator('kbd').last()).toHaveText('2')
})

test('Copy URL follows modifiers in a focused page, then waits for a new hover after the shortcut', async ({
  desktop: d,
}, info) => {
  await open(d)
  const p = d.page
  const id = await p
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  const shift = (down: boolean) =>
    d.app.evaluate(
      ({ webContents }, { id, down }) => {
        const page = webContents.fromId(id)!
        page.focus()
        page.sendInputEvent({
          type: down ? 'keyDown' : 'keyUp',
          keyCode: 'Shift',
          modifiers: down ? ['shift'] : [],
        })
      },
      { id, down },
    )
  const copy = p.locator('.sidebar .confirm-url')
  await copy.hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toContainText('Copy URL')
  await shift(true)
  await expect(tip.locator('kbd[data-pressed]')).toHaveText(mod === 'Meta' ? '⇧' : 'Shift')
  await d.snap(info.outputPath('copy-tip-held.png'))
  await shift(false)
  await expect(tip.locator('kbd[data-pressed]')).toHaveCount(0)
  await d.guestKey('C', [primary, 'shift'])
  await expect(p.locator('.toast')).toHaveText('Copied Current URL')
  await expect(tip).toHaveCount(0)
  await copy.hover({ position: { x: 11, y: 13 } })
  // Wait through the entire 600 ms idle period while still on the button.
  await p.waitForTimeout(800)
  await expect(tip).toHaveCount(0)
  await p.locator('.sidebar .site-trigger').hover()
  await expect(tip).toHaveText('Site Control Center')
  await copy.hover()
  await expect(tip).toContainText('Copy URL', { timeout: 450 })
})

test('a neutral developer bar uses the Space palette and separates the two capture controls by 28 points', async ({
  desktop: d,
}, info) => {
  await open(d, true)
  const p = d.page
  const bar = p.locator('.dev-toolbar')
  const keys = [
    'Copy Link',
    'Capture Window',
    'Capture',
    'Toggle Console',
    'Toggle Network Panel',
    'Inspect Element',
    'Extensions Menu',
    'Split View Menu',
  ]
  const centers: number[] = []
  for (const label of keys) {
    const box = (await bar.getByLabel(label, { exact: true }).boundingBox())!
    expect(box).toMatchObject({ width: 28, height: 28 })
    centers.push(box.x + box.width / 2)
  }
  expect(centers.map((x) => x - centers[0])).toEqual([0, 56, 84, 128.5, 156.5, 184.5, 229, 257])
  if (process.platform === 'darwin') {
    for (const [name, width, height] of [
      ['Camera', 17, 13],
      ['Terminal', 16, 13],
      ['Network', 14, 14],
      ['Inspect', 17, 17],
      ['Split', 13, 13],
    ] as const) {
      const shape = bar.locator('[data-system-symbol="developer' + name + '"]')
      await expect.poll(() => shape.boundingBox()).toMatchObject({ width, height })
    }
  }
  const button = bar.getByLabel('Capture Window', { exact: true })
  await expect(button.locator('svg rect')).toBeVisible()
  await expect(bar.locator('.dev-rule')).toHaveCount(3)
  const rgb = await bar.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.fillStyle = getComputedStyle(el).backgroundColor
    ctx.fillRect(0, 0, 1, 1)
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
  })
  expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThanOrEqual(1)
  expect(rgb[0]).toBeGreaterThan(58)
  expect(rgb[0]).toBeLessThan(78)
  const file = info.outputPath('developer-graphite.png')
  const frame = (await bar.boundingBox())!
  const width = await p.evaluate(() => innerWidth)
  await d.snap(file)
  // Inspect the top and bottom of the actual bar, where the text and
  // icons don't cover the two-percent white bands. Exclude transition pixels.
  const deltas = await d.app.evaluate(
    ({ nativeImage }, { file, frame, width }) => {
      const img = nativeImage.createFromPath(file)
      const size = img.getSize()
      const scale = size.width / width
      const bitmap = img.toBitmap()
      return [3, 34].map((y) => {
        const light: number[] = [],
          dark: number[] = []
        for (let x = 46; x < 405; x++) {
          const phase = (x - y) % 45
          if (Math.abs(phase - 14.5) < 3 || Math.abs(phase - 35.5) < 3) continue
          const pixel =
            Math.floor((frame.y + y) * scale) * size.width + Math.floor((frame.x + x) * scale)
          const value = bitmap[4 * pixel + 1]
          if (phase >= 14.5 && phase < 35.5) light.push(value)
          else dark.push(value)
        }
        const mean = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / a.length
        return mean(light) - mean(dark)
      })
    },
    { file, frame, width },
  )
  for (const difference of deltas) {
    expect(difference).toBeGreaterThan(1.5)
    expect(difference).toBeLessThan(6.5)
  }
})

test('a tab title tip stays put in its row, then moves immediately to the Archive button across its gap', async ({
  desktop: d,
}, info) => {
  await open(d)
  const p = d.page
  const row = p.locator('.today .side-row.tab.current')
  const title = row.locator('.row-title')
  const bounds = (await title.boundingBox())!
  const tip = p.getByRole('tooltip')
  const x = Math.floor(bounds.x + 31)
  const y = Math.floor(bounds.y + bounds.height / 2)
  await d.guest(
    "window.escaped = false; window.addEventListener('keydown', e => { if(e.key === 'Escape') window.escaped = true }); void 0",
  )
  await p.mouse.move(x, y)
  await expect(tip).toHaveCount(0)
  await expect(tip).toContainText('Hotel de Russie')
  await expect(tip.locator('small')).toHaveText('Double-click to rename')
  expect(await tip.boundingBox()).toMatchObject({ x: x + 13, y: y + 1, height: 43 })
  await p.mouse.move(x + 9, y + 3)
  expect(await tip.boundingBox()).toMatchObject({ x: x + 13, y: y + 1 })
  await d.snap(info.outputPath('tab-title-tip.png'))
  const close = row.locator('button.row-close')
  const button = (await close.boundingBox())!
  await p.mouse.move(button.x - 2, y)
  await p.mouse.move(button.x + 6, y)
  await expect(tip).toContainText('Archive this tab', { timeout: 500 })
  expect(await tip.boundingBox()).toMatchObject({
    x: button.x + button.width / 2 + 8,
    y: button.y + button.height / 2 + 7,
  })
  await d.guestKey('Escape')
  await expect(tip).toHaveCount(0)
  expect(await d.guest('window.escaped')).toBe(true)
})

test('tab titles wait for a stationary hover, take a short pause between rows and show the full wrapped label', async ({
  desktop: d,
}, info) => {
  await open(d, true)
  const p = d.page
  const label = 'Issues · GardenTools/arc · GitHub'
  await d.guest('document.title=' + JSON.stringify(label))
  const titles = p.locator('.today .side-row.tab .row-title')
  const long = titles.filter({ hasText: label })
  await expect(long).toBeVisible()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const other = titles.filter({ hasText: 'Italian Gardens' })
  await expect(other).toBeVisible()
  const a = (await long.boundingBox())!
  const b = (await other.boundingBox())!
  const tip = p.getByRole('tooltip')
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 4096)
  try {
    await p.mouse.move(a.x + 20, a.y + a.height / 2)
    await p.clock.runFor(1500)
    await expect(tip).toHaveCount(0)
    await p.clock.runFor(120)
    await expect(tip).toContainText(label)
    await expect(tip.locator('small')).toHaveText('Double-click to rename')
    // Allow the native page to move behind the tooltip.
    await p.clock.runFor(64)
    await d.snap(info.outputPath('tab-title-long.png'))
    expect((await tip.boundingBox())!.height).toBe(58)
    await p.mouse.move(b.x + 20, b.y + b.height / 2)
    await p.clock.runFor(95)
    await expect(tip).toHaveCount(0)
    await p.mouse.move(b.x + 24, b.y + b.height / 2)
    await p.clock.runFor(95)
    await expect(tip).toHaveCount(0)
    await p.clock.runFor(55)
    await expect(tip).toContainText('Italian Gardens')
    await p.mouse.move(600, 380)
    await expect(p.locator('.tip:not(.fading)')).toHaveCount(0)
    await p.clock.runFor(400)
    await p.mouse.move(a.x + 20, a.y + a.height / 2)
    await p.clock.runFor(400)
    await expect(tip).toHaveCount(0)
    await d.guestKey('Escape')
    await p.clock.runFor(1800)
    await expect(tip).toHaveCount(0)
  } finally {
    await p.clock.resume()
  }
})

test('Tab exposes the close action of a keyboard-focused row away from the pointer', async ({
  desktop: d,
}) => {
  await open(d)
  const p = d.page
  const row = p.locator('.today .side-row.tab.current')
  const close = row.locator('button.row-close')
  await row.focus()
  await p.keyboard.press('Tab')
  await expect(close).toBeFocused({ timeout: 1500 })
  await expect(close).toBeVisible()
  await p.keyboard.press('Shift+Tab')
  await expect(row).toBeFocused()
  await expect(close).toBeVisible()
})

test('Archive and Library tips follow browser appearance and keep the active Space’s shortcut colors', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'auto'
  data.settings.animations = false
  data.spaces[0].theme = { ...emptyTheme, appearance: 'dark' }
  openTab(data, d.url, { spaceId: data.spaces[0].id, zone: 'today', index: 0 })
  const color = (red: number, green: number, blue: number) => ({ red, green, blue, alpha: 1 })
  data.spaces[1].theme = readArcTheme({
    blendedSingleColor: { color: color(0.82, 0.39, 0.1), translucencyStyle: 'light' },
    semanticColorPalette: {
      appearanceBased: {
        light: {
          hover: color(0.86, 0.78, 0.69),
          maxContrastColor: color(0.42, 0.32, 0.18),
        },
        dark: {
          background: color(0.15, 0.1, 0.05),
          title: color(0.94, 0.91, 0.86),
        },
      },
    },
  })!
  data.spaces[1].theme.appearance = 'light'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  const p = d.page
  const tip = p.getByRole('tooltip')
  const library = p.getByRole('button', { name: 'Library', exact: true })
  const painted = () =>
    tip.evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d')!
      const label = getComputedStyle(el)
      const keys = getComputedStyle(el.querySelector('kbd')!)
      return [label.backgroundColor, label.color, keys.backgroundColor, keys.color].map((c) => {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = c
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3)
      })
    })
  const light = [
    [233, 234, 254],
    [10, 13, 75],
    [211, 212, 253],
    [33, 42, 251],
  ]
  const row = p.locator('.today .side-row.tab.current')
  await row.hover()
  await row.locator('button.row-close').hover()
  await expect(tip).toContainText('Archive this tab')
  expect(await painted()).toEqual(light)
  await d.snap(info.outputPath('archive-tip-light.png'))
  await library.hover()
  await expect(tip).toContainText('View Library')
  expect(await painted()).toEqual(light)
  const box = await tip.boundingBox()
  // A desktop appearance change keeps the tip up. An explicit menu
  // command has its own dismissal behavior, checked below.
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect.poll(painted).toEqual([[10, 13, 75], [222, 223, 253], light[2], light[3]])
  expect(await tip.boundingBox()).toEqual(box)
  await d.snap(info.outputPath('library-tip-dark.png'))
  await p.mouse.move(388, 121)
  await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(p.locator('.space-name').first()).toHaveText(data.spaces[1].name)
  await expect(p.locator('.app')).not.toHaveClass(/\bdark\b/)
  await library.hover()
  await expect(tip).toContainText('View Library')
  expect(await painted()).toEqual([
    [38, 26, 13],
    [240, 232, 219],
    [219, 199, 176],
    [107, 82, 46],
  ])
  await d.snap(info.outputPath('library-tip-imported.png'))
  await p.evaluate(() => window.arc.request('command', { id: 'light' }))
  await expect(tip).toHaveCount(0)
})
