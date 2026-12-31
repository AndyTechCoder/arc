import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, mod, type Desktop } from './browser'
import { pick, applicationAction } from './nativeMenu'

async function colors(d: Desktop) {
  await d.page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  )
  const win = await d.app.browserWindow(d.page)
  try {
    return await win.evaluate(async (w) => {
      // All patches must describe the same presentation. Four separate
      // captures can straddle a compositor swap and yield a mixture of
      // background and foreground that can never match the next frame.
      const rows = [83, 221, 354, 549]
      const extent = rows[rows.length - 1] + 4 - rows[0]
      const strip = await w.capturePage({ x: 252, y: rows[0], width: 4, height: extent })
      const { width, height } = strip.getSize()
      const pixels = strip.toBitmap()
      if (!width || !height || pixels.length !== width * height * 4)
        throw new Error('The compositor did not return a readable material strip')
      const at = (y: number) => Math.round(((y - rows[0]) * height) / extent) * width * 4
      return rows.map((y) => {
        const channels = [0, 0, 0]
        const start = at(y)
        const end = at(y + 4)
        for (let i = start; i < end; i += 4) for (let c = 0; c < 3; c++) channels[c] += pixels[i + 2 - c]
        return channels.map((v) => (v * 4) / (end - start))
      })
    })
  } finally {
    await win.dispose()
  }
}

test('an empty dark page brightens the window material evenly, including on a light Space', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await p.mouse.move(600, 320)
  const card = p.locator('.panes>.empty-page')
  const lift = p.locator('.empty-lift')
  await expect(card).toBeVisible()
  await applicationAction(d, 'dark')
  // During a discrete switch each material has a lift of its own. Wait for
  // the outgoing material to retire before reading the resting page pixels.
  await expect(p.locator('.space-blend')).toHaveCount(0)
  await expect(lift).toHaveCount(1)
  await expect(lift).toBeVisible()
  for (const name of ['dark', 'pastel']) {
    if (name === 'pastel') {
      await p.locator('.space-heading').hover()
      await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
      await p.getByLabel('Preset 1', { exact: true }).click()
      await p.keyboard.press('Escape')
      await expect(p.locator('.theme-editor')).toHaveCount(0)
      await expect(p.locator('.app')).not.toHaveClass(/light-ink/)
      await p.mouse.move(700, 300)
    }
    await d.snap(info.outputPath('empty-' + name + '.png'))
    expect(await lift.boundingBox()).toEqual(await card.boundingBox())
    const bright = await colors(d)
    await lift.evaluate((el) => {
      ;(el as HTMLElement).style.visibility = 'hidden'
    })
    // The first capture after a layer swap can still show the previous
    // frame. Require all four patches to pass on the same reading.
    await expect(async () => {
      const base = await colors(d)
      for (let i = 0; i < base.length; i++)
        for (let c = 0; c < 3; c++) {
          const delta = bright[i][c] - base[i][c]
          expect(delta, 'Added light for swatch ' + i + ' at channel ' + c).toBeGreaterThanOrEqual(16)
          expect(delta, 'Added light for swatch ' + i + ' at channel ' + c).toBeLessThanOrEqual(24)
        }
    }).toPass({ intervals: [32, 64, 100], timeout: 3000 })
    await lift.evaluate((el) => {
      ;(el as HTMLElement).style.visibility = ''
    })
  }
  await applicationAction(d, 'light')
  await expect(lift).toHaveCount(0)
  await d.snap(info.outputPath('empty-light.png'))
  const white = await colors(d)
  const opacity = await card.evaluate((el) =>
    Number(getComputedStyle(el).getPropertyValue('--empty-veil')),
  )
  expect(opacity).toBeGreaterThanOrEqual(0.69)
  expect(opacity).toBeLessThanOrEqual(0.8)
  await card.evaluate((el) => {
    ;(el as HTMLElement).style.visibility = 'hidden'
  })
  await expect(async () => {
    const raw = await colors(d)
    for (let i = 0; i < raw.length; i++)
      for (let c = 0; c < 3; c++) {
        const expected = raw[i][c] * (1 - opacity) + 255 * opacity
        expect(Math.abs(white[i][c] - expected)).toBeLessThan(4)
      }
  }).toPass({ intervals: [32, 64, 100], timeout: 3000 })
  await card.evaluate((el) => {
    ;(el as HTMLElement).style.visibility = ''
  })
  await applicationAction(d, 'dark')
  await expect(lift).toBeVisible()
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(lift).toHaveCount(0)
})

test('Easels and Notes let the Space show through at the measured light and dark opacities', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const panes = p.locator('.panes')
  // Put a known gradient behind the page. A transparent window can sample
  // a different desktop on every Mac, so measure the backing pixels too.
  for (const id of ['newEasel', 'newNote'] as const) {
    await p.evaluate((id) => window.arc.request('command', { id }), id)
    const page = p.locator('.page-frame.visible.active')
    const editor = page.locator(id === 'newEasel' ? '.easel-editor' : '.note-editor')
    await expect(editor).toBeVisible()
    // Deselect the new title. Its size control covers the first swatch.
    if (id === 'newEasel') await p.getByLabel('Easel canvas').click({ position: { x: 449, y: 288 } })
    await p.mouse.move(640, 310)
    for (const appearance of ['light', 'dark'] as const) {
      await applicationAction(d, appearance)
      const dark = appearance === 'dark'
      await expect(editor).toHaveCSS(
        'background-color',
        dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(255, 255, 255, 0.85)',
        { timeout: 3000 },
      )
      await expect(page).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await panes.evaluate((el: HTMLElement) => {
        el.style.background = 'linear-gradient(#458ddc,#b86536)'
      })
      await page.evaluate((el: HTMLElement) => {
        el.style.opacity = '0'
      })
      // AppKit and Chromium can present the previous frame on the first
      // capture after a layer swap. Check that the backdrop is on screen.
      let backing: number[][] = []
      await expect
        .poll(async () => {
          backing = await colors(d)
          return backing[3][0] - backing[0][0]
        })
        .toBeGreaterThan(60)
      await page.evaluate((el: HTMLElement) => {
        el.style.opacity = ''
      })
      await expect
        .poll(
          async () => {
            const shown = await colors(d)
            return Math.max(
              ...backing.flatMap((rgb, i) =>
                rgb.map((value, c) => {
                  const expected = dark ? value * 0.5 : value * 0.15 + 255 * 0.85
                  return Math.abs(shown[i][c] - expected)
                }),
              ),
            )
          },
          { message: id + ' ' + appearance + ' material over four swatches' },
        )
        .toBeLessThan(4)
      await panes.evaluate((el: HTMLElement) => {
        el.style.background = ''
      })
      await d.snap(info.outputPath(id + '-' + appearance + '.png'))
    }
  }
})

test('an empty toolbar keeps the prompt centered between unavailable page controls', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(p.locator('.empty-page')).toBeVisible()
  await applicationAction(d, 'light')
  await applicationAction(d, 'toolbar')
  const host = await d.app.browserWindow(p)
  await host.evaluate((w) => w.setContentSize(639, 420))
  const toolbar = p.locator('.empty-toolbar')
  const address = toolbar.getByRole('button', { name: 'Search or Enter URL…' })
  await expect(address).toBeVisible()
  await p.getByRole('button', { name: 'Dismiss Favorites' }).click()
  const grip = (await p.getByRole('separator', { name: 'Resize Sidebar' }).boundingBox())!
  const start = grip.x + grip.width / 2
  const width = await p.locator('.sidebar').evaluate((s) => s.clientWidth)
  await p.mouse.move(start, 180)
  await p.mouse.down()
  await p.mouse.move(start + 196 - width, 180, { steps: 7 })
  await p.mouse.up()
  await p.mouse.move(580, 250)
  await expect.poll(() => toolbar.boundingBox()).toMatchObject({ x: 196, y: 10, width: 433, height: 33 })
  const controls = ['Back', 'Forward', 'Reload', 'Site Control Center', 'Split View Menu']
  const centers = [21, 58, 95, 376, 412]
  for (const [index, name] of controls.entries()) {
    const button = toolbar.getByRole('button', { name, exact: true })
    await expect(button).toBeDisabled()
    const rect = (await button.boundingBox())!
    expect(rect.x + rect.width / 2 - 196, name).toBeCloseTo(centers[index], 0)
  }
  const label = (await address.boundingBox())!
  expect(label.x + label.width / 2 - 196).toBeCloseTo(207, 0)
  await d.snap(info.outputPath('empty-toolbar.png'))
  const opened = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Comma')
  const settings = await opened
  await expect(p.locator('.app')).toHaveClass(/inactive/)
  await p.screenshot({ path: info.outputPath('empty-toolbar-behind.png'), animations: 'disabled' })
  await settings.close()
  await host.evaluate((w) => w.focus())
  await d.waitForWindowFocus(p)
  await address.click()
  await expect(p.getByRole('combobox', { name: /Search or Enter URL/ })).toBeFocused()
  await p.keyboard.press('Escape')
  // Only the address stays live as space for the disabled controls disappears.
  await host.evaluate((w) => w.setContentSize(430, 420))
  await host.dispose()
  await expect(address).toBeInViewport({ ratio: 1 })
  await expect.poll(() => toolbar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await address.click()
  await expect(p.getByRole('combobox', { name: /Search or Enter URL/ })).toBeFocused()
})

test('the empty page follows browser appearance across Spaces with a fixed window appearance', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.toolbar = false
  data.settings.appearance = 'light'
  data.items = {}
  const [personal, work] = data.spaces
  personal.pinned = []
  personal.activeId = null
  personal.theme = {
    ...personal.theme,
    appearance: 'dark',
    contentAppearance: 'dark',
    intensity: 1,
    grain: 0,
    colors: ['#17334c'],
  }
  work.theme = {
    ...work.theme,
    appearance: 'light',
    contentAppearance: 'light',
    intensity: 1,
    grain: 0,
    colors: ['#fbecc3'],
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const root = p.locator('.app')
  const card = p.locator('.panes>.empty-page')
  const field = card.getByRole('button', { name: 'Search or Enter URL…' })
  const lift = p.locator('.empty-lift')
  await expect(card).toBeVisible()
  await applicationAction(d, 'toolbar')
  await expect(field).toBeVisible()
  await expect(root).toHaveClass(/\bdark\b/)
  await expect(root).toHaveClass(/\blight-ink\b/)
  await d.snap(info.outputPath('empty-light-over-dark.png'))
  await expect(lift).toHaveCount(0)
  await expect(field).toHaveCSS('color', 'rgba(0, 0, 0, 0.6)')
  const first = await colors(d)
  expect(first[0][0]).toBeGreaterThan(168)
  await applicationAction(d, 'dark')
  await expect(lift).toBeVisible()
  await expect(field).toHaveCSS('color', 'rgba(255, 255, 255, 0.75)')
  await expect.poll(async () => (await colors(d))[0][0]).toBeLessThan(80)
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await expect(root).not.toHaveClass(/\bdark\b/)
  await expect(p.locator('.space-blend')).toHaveCount(0)
  await expect(lift).toHaveCount(1)
  await expect(field).toHaveCSS('color', 'rgba(0, 0, 0, 0.75)')
  await d.snap(info.outputPath('empty-dark-over-light.png'))
  await expect.poll(async () => (await colors(d))[0][2]).toBeLessThan(225)
  await applicationAction(d, 'light')
  await expect(lift).toHaveCount(0)
  await expect.poll(async () => (await colors(d))[0][2]).toBeGreaterThan(230)
})
