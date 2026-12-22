import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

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
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuenow', '100')
  await button.click()
  await expect(button).toHaveAttribute('data-texture', 'denim')
  const background = () =>
    p.locator('.app').evaluate((el) => getComputedStyle(el, '::after').backgroundImage)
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
  await p.getByLabel('Previous colors').click()
  await p.getByLabel('Preset 7').click()
  await p.getByLabel('Next colors').click()
  await p.getByRole('slider', { name: 'Grain' }).press('Home')
  await wave.press('Home')
  for (let i = 0; i < 7; i++) await wave.press('Shift+ArrowRight')
  await expect(wave).toHaveAttribute('aria-valuenow', '70')
  await p.mouse.move(90, 80)
  await d.snap(info.outputPath('gray-theme.png'))
})
