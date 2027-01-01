import { test, expect, mod, primary, type Desktop } from './browser'
import { applicationAction as menu, pick } from './nativeMenu'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { readArcTheme } from '../../src/shared/arcFormat'
import { arrangeFill, padPoint, paletteAccent } from '../../src/shared/colors'

async function openTheme(d: Desktop) {
  const p = d.page
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await expect(p.locator('.theme-editor')).toBeVisible()
  await p.locator('.theme-editor').evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((anim) => anim.finished))
  })
}

test('click the grain dial to cycle textures, undo just the choice and persist it with the Space', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const before = await d.snapshot()
  await openTheme(d)
  const button = p.getByRole('button', { name: 'Cycle noise texture' })
  const slider = p.getByRole('slider', { name: 'Grain' })
  await expect(button).toHaveAttribute('data-texture', 'grain')
  await slider.press('Home')
  for (let i = 0; i < 6; i++) await slider.press('Shift+ArrowRight')
  const background = () =>
    p.locator('.app').evaluate((el) => getComputedStyle(el, '::after').backgroundImage)
  await expect.poll(background).toContain('texture-grain')
  await expect(button.locator('div')).toHaveCSS('background-image', /texture-dial/)
  await expect(button.locator('div')).toHaveCSS('opacity', '0.6')
  await expect
    .poll(() => p.locator('.app').evaluate((el) => getComputedStyle(el, '::after').opacity))
    .toBe('0.6')
  await d.snap(info.outputPath('space-grain.png'))
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuenow', '100')
  await button.click()
  await expect(button).toHaveAttribute('data-texture', 'sand')
  await expect.poll(background).toContain('texture-sand')
  await expect(button.locator('div')).toHaveCSS('background-image', /texture-sand/)
  await d.snap(info.outputPath('space-sand.png'))
  await button.click()
  await expect(button).toHaveAttribute('data-texture', 'denim')
  await expect.poll(background).toContain('texture-denim')
  await d.snap(info.outputPath('space-denim.png'))
  await button.click()
  await expect(button).toHaveAttribute('data-texture', 'tweed')
  await expect.poll(background).toContain('texture-tweed')
  await d.snap(info.outputPath('space-tweed.png'))
  await p.getByLabel('Next colors').click()
  await p.keyboard.press('ControlOrMeta+z')
  await expect(button).toHaveAttribute('data-texture', 'denim')
  await p.keyboard.press('ControlOrMeta+Shift+z')
  await expect(button).toHaveAttribute('data-texture', 'tweed')
  await expect(slider).toHaveAttribute('aria-valuenow', '100')
  expect((await d.snapshot()).spaces[0].theme).toEqual(before.spaces[0].theme)
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  const after = await d.snapshot()
  expect(after.spaces[0].theme.overlay).toBe('tweed')
  expect(after.spaces[0].theme.grain).toBe(1)
  expect(after.spaces[1].theme).toEqual(before.spaces[1].theme)
  await d.restart()
  await openTheme(d)
  const resumed = d.page.getByRole('button', { name: 'Cycle noise texture' })
  await expect(resumed).toHaveAttribute('data-texture', 'tweed')
  await resumed.press('Space')
  await expect(resumed).toHaveAttribute('data-texture', 'grain')
})

test('dragging the rim, wheel and keyboard adjust the texture with independent undo steps', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await openTheme(d)
  const slider = p.getByRole('slider', { name: 'Grain' })
  await slider.press('Home')
  const box = (await slider.boundingBox())!
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2
  await p.mouse.move(cx, cy - 32)
  await p.mouse.down()
  for (let n = 1; n <= 10; n++)
    await p.mouse.move(cx + 32 * Math.sin((n * Math.PI) / 20), cy - 32 * Math.cos((n * Math.PI) / 20))
  await p.mouse.up()
  await expect(slider).toHaveAttribute('aria-valuenow', '25')
  await p.keyboard.press('ControlOrMeta+z')
  await expect(slider).toHaveAttribute('aria-valuenow', '0')
  await p.keyboard.press('ControlOrMeta+Shift+z')
  await expect(slider).toHaveAttribute('aria-valuenow', '25')
  await p.mouse.move(cx, cy)
  await p.mouse.wheel(0, -120)
  await expect(slider).toHaveAttribute('aria-valuenow', '30')
  await p.keyboard.press('ControlOrMeta+z')
  await expect(slider).toHaveAttribute('aria-valuenow', '25')
  await p.getByRole('slider', { name: 'Intensity' }).press('Home')
  await expect(p.getByRole('slider', { name: 'Intensity' })).toHaveAttribute('aria-valuenow', '0')
  await p.keyboard.press('ControlOrMeta+z')
  await expect(p.getByRole('slider', { name: 'Intensity' })).not.toHaveAttribute('aria-valuenow', '0')
  await expect(p.locator('.grain-preview')).toHaveAttribute('data-texture', 'grain')
})

test('the intensity wave flattens at zero and the thumb keeps its grab point for a drag', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await openTheme(d)
  const p = d.page
  const wave = p.getByRole('slider', { name: 'Intensity' })
  await wave.press('Home')
  const readWave = () =>
    wave
      .locator('polyline')
      .first()
      .evaluate((path) => {
        const points = Array.from((path as SVGPolylineElement).points)
        const ys = points.map((p) => p.y)
        return { span: points.at(-1)!.x - points[0].x, height: Math.max(...ys) - Math.min(...ys) }
      })
  expect(await readWave()).toEqual({ span: 209, height: 0 })
  await wave.press('End')
  expect((await readWave()).height).toBeCloseTo(28.5, 2)
  const grip = wave.locator('span')
  const right = (await grip.boundingBox())!
  const start = right.x + 5
  const y = right.y + right.height / 2
  await p.mouse.move(start, y)
  await p.mouse.down()
  await expect(wave).toHaveAttribute('aria-valuenow', '100')
  await p.mouse.move(start - 101.4, y, { steps: 10 })
  await p.mouse.up()
  await expect(wave).toHaveAttribute('aria-valuenow', /^(49|50|51)$/)
  await p.keyboard.press('ControlOrMeta+z')
  await expect(wave).toHaveAttribute('aria-valuenow', '100')
  await p.mouse.move(70, 80)
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  for (let page = 0; page < 4; page++) await p.getByLabel('Next colors').click()
  await p.getByLabel('Preset 7').click()
  for (let page = 4; page > 0; page--) await p.getByLabel('Previous colors').click()
  await p.getByRole('slider', { name: 'Grain' }).press('Home')
  await wave.press('Home')
  for (let i = 0; i < 7; i++) await wave.press('Shift+ArrowRight')
  await expect(wave).toHaveAttribute('aria-valuenow', '70')
  await p.mouse.move(90, 80)
  await d.snap(info.outputPath('gray-theme.png'))
})

test('a dark swatch uses light glass while docked and a darker floating sidebar, even after restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await openTheme(d)
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  for (let page = 0; page < 4; page++) await p.getByLabel('Next colors').click()
  await p.getByLabel('Preset 8').click()
  await p.getByRole('slider', { name: 'Intensity' }).press('End')
  await p.getByRole('slider', { name: 'Grain' }).press('Home')
  await expect(p.locator('.grain-preview div')).toHaveCSS('opacity', '0')
  await d.snap(info.outputPath('gray-ring.png'))
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  const app = () => d.page.locator('.app')
  const read = () =>
    app().evaluate((el) => {
      const css = getComputedStyle(el)
      // A catalog color retains its fractional channels until the paint.
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.fillStyle = css.getPropertyValue('--base')
      ctx.fillRect(0, 0, 1, 1)
      return {
        base: [...ctx.getImageData(0, 0, 1, 1).data],
        opacity: Number(css.getPropertyValue('--window-opacity')),
      }
    })
  const values = { base: [53, 53, 53, 255], opacity: 1 - 0.26 * 0.515 }
  await expect(app()).toHaveClass(/light-ink/)
  await expect.poll(read).toEqual(values)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject({ colors: ['#1a1a1a'], material: 'light' })
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(read).toEqual(values)
  await d.snap(info.outputPath('gray-docked.png'))
  await d.guestKey('s', [primary])
  await expect(app()).toHaveClass(/sidebar-hidden/)
  await d.guestKey('Space', ['control'])
  await expect(app()).toHaveClass(/\bedge\b/)
  // The flat fallback still applies when transparency is reduced.
  // 10% at 74% opacity over 37 gives 28.49 before pixel rounding.
  await expect(app()).toHaveCSS(
    '--floating-gradient',
    /color\(srgb 0\.11172549 0\.11172549 0\.11172549\)/,
  )
  await d.snap(info.outputPath('gray-floating.png'))
})

test('palette paging slides one strip of nine swatches at the recorded pace and leaves the theme untouched', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const theme = (await d.snapshot()).spaces[0].theme
  await openTheme(d)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const track = p.locator('.palette-track')
  const previous = p.getByLabel('Previous colors')
  const next = p.getByLabel('Next colors')
  const first = p.getByLabel('Preset 1', { exact: true })
  const second = p.getByLabel('Preset 2', { exact: true })
  await expect(previous).toBeDisabled()
  await expect(p.getByRole('button', { name: /^Preset / })).toHaveCount(9)
  const origin = (await first.boundingBox())!
  const adjacent = (await second.boundingBox())!
  expect(adjacent.x - origin.x).toBe(29.5)
  await first.hover()
  await expect.poll(async () => (await first.boundingBox())!.width).toBeGreaterThan(26)
  expect(await second.boundingBox()).toEqual(adjacent)
  await p.mouse.down()
  await expect.poll(async () => (await first.boundingBox())!.width).toBeLessThan(23)
  await p.mouse.move(50, 60)
  await p.mouse.up()
  await track.evaluate((el) => {
    // A swatch finishing its press also sends a bubbling transitionrun.
    function freeze(event: Event) {
      if (event.target !== el) return
      el.removeEventListener('transitionrun', freeze)
      const animation = el.getAnimations()[0]
      animation.pause()
      animation.currentTime = 100
    }
    el.addEventListener('transitionrun', freeze)
  })
  await next.click()
  await expect.poll(() => track.evaluate((el) => el.getAnimations()[0]?.playState)).toBe('paused')
  const sample = (frame: number) =>
    track.evaluate((el, frame) => {
      const animation = el.getAnimations()[0]
      animation.currentTime = (frame * 1000) / 30
      return -new DOMMatrix(getComputedStyle(el).transform).m41 / el.getBoundingClientRect().width
    }, frame)
  for (const [frame, px] of [
    [1, 34.1],
    [2, 106.6],
    [3, 167.1],
    [4, 212.4],
    [5, 242.7],
    [6, 261.7],
    [7, 272.9],
    [8, 279.2],
    [9, 282.5],
    [10, 284.1],
  ]) {
    expect(Math.abs((await sample(frame)) * 285 - px)).toBeLessThan(0.5)
  }
  await sample(3)
  await d.snap(info.outputPath('palette-100ms.png'))
  await track.evaluate((el) => el.getAnimations()[0].finish())
  await expect.poll(async () => (await first.boundingBox())!.x).toBe(origin.x)
  await expect(first).toHaveCSS('background-image', /linear-gradient/)
  await expect(p.getByRole('button', { name: /^Preset / })).toHaveCount(9)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await previous.click()
  await expect(previous).toBeDisabled()
  expect(await track.evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(await first.boundingBox()).toEqual(origin)
  await p.keyboard.press('Escape')
  expect((await d.snapshot()).spaces[0].theme).toEqual(theme)
})

test('a three-color Space brings the overlay down both sides while preserving the upper corners', async ({
  desktop: d,
}, info) => {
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
    blendedGradient: {
      baseColors: [color(1, 0, 0), color(0, 1, 0)],
      overlayColors: [color(0, 0, 0, 0), color(0, 1, 1)],
      modifiers: { intensityFactor: 1, noiseFactor: 0 },
      translucencyStyle: 'light',
    },
  })!
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.launch-light')).toHaveCount(0)
  async function sample(name: string, preview = false) {
    const file = info.outputPath(name + '.png')
    await d.snap(file)
    const box = preview
      ? (await d.page.locator('.manager-card').first().boundingBox())!
      : { x: 0, y: 0, width: 1024, height: 640 }
    const edges = await d.app.evaluate(
      ({ nativeImage }, { file, box }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / 1024
        function rgb(x: number, y: number) {
          const strip = image.crop({
            x: Math.round((box.x + x) * scale),
            y: Math.round((box.y + box.height * y) * scale),
            width: 2,
            height: 2,
          })
          return Array.from<number>(strip.toBitmap().subarray(0, 3)).reverse()
        }
        return [4, box.width - 6].map((x) => [rgb(x, 0.09), rgb(x, 0.5), rgb(x, 0.91)])
      },
      { file, box },
    )
    const report = JSON.stringify({ box, edges })
    // The base blend has almost no blue. The third color therefore adds
    // the same blue at either edge, regardless of the aspect ratio.
    for (const [top, middle, bottom] of edges) {
      expect(bottom[2] - top[2], report).toBeGreaterThan(95)
      const progress = (middle[2] - top[2]) / (bottom[2] - top[2])
      expect(progress, report).toBeCloseTo(0.64, 1)
    }
    return edges
  }
  const [left, right] = await sample('space-three-colors')
  expect(left[0][0] - left[0][1]).toBeGreaterThan(85)
  expect(right[0][1] - right[0][0]).toBeGreaterThan(55)
  expect(right[0][1] - left[0][1]).toBeGreaterThan(80)
  expect(right[2][1] - left[2][1]).toBeLessThan(25)
  expect(left[2][0] - right[2][0]).toBeGreaterThan(50)

  await d.page.getByRole('button', { name: 'Library', exact: true }).click()
  await d.page.getByRole('button', { name: 'Spaces', exact: true }).click()
  await expect(d.page.locator('.manager-card')).toHaveCount(2)
  await sample('space-three-colors-card', true)
})

test('the theme pad uses the dots and wheel of the imported appearance and a click leaves both fills alone', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'light'
  const color = ([red, green, blue]: number[]) => ({
    red,
    green,
    blue,
    alpha: 1,
    colorSpace: 'extendedSRGB',
  })
  const raw = arrangeFill('#6cbad9', 3, 'opposite', [0.4235, 0.7294, 0.851])
  const theme = readArcTheme({
    background: {
      appearanceBased: {
        light: { blendedSingleColor: { color: color([0.9, 0.45, 0.6]) } },
        dark: {
          blendedGradient: {
            baseColors: raw.extended!.slice(0, 2).map(color),
            overlayColors: [{ ...color([0, 0, 0]), alpha: 0 }, color(raw.extended![2])],
            wheel: { complimentary: {} },
            modifiers: { intensityFactor: 0.93, noiseFactor: 0.12 },
          },
        },
      },
    },
  })!
  data.spaces[0].theme = theme
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const original = (await d.snapshot()).spaces[0].theme
  const p = d.page
  const mode = (name: string) => p.getByRole('button', { name, exact: true }).click()
  const knobs = p.locator('.pad-knob')
  const locations = () =>
    knobs.evaluateAll((all) =>
      all.map((el) => {
        const { left, top } = (el as HTMLElement).style
        return [parseFloat(left), parseFloat(top)].map(Math.round)
      }),
    )
  const positions = (fill: typeof raw) =>
    fill.colors.map((c, i) => {
      const { x, y } = padPoint(c, fill.extended?.[i])
      return [x, y].map(Math.round)
    })
  await openTheme(d)
  await expect(knobs).toHaveCount(1)
  await mode('Dark')
  await expect(knobs).toHaveCount(3)
  expect(await locations()).toEqual(positions(raw))
  await d.snap(info.outputPath('space-dark-pad.png'))
  const last = knobs.nth(2)
  await last.click()
  expect(await locations()).toEqual(positions(raw))
  await mode('Remove color')
  await expect(knobs).toHaveCount(2)
  expect(await locations()).toEqual(
    positions(arrangeFill(raw.colors[0], 2, 'opposite', raw.extended![0])),
  )
  await p.keyboard.press('ControlOrMeta+z')
  await expect(knobs).toHaveCount(3)
  expect(await locations()).toEqual(positions(raw))
  await mode('Light')
  await expect(knobs).toHaveCount(1)
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toEqual(original)
})

test('a light Arc gradient keeps the second color and mixes both dots underneath the glass', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'light'
  const color = (red: number, blue: number) => ({
    red,
    green: 0,
    blue,
    alpha: 1,
    colorSpace: 'extendedSRGB',
  })
  const gradient = (red: number, blue: number) =>
    readArcTheme({
      background: {
        single: {
          _0: {
            isVibrant: true,
            style: {
              color: {
                _0: {
                  blendedGradient: {
                    _0: {
                      baseColors: [color(red, 0), color(0, blue)],
                      overlayColors: [],
                      modifiers: { intensityFactor: 0.8, noiseFactor: 0 },
                      translucencyStyle: 'light',
                    },
                  },
                },
              },
            },
          },
        },
      },
    })!
  data.spaces[0].theme = gradient(1, 1)
  data.spaces[1].theme = gradient(1.03, 1.08)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.launch-light')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme.colors).toEqual(['#ff0000', '#0000ff'])
  async function measure(name: string) {
    const file = info.outputPath(name + '.png')
    await d.snap(file)
    const patches = await d.app.evaluate(({ nativeImage }, file) => {
      const image = nativeImage.createFromPath(file)
      const scale = image.getSize().width / 1024
      function rgb(x: number, y: number) {
        const strip = image.crop({
          x: Math.round(x * scale),
          y: Math.round(y * scale),
          width: 2,
          height: 2,
        })
        return Array.from<number>(strip.toBitmap().subarray(0, 3)).reverse()
      }
      return [rgb(103, 4), rgb(628, 4), rgb(1002, 4), rgb(1018, 588)]
    }, file)
    const [start, [red, green, blue], upperRight, end] = patches
    const report = JSON.stringify(patches)
    expect(start[0] - start[2], report).toBeGreaterThan(85)
    expect(upperRight[2] - upperRight[0], report).toBeGreaterThan(70)
    expect(end[2] - end[0], report).toBeGreaterThan(125)
    // Halfway is 38% of the window diagonal. Subtract the neutral background
    // so a live desktop and a fixed preview can use the same test.
    expect(Math.abs((red + blue) / 2 - green - 43), report).toBeLessThan(9)
    return patches
  }
  const ordinary = await measure('space-two-colors')
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const extended = await measure('space-wide-colors')
  // An endpoint clipped before compositing would lose the extra blue.
  const contrast = ([r, , b]: number[]) => b - r
  const difference = contrast(extended[3]) - contrast(ordinary[3])
  expect(difference, JSON.stringify({ ordinary, extended })).toBeGreaterThan(5)
})

test('a three-color Space mixes extended colors in the base and overlay before clipping', async ({
  desktop: d,
}, info) => {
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
  const sample = (red: number, green: number, blue: number) =>
    readArcTheme({
      blendedGradient: {
        baseColors: [color(1, 0, 0), color(red, 0, blue)],
        overlayColors: [color(0, 0, 0, 0), color(0, green, 0)],
        modifiers: { intensityFactor: 0.8, noiseFactor: 0 },
        translucencyStyle: 'light',
      },
    })!
  data.spaces[0].theme = sample(0, 1, 1)
  data.spaces[1].theme = sample(-0.16, 1.08, 1.08)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.launch-light')).toHaveCount(0)
  async function patch(name: string, width = 1024) {
    const file = info.outputPath(name + '.png')
    await d.snap(file)
    return d.app.evaluate(
      ({ nativeImage }, { file, width }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / width
        const row = (x: number, y: number) => {
          const pixels = image
            .crop({
              x: Math.round(x * scale),
              y: Math.round(y * scale),
              width: 3,
              height: 3,
            })
            .toBitmap()
          return [2, 1, 0].map((c) => {
            let total = 0
            for (let i = c; i < pixels.length; i += 4) total += pixels[i]
            return Math.round((total * 4) / pixels.length)
          })
        }
        // Halfway between the two base dots always lies 38% along the
        // projection, even though its position on the top edge moves.
        return {
          corner: row(width - 6, 588),
          middle: row((width + 640) * 0.38 - 5, 4),
        }
      },
      { file, width },
    )
  }
  const ordinary = await patch('space-three-plain')
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  expect((await d.snapshot()).spaces[1].theme.extended?.[1]).toEqual([-0.16, 0, 1.08])
  const extended = await patch('space-three-extended')
  const delta = extended.corner.map((value, i) => value - ordinary.corner[i])
  const detail = JSON.stringify({ ordinary, extended, delta })
  expect(delta[0], detail).toBeLessThan(-5)
  expect(delta[1], detail).toBeGreaterThan(5)
  expect(delta[2], detail).toBeGreaterThan(4)
  const owner = await d.app.browserWindow(d.page)
  await owner.evaluate((win) => win.setContentSize(804, 640))
  await expect.poll(() => d.page.evaluate(() => [innerWidth, innerHeight])).toEqual([804, 640])
  const compact = await patch('space-three-compact', 804)
  for (const key of ['corner', 'middle'] as const) {
    for (const [i, channel] of compact[key].entries()) {
      expect(Math.abs(channel - extended[key][i]), JSON.stringify({ compact, extended })).toBeLessThan(5)
    }
  }
})

test('a dark Space on a light desktop keeps the same material in Library, drafts and horizontal paging', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  for (const space of data.spaces)
    space.theme = {
      colors: ['#1a1a1a'],
      angle: 45,
      appearance: 'auto',
      material: 'dark',
      accent: space.theme.accent,
      contentAppearance: 'dark',
      intensity: 0.3,
      grain: 0,
    }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page,
    win = await d.app.browserWindow(p)
  await expect(p.locator('.space-name')).toHaveText('Personal')
  const sample = (selector: string) =>
    p.locator(selector).evaluate((node) => getComputedStyle(node).getPropertyValue('--base').trim())
  const desktop = async (systemDark: boolean) => {
    await win.evaluate(
      (w, systemDark) => w.webContents.send('arc:notice:appearance', { dark: true, systemDark }),
      systemDark,
    )
  }
  try {
    await desktop(true)
    const dark = await sample('.app')
    await desktop(false)
    await expect.poll(() => sample('.app')).not.toBe(dark)
    const light = await sample('.app')
    await menu(d, 'newSpace')
    await expect(p.locator('.sidebar.draft-origin')).toBeAttached()
    expect(await sample('.sidebar.draft-origin')).toBe(light)
    await p.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(p.locator('.draft-sidebar')).toHaveCount(0)
    await p.getByRole('button', { name: 'Library', exact: true }).click()
    await p.locator('.library-rail').getByRole('button', { name: 'Spaces', exact: true }).click()
    const card = '.manager-card[aria-label="Work Space"]'
    await expect(p.locator(card)).toBeVisible()
    expect(await sample(card)).toBe(light)
    await p.keyboard.press('Escape')
    await expect(p.locator('.app')).not.toHaveClass(/with-library/)
    await d.scrollPhase('begin')
    const incoming = await p.locator('.sidebar').evaluate((el) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaX: 64, bubbles: true, cancelable: true }))
      const next = el.querySelector('.space-page.incoming')
      return next && getComputedStyle(next).getPropertyValue('--base').trim()
    })
    await d.scrollPhase('end')
    expect(incoming).toBe(light)
  } finally {
    await win.dispose()
  }
})

test('the floating dark sidebar follows a live page through the blur and keeps its one point rim', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  space.theme = {
    colors: ['#1a1a1a'],
    angle: 45,
    appearance: 'dark',
    material: 'light',
    accent: space.theme.accent,
    contentAppearance: 'dark',
    intensity: 1,
    grain: 0,
  }
  openTab(data, d.url, { zone: 'today', spaceId: space.id }, 'Hotel de Russie')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  await d.guestKey('s', [primary])
  const sidebar = p.locator('.sidebar').first()
  await expect(sidebar).toHaveCSS('visibility', 'hidden')
  const media = await p.context().newCDPSession(p)
  const transparency = (value: 'no-preference' | 'reduce') =>
    media.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value }],
    })
  await transparency('no-preference')
  const frame = (await p.locator('.page-frame.active webview').boundingBox())!
  const split = 505
  const blue = '#1126a1',
    red = '#db494a'
  const paint = (a: string, b: string) =>
    d.guest(`(() => {
    document.body.replaceChildren()
    document.body.style.cssText = "margin:0;background:transparent"
    document.documentElement.style.cssText = "background:linear-gradient(to bottom,${a} 0 ${split - frame.y}px,${b} 0) fixed"
    return true
  })()`)
  await paint(blue, red)
  await p.mouse.move(2, 410)
  await expect(p.locator('.app')).toHaveClass(/\bedge\b/)
  await expect.poll(() => sidebar.boundingBox()).toMatchObject({ x: 5.5, width: 228 })
  // Rest in the empty area below the sole Today tab. Its delayed title
  // tooltip would otherwise cover the document and rim samples.
  await p.mouse.move(148, 470)
  await expect(p.locator('.app')).toHaveClass(/live-sidebar/)
  await expect(sidebar.locator('.sidebar-paper')).toHaveCSS('--panel-alpha', '0.87')
  async function sample(name: string) {
    const file = info.outputPath('sidebar-under-' + name + '.png')
    await d.snap(file)
    return d.app.evaluate(
      ({ nativeImage }, { file, split }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / 1024
        function rgb(x: number, y: number) {
          const color = image
            .crop({ x: Math.round(x * scale), y: Math.round(y * scale), width: 1, height: 1 })
            .toBitmap()
          return [color[2], color[1], color[0]]
        }
        const offsets = [-76, -54, -18, 0, 18, 54, 76]
        return {
          scale,
          surface: rgb(256, split - 76),
          paper: offsets.map((dy) => rgb(83, split + dy)),
          exposed: [-76, 76].map((dy) => rgb(350, split + dy)),
          rim: Array.from({ length: Math.ceil(5 * scale) }, (_, i) => rgb(231 + i / scale, split - 76)),
        }
      },
      { file, split },
    )
  }
  // The exposed document and the clipped part under the sidebar can
  // advance a frame apart. Check the stripes in both, outside the shadow.
  // The video surface may pass through a YUV color conversion.
  const painted = async (name: string, topRed: number) => {
    let frame = await sample(name)
    // A native page can still cover the whole frame while the shell
    // switches it to a clipped surface. Also wait for the tinted part
    // to show the current orientation of the stripes.
    const ready = () => {
      const [top, bottom] = [frame.paper[0], frame.paper[6]]
      return (
        Math.abs(frame.exposed[0][0] - topRed) < 5 &&
        Math.abs(frame.surface[0] - topRed) < 20 &&
        Math.abs(top[0] - frame.exposed[0][0]) > 5 &&
        Math.sign(top[0] - bottom[0]) === Math.sign(topRed - frame.exposed[1][0])
      )
    }
    if (!ready())
      await expect
        .poll(async () => {
          frame = await sample(name)
          return ready()
        })
        .toBe(true)
    return frame
  }
  const first = await painted('blue-red', 17)
  await paint(red, blue)
  const second = await painted('red-blue', 219)
  const error = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  for (const [result, flipped] of [
    [first, false],
    [second, true],
  ] as const) {
    const detail = JSON.stringify(result)
    const paper = flipped ? result.paper.slice().reverse() : result.paper
    const exposed = flipped ? result.exposed.slice().reverse() : result.exposed
    expect(error(exposed[0], [17, 38, 161]), detail).toBeLessThan(5)
    expect(error(exposed[1], [219, 73, 74]), detail).toBeLessThan(5)
    expect(error(paper[0], [25, 28, 55]), detail).toBeLessThan(5)
    expect(error(paper[6], [57, 30, 30]), detail).toBeLessThan(5)
    expect(paper[2][0] - paper[0][0], detail).toBeGreaterThan(1)
    expect(paper[3][0], detail).toBeGreaterThan(35)
    expect(paper[3][0], detail).toBeLessThan(50)
    expect(paper[6][0] - paper[4][0], detail).toBeGreaterThan(1)
    const edge = (flipped ? paper[6] : paper[0]).map((v) => v * 0.7 + 255 * 0.3)
    expect(
      result.rim.filter((rgb) => error(rgb, edge) < 7),
      detail,
    ).toHaveLength(result.scale)
  }
  await transparency('reduce')
  await expect(sidebar.locator('.sidebar-paper')).toHaveCSS('--panel-alpha', '1')
  // The computed media query can change one compositor commit before
  // a capture returns the opaque panel. Wait for the stripe to disappear.
  let flat = await sample('reduced')
  const solid = () => error(flat.paper[0], flat.paper[6]) < 4
  if (!solid())
    await expect
      .poll(async () => {
        flat = await sample('reduced')
        return solid()
      })
      .toBe(true)
  expect(
    Math.max(...flat.paper.map((rgb) => error(rgb, [29, 29, 29]))),
    JSON.stringify(flat),
  ).toBeLessThan(4)
  await media.detach()
})

test('a saved Space with a missing accent still opens its tab, theme editor and restored sidebar', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  space.name = 'City Guides'
  space.theme = { ...space.theme, colors: ['#80303c'], material: 'light', grain: 0.22, overlay: 'denim' }
  const tab = openTab(data, d.url, { zone: 'pinned', spaceId: space.id }, 'Hotel de Russie')
  const stored = JSON.parse(JSON.stringify(data))
  delete stored.spaces[0].theme.accent
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(stored))
  await d.launch()
  const check = async () => {
    await d.ready('Hotel de Russie')
    await expect(d.page.locator('.space-name')).toHaveText('City Guides')
    await expect(d.page.locator('.app')).toHaveCSS('--key', '#80303c')
    const after = await d.snapshot()
    expect(after.spaces[0].id).toBe(space.id)
    expect(after.spaces[0].pinned).toContain(tab.id)
    expect(after.spaces[0].theme).toEqual({ ...space.theme, accent: paletteAccent('#80303c') })
  }
  await check()
  await openTheme(d)
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.theme-editor')).toHaveCount(0)
  await d.restart()
  await check()
})

test('changing a Space swatch never overrides the website appearance or flashes the opposite scheme', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'palette')
  await d.ready('Color sample')
  const dark = () => d.guest<boolean>('matchMedia("(prefers-color-scheme: dark)").matches')
  await menu(d, 'dark')
  await expect.poll(dark).toBe(true)
  await d.guest(`window.changes = []
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change',event=>window.changes.push(event.matches))
    document.querySelector('input').value = 'still typing'`)
  async function swatch(preset: number, color: string) {
    await openTheme(d)
    for (let i = 0; i < 2; i++) await p.getByLabel('Next colors').click()
    await p.getByLabel('Preset ' + preset).click()
    await p.getByRole('slider', { name: 'Intensity' }).press('End')
    await p.keyboard.press('Escape')
    await expect(p.locator('.theme-editor')).toHaveCount(0)
    await expect.poll(async () => (await d.snapshot()).spaces[0].theme.colors).toEqual([color])
  }
  await swatch(3, '#f1d1ec')
  await expect(p.locator('.app')).not.toHaveClass(/light-ink/)
  expect(await dark()).toBe(true)
  expect(await d.guest('window.changes')).toEqual([])
  await menu(d, 'light')
  await expect.poll(dark).toBe(false)
  await swatch(8, '#1a1a1a')
  await expect(p.locator('.app')).toHaveClass(/light-ink/)
  expect(await dark()).toBe(false)
  expect(await d.guest('window.changes')).toEqual([false])
  expect(await d.guest('document.querySelector("input").value')).toBe('still typing')
  await menu(d, 'auto')
  await expect.poll(() => d.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('system')
  const system = await d.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)
  await expect.poll(dark).toBe(system)
})

for (const dark of [false, true])
  test(
    'the default ' +
      (dark ? 'Dark' : 'Light') +
      ' Space follows window focus even without wallpaper showing',
    async ({ desktop: d }, info) => {
      const data = createWorkspace()
      data.onboarded = true
      data.settings.appearance = dark ? 'dark' : 'light'
      const color = (r: number, g: number, b: number) => ({
        red: r / 255,
        green: g / 255,
        blue: b / 255,
        alpha: 1,
        colorSpace: 'extendedSRGB',
      })
      const half = (light: boolean) => ({
        isVibrant: false,
        blendedGradient: {
          baseColors: light
            ? [color(200, 202, 255), color(255, 229, 229)]
            : [color(1, 2, 31), color(26, 0, 31)],
          modifiers: { intensityFactor: light ? 0.5 : 0.8, noiseFactor: 0 },
        },
      })
      const space = data.spaces[1]
      data.lastSpaceId = space.id
      space.theme = readArcTheme({
        background: { appearanceBased: { light: half(true), dark: half(false) } },
      })!
      await d.shutdown()
      await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
      await d.launch()
      const p = d.page
      const root = p.locator('.app')
      const main = await d.app.browserWindow(p)
      await main.evaluate((w) => w.setContentSize(1280, 800))
      await expect(p.locator('.empty-page')).toBeVisible()
      await p.mouse.move(640, 420)
      const capture = async (name: string) => {
        const file = info.outputPath((dark ? 'dark-' : 'light-') + name + '.png')
        // No embedded page on an empty Space. Capture only this renderer,
        // including the part obscured by Settings on the desktop.
        await p.screenshot({ path: file, animations: 'disabled' })
        return d.app.evaluate(({ nativeImage }, file) => {
          const image = nativeImage.createFromPath(file)
          const scale = image.getSize().width / 1280
          function patch(x: number, y: number) {
            const pixels = image
              .crop({ x: Math.round(x * scale) - 2, y: Math.round(y * scale) - 2, width: 5, height: 5 })
              .toBitmap()
            return [2, 1, 0].map((ch) => {
              let sum = 0
              for (let i = ch; i < pixels.length; i += 4) sum += pixels[i]
              return Math.round(sum / (pixels.length / 4))
            })
          }
          return [20, 320, 500, 740]
            .map((y) => patch(150, y))
            .concat([patch(375, 275), patch(257, 397), patch(1050, 638)])
        }, file)
      }
      await d.waitForWindowFocus(p)
      await expect(root).not.toHaveClass(/inactive/)
      const active = await capture('front')
      const opened = d.app.waitForEvent('window')
      await p.keyboard.press(mod + '+Comma')
      const settings = await opened
      await expect(root).toHaveClass(/inactive/)
      const inactive = await capture('behind')
      await settings.close()
      await main.evaluate((w) => w.focus())
      await main.dispose()
      await expect(root).not.toHaveClass(/inactive/)
      const returned = await capture('again')
      const details = JSON.stringify({ dark, active, inactive, returned })
      expect(returned).toEqual(active)
      // Arc 1.177, 1280 × 800, sRGB. Each Light patch was measured
      // twice (within one level). The published Dark sample is near the top.
      const reference = dark
        ? [[37, 37, 55]]
        : [
            [220, 219, 243],
            [225, 222, 241],
            [228, 223, 239],
            [232, 224, 237],
          ]
      for (const [row, expected] of reference.entries())
        for (const [ch, value] of expected.entries())
          expect(Math.abs(active[row][ch] - value), details).toBeLessThan(3)
      // These two patches have the same x + y. Only the empty card differs.
      for (const [ch, value] of active[2].entries()) {
        const card = dark ? value + 20 : value * 0.34 + 255 * 0.66
        expect(Math.abs(active[4][ch] - card), details).toBeLessThan(2)
      }
      const amount = dark ? -27 : 12.5
      for (const [index, rgb] of active.entries())
        for (const [ch, c] of rgb.entries()) {
          const shift = index >= 4 && !dark ? 4 : amount
          expect(Math.abs(inactive[index][ch] - Math.min(c + shift, 255)), details).toBeLessThan(3)
        }
    },
  )

test('the appearance buttons stagger their stars, pause the sun and respect reduced motion', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await openTheme(d)
  // Use one free-standing swatch. On the starter gradient the second
  // handle sits partly underneath the sun.
  await p.getByLabel('Preset 1', { exact: true }).click()
  const controls = p.locator('.theme-editor .pad-options').first()
  const auto = controls.getByRole('button', { name: 'Auto' })
  const light = controls.getByRole('button', { name: 'Light' })
  const dark = controls.getByRole('button', { name: 'Dark' })
  const rays = controls.locator('.appearance-rays')
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  const bounds = await controls.locator('button').evaluateAll((nodes) =>
    nodes.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }),
  )
  const first = bounds[0]
  expect(first).toMatchObject({ width: 32, height: 32 })
  expect(bounds).toEqual([first, { ...first, x: first.x + 40 }, { ...first, x: first.x + 80 }])
  async function picture(name: string) {
    await p.mouse.move(60, 40)
    await controls.evaluate(async (el) => {
      await Promise.allSettled(
        el
          .getAnimations({ subtree: true })
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished),
      )
    })
    await p.screenshot({
      path: info.outputPath('appearance-' + name + '.png'),
      clip: { x: first.x - 40, y: first.y - 13, width: 204, height: 59 },
    })
  }
  const stars = (time: number) =>
    controls.locator('[aria-pressed="true"] .appearance-star').evaluateAll(
      (els, ms) =>
        els.map((el) => {
          const a = el.getAnimations()[0]
          a.pause()
          a.currentTime = ms
          return new DOMMatrix(getComputedStyle(el).transform).a
        }),
      time,
    )
  const moving = () =>
    controls.evaluate(
      (el) =>
        el
          .getAnimations({ subtree: true })
          .filter(
            (a) =>
              a instanceof CSSAnimation && a.effect?.getTiming().duration && a.playState === 'running',
          ).length,
    )
  await expect.poll(moving).toBe(3)
  expect(await stars(0)).toEqual([1, 1, 1])
  await picture('auto')
  const [big, middle, small] = await stars(300)
  expect(big).toBeCloseTo(0.54, 2)
  expect(middle).toBeLessThan(1)
  expect(small).toBe(1)
  expect((await stars(467))[1]).toBeCloseTo(0.33, 2)
  expect((await stars(633))[2]).toBeCloseTo(0.26, 2)
  await picture('twinkle')
  expect(await stars(1500)).toEqual([1, 1, 1])

  await light.click()
  await expect.poll(moving).toBe(1)
  await expect(rays).toHaveCSS('animation-play-state', 'running')
  const angle = () =>
    rays.evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return (Math.atan2(m.b, m.a) * 180) / Math.PI
    })
  // Keep the CSS play state live while sampling exactly half a second.
  await rays.evaluate((el) => {
    const a = el.getAnimations()[0]
    a.playbackRate = 0
    a.currentTime = 500
  })
  expect(await angle()).toBeCloseTo(22.5, 2)
  await picture('light')
  await dark.click()
  await expect.poll(moving).toBe(2)
  await expect(rays).toHaveCSS('animation-play-state', 'paused')
  expect(await angle()).toBeCloseTo(22.5, 2)
  expect(await stars(0)).toEqual([1, 1])
  await picture('dark')
  expect((await stars(350))[0]).toBeCloseTo(0.15, 2)
  expect((await stars(550))[1]).toBeCloseTo(0.04, 2)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await light.click()
  await expect(rays).toHaveCSS('animation-duration', '0s')
  await expect.poll(moving).toBe(0)
  await auto.click()
  await expect(auto.locator('.appearance-star').first()).toHaveCSS('animation-duration', '0s')
  await expect.poll(moving).toBe(0)
})

test('dragging a color behind the appearance controls keeps the grab point and clicking still switches', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await openTheme(d)
  const light = p.getByRole('button', { name: 'Light', exact: true })
  const auto = p.getByRole('button', { name: 'Auto', exact: true })
  const knob = p.getByLabel('Adjust color 2', { exact: true })
  const center = () =>
    knob.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })
  // On the starter gradient the second handle is directly under Light.
  const before = await center()
  expect(await light.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), before)).toBe(
    true,
  )
  await p.mouse.move(before.x + 1, before.y + 2)
  await p.mouse.down()
  await p.mouse.move(before.x + 1, before.y + 92, { steps: 10 })
  await p.mouse.up()
  const after = await center()
  expect(Math.abs(after.y - before.y - 90)).toBeLessThan(1)
  expect(Math.abs(after.x - before.x)).toBeLessThan(1)
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press(mod + '+z')
  await expect.poll(center).toEqual(before)
  await p.mouse.click(before.x, before.y)
  await expect(light).toHaveAttribute('aria-pressed', 'true')
  expect(await center()).toEqual(before)
  await auto.click()
  // Even a drag that ends within the same button must not trigger it.
  await p.mouse.move(before.x, before.y)
  await p.mouse.down()
  await p.mouse.move(before.x + 6, before.y + 3, { steps: 5 })
  await p.mouse.up()
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  const near = await center()
  expect(Math.abs(near.x - before.x - 6)).toBeLessThan(1)
  expect(Math.abs(near.y - before.y - 3)).toBeLessThan(1)

  // The primary handle has its own layer. Even directly under the sun,
  // both a click on the sun and a pull of the handle must remain possible.
  await p.getByLabel('Preset 4', { exact: true }).click()
  const main = p.getByLabel('Adjust color 1', { exact: true })
  const at = async (target: typeof main) => {
    const r = (await target.boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  const from = await at(main)
  const to = await at(light)
  await p.mouse.move(from.x, from.y)
  await p.mouse.down()
  await p.mouse.move(to.x, to.y, { steps: 10 })
  await p.mouse.up()
  const under = await at(main)
  expect(Math.hypot(under.x - to.x, under.y - to.y)).toBeLessThan(1.5)
  await light.click()
  await expect(light).toHaveAttribute('aria-pressed', 'true')
  await p.mouse.down()
  await p.mouse.move(to.x + 8, to.y + 60, { steps: 7 })
  await p.mouse.up()
  const moved = await at(main)
  expect(Math.abs(moved.x - under.x - 8)).toBeLessThan(1)
  expect(Math.abs(moved.y - under.y - 60)).toBeLessThan(1)
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
})

test('a mint swatch keeps its measured Display P3 palette after committing and restarting', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await openTheme(d)
  const p = d.page
  for (let page = 0; page < 2; page++) await p.getByLabel('Next colors').click()
  await p.getByLabel('Preset 7').click()
  await expect(p.getByLabel('Preset 7')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  async function sample() {
    const theme = (await d.snapshot()).spaces[0].theme
    expect(theme.colors).toEqual(['#defdeb'])
    expect(theme.extended?.[0][0]).toBeCloseTo(222.1 / 255, 4)
    return d.page.locator('.app').evaluate((el) => {
      const css = getComputedStyle(el)
      const ctx = document.createElement('canvas').getContext('2d', {
        colorSpace: 'display-p3',
        willReadFrequently: true,
      })!
      return ['--tone-deep', '--tone-dim', '--tone-mid', '--tone-light'].map((property) => {
        ctx.fillStyle = css.getPropertyValue(property)
        ctx.fillRect(0, 0, 1, 1)
        return Array.from(ctx.getImageData(0, 0, 1, 1, { colorSpace: 'display-p3' }).data).slice(0, 3)
      })
    })
  }
  const pixels = await sample()
  const reference = [
    [11, 101, 42],
    [24, 216, 90],
    [24, 216, 90],
    [228, 252, 236],
  ]
  for (let i = 0; i < 4; i++)
    for (let c = 0; c < 3; c++) expect(Math.abs(pixels[i][c] - reference[i][c])).toBeLessThanOrEqual(1)
  await d.snap(info.outputPath('mint-space.png'))
  await d.restart()
  expect(await sample()).toEqual(pixels)
})
