import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { threeColorGradient } from '../../src/shared/themeGradient'
import { readArcTheme } from '../../src/shared/arcFormat'
import { test, expect, mod, primary } from './browser'
import { pick } from './nativeMenu'

test('an olive Space paints the extended folder tones in Display P3 before and after restart', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const key = { red: 0.1326, green: 0.1354, blue: -0.0207, colorSpace: 'extendedSRGB', alpha: 1 }
  data.spaces[0].theme = readArcTheme({
    blendedSingleColor: { color: key, translucencyStyle: 'dark', modifiers: { intensityFactor: 1 } },
  })!
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const painted = async () =>
    d.page
      .getByRole('button', { name: 'Arc Basics', exact: true })
      .locator('.folder-front rect')
      .first()
      .evaluate((rect) => {
        const css = getComputedStyle(rect)
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { colorSpace: 'display-p3', willReadFrequently: true })!
        function sample(color: string) {
          ctx.fillStyle = color
          ctx.fillRect(0, 0, 2, 2)
          return Array.from(ctx.getImageData(0, 0, 1, 1, { colorSpace: 'display-p3' }).data)
        }
        return {
          fill: css.fill,
          stroke: css.stroke,
          edge: sample(css.stroke),
          front: sample(css.fill),
          vivid: sample('color(srgb 1.08 -0.23 0.5)'),
          clipped: sample('#ff0080'),
          gradient: css.getPropertyValue('--window-fill').trim(),
          space: ctx.getContextAttributes().colorSpace,
        }
      })
  const first = await painted()
  console.log('Folder P3', JSON.stringify(first))
  expect(first.space).toBe('display-p3')
  expect(first.gradient).toContain('color(srgb')
  expect(first.stroke).toMatch(/color\(srgb .* -0\.335/)
  expect(first.fill).toContain('-0.0207')
  for (const [actual, target] of [
    [first.front, [34, 35, 0]],
    [first.edge, [245, 249, 0]],
    [first.vivid, [252, 0, 127]],
    [first.clipped, [234, 51, 127]],
  ]) {
    for (let i = 0; i < 3; i++) expect(Math.abs(actual[i] - target[i])).toBeLessThanOrEqual(2)
  }
  await d.snap(info.outputPath('olive-space.png'))
  await d.restart()
  expect(await painted()).toEqual(first)
  expect((await d.snapshot()).spaces[0].theme.extended).toEqual([[0.1326, 0.1354, -0.0207]])
})

test('the first knob stays under the pointer in the saturated middle of the P3 wheel', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await p.getByRole('button', { name: 'Preset 8' }).click()
  const pad = p.locator('.dot-sheet')
  const knob = p.getByLabel('Adjust color 1')
  const bounds = (await pad.boundingBox())!
  const point = { x: Math.round(bounds.x + 190), y: Math.round(bounds.y + 170) }
  await p.mouse.click(point.x, point.y)
  const coordinate = async () => {
    const r = (await knob.boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  const a = await coordinate()
  expect(Math.abs(a.x - point.x)).toBeLessThan(1)
  expect(Math.abs(a.y - point.y)).toBeLessThan(1)
  await expect(knob).toHaveCSS('background-color', /color\(srgb .* -/)
  await p.getByLabel('Add color').click()
  await p.getByLabel('Add color').click()
  await expect(p.locator('.pad-knob')).toHaveCount(3)
  await expect(pad.locator('polyline')).toHaveCount(0)
  const b = await coordinate()
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.04)
  await d.snap(info.outputPath('saturated-picker.png'))
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  const original = (await d.snapshot()).spaces[0].theme
  expect(original.extended).toHaveLength(3)
  expect(original.extended![0][1]).toBeLessThan(-0.05)
  await d.restart()
  expect((await d.snapshot()).spaces[0].theme).toEqual(original)
})

test('a Space uses separate Command Bar selection and focus colors until its palette is replaced', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const color = (red: number, green: number, blue: number, alpha = 1) => ({ red, green, blue, alpha })
  data.spaces[0].theme = readArcTheme({
    blendedSingleColor: { color: color(0.26, 0.18, 0.03), translucencyStyle: 'dark' },
    semanticColorPalette: {
      appearanceBased: {
        light: { focus: color(0.42, 0.31, 0.05), subtitle: color(0.97, 0.91, 0.83) },
        dark: { focus: color(0.475, 0.441, 0.381, 0.81), subtitle: color(0.49, 0.467, 0.38) },
      },
    },
  })!
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  const bar = p.locator('.command-layer')
  await p.keyboard.press(mod + '+t')
  await expect(bar).toBeVisible()
  const paint = () =>
    bar.evaluate((el) => {
      const style = getComputedStyle(el)
      return ['--focus', '--field-selection'].map((k) => style.getPropertyValue(k).trim())
    })
  expect(await paint()).toEqual(['color(srgb 0.475 0.441 0.381 / 0.81)', 'color(srgb 0.49 0.467 0.38)'])
  await d.snap(info.outputPath('semantic-command.png'))
  await p.keyboard.press('Escape')
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await p.getByRole('button', { name: 'Preset 5' }).click()
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme.semantic).toBeUndefined()
  await p.keyboard.press(mod + '+t')
  await expect(bar).toBeVisible()
  expect((await paint())[0]).not.toContain('0.475')
})

test('Developer toolbar uses the dark Space ink and unrounded focus even in Light Mode', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'light'
  const color = (red: number, green: number, blue: number, alpha = 1) => ({
    red,
    green,
    blue,
    alpha,
    colorSpace: 'extendedSRGB',
  })
  data.spaces[0].theme = readArcTheme({
    blendedSingleColor: { color: color(0.27, 0.26, 0.73), translucencyStyle: 'light' },
    semanticColorPalette: {
      appearanceBased: {
        light: { focus: color(0.2, 0.75, 0.3) },
        dark: {
          focus: color(0.294, 0.329, 1.021, 0.8075),
          foregroundPrimary: color(0.92, 0.93, 1),
          foregroundSecondary: color(0.5, 0.55, 1),
        },
      },
    },
  })!
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const toolbar = d.page.locator('.dev-toolbar')
  await expect(toolbar).toBeVisible()
  const sample = () =>
    toolbar.evaluate((toolbar) => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      function rgba(color: string) {
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data)
      }
      const input = toolbar.querySelector('input')!
      return {
        surface: rgba(getComputedStyle(toolbar).backgroundColor),
        ink: rgba(getComputedStyle(input).color),
        rule: rgba(getComputedStyle(toolbar.querySelector('.dev-rule')!).backgroundColor),
        selection: rgba(getComputedStyle(input, '::selection').backgroundColor),
      }
    })
  const colors = await sample()
  for (const [actual, reference] of [
    [colors.surface, [61, 68, 210, 255]],
    [colors.ink, [235, 237, 255, 255]],
    [colors.rule, [128, 140, 255, 115]],
    [colors.selection, [128, 140, 255, 153]],
  ])
    actual.forEach((v, i) => expect(Math.abs(v - reference[i])).toBeLessThanOrEqual(2))
  await d.snap(info.outputPath('developer-surface.png'))
  await d.page.evaluate(() => window.arc.request('command', { id: 'dark' }))
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
  expect(await sample()).toEqual(colors)
})

test('three-dot gradients keep colors outside sRGB on a Display P3 canvas', async ({ desktop: d }) => {
  await d.skip()
  const css = threeColorGradient(
    [
      [1.08, -0.23, 0.5],
      [0.6, 0.3, 0.2],
      [0, 0.3, 1],
    ],
    135,
    1,
    0,
  )
  const patches = await d.page.evaluate(async (css) => {
    async function read(src: string) {
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 640
      const ctx = canvas.getContext('2d', { colorSpace: 'display-p3', willReadFrequently: true })!
      const image = new Image()
      image.src = src
      await image.decode()
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const pixel = () => Array.from(ctx.getImageData(0, 0, 1, 1, { colorSpace: 'display-p3' }).data)
      const fromImage = pixel()
      ctx.fillStyle = 'color(srgb 1.08 -0.23 0.5)'
      ctx.fillRect(0, 0, 1, 1)
      const reference = pixel()
      ctx.fillStyle = 'color(srgb 1 0 0.5)'
      ctx.fillRect(0, 0, 1, 1)
      return { fromImage, reference, clipped: pixel() }
    }
    const url = css.slice(5, -2)
    const png = decodeURIComponent(url).match(/xlink:href="([^"]+)"/)![1]
    return [await read(url), await read(png)]
  }, css)
  const detail = JSON.stringify(patches)
  for (const { fromImage, reference, clipped } of patches) {
    expect(fromImage[3], detail).toBe(255)
    expect(fromImage[0] - clipped[0], detail).toBeGreaterThan(10)
    for (let i = 0; i < 3; i++) expect(Math.abs(fromImage[i] - reference[i]), detail).toBeLessThan(3)
  }
})

test('a gold Space generates the measured Command Bar and Developer toolbar colors without a saved palette', async ({
  desktop: d,
}, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'light'
  data.settings.animations = false
  data.spaces[0].theme = readArcTheme({
    blendedSingleColor: {
      color: {
        red: 0.97253412,
        green: 0.834938824,
        blue: 0.345750153,
        alpha: 1,
        colorSpace: 'extendedSRGB',
      },
      translucencyStyle: 'light',
    },
  })!
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const compare = (pixels: number[], expected: number[]) => {
    expect(pixels).toHaveLength(expected.length)
    pixels.forEach((v, i) =>
      expect(Math.abs(v - expected[i]), pixels + ' vs ' + expected).toBeLessThanOrEqual(1),
    )
  }
  async function sample() {
    await d.guestKey('T', [primary])
    const field = p.locator('.command-input input')
    await field.pressSequentially('twit')
    await expect(field).toHaveValue('twitch.tv')
    await expect(p.locator('.result.selected')).toBeVisible()
    return p.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      function color(selector: string, pseudo?: string) {
        const node = document.querySelector(selector)!
        ctx.clearRect(0, 0, 1, 1)
        ctx.fillStyle = getComputedStyle(node, pseudo).backgroundColor
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1).data)
      }
      return {
        selection: color('.command-input input', '::selection'),
        focus: color('.result.selected'),
        developer: color('.dev-toolbar'),
      }
    })
  }
  const light = await sample()
  compare(light.selection, [198, 187, 145, 255])
  compare(light.focus, [183, 170, 117, 255])
  compare(light.developer, [113, 96, 27, 255])
  await d.snap(info.outputPath('gold-field-light.png'))
  await p.keyboard.press('Escape')
  await p.evaluate(() => window.arc.request('command', { id: 'dark' }))
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
  const dark = await sample()
  compare(dark.selection, [126, 119, 94, 255])
  compare(dark.focus, [139, 119, 33, 206])
  expect(dark.developer).toEqual(light.developer)
  await d.snap(info.outputPath('gold-field-dark.png'))
})
