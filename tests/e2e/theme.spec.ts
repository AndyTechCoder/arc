import { sidebarFill, test, expect } from './browser'
import { pick, applicationAction } from './nativeMenu'
test('the pad centers its controls, commits on dismissal and opens empty after removing the final swatch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  async function show() {
    await p.locator('.space-heading').hover()
    await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
    await expect(p.locator('.theme-editor')).toBeVisible()
  }
  await show()
  await expect(p.getByLabel('Previous colors')).toBeDisabled()
  for (let page = 0; page < 4; page++) await p.getByLabel('Next colors').click()
  await expect(p.getByLabel('Next colors')).toBeDisabled()
  await p.getByLabel('Preset 7').click()
  await expect(p.getByLabel('Add color')).toBeDisabled()
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(p.locator('.pad-grid')).toHaveCSS('opacity', '0.36')
  await expect(p.locator('.pad-grid')).toHaveCSS('mask-image', /texture-pad/)
  await d.snap(info.outputPath('theme-dark.png'))
  const pad = (await p.locator('.pad').boundingBox())!
  const grey = (await p.getByLabel('Adjust color 1').boundingBox())!
  expect(Math.abs(grey.x + grey.width / 2 - pad.x - 243)).toBeLessThan(0.5)
  expect(grey.y + grey.height / 2 - pad.y).toBe(170)
  const light = (await p.getByRole('button', { name: 'Light', exact: true }).boundingBox())!
  const plus = (await p.getByLabel('Add color').boundingBox())!
  expect([pad.width, pad.height]).toEqual([340, 340])
  expect([light.x - pad.x + 16, light.y - pad.y + 16]).toEqual([170, 40])
  expect([plus.x - pad.x + 16, plus.y - pad.y + 16]).toEqual([190, 308])
  await expect(p.locator('.grain-dial i')).toHaveCount(20)
  await p.getByLabel('Remove color').click()
  await expect(p.locator('.dot-sheet')).toContainText('Tap to pick a color for this space')
  expect((await d.snapshot()).spaces[0].theme.colors).toHaveLength(3)
  await p.getByRole('button', { name: 'Light', exact: true }).click()
  await expect(p.locator('.pad-grid')).toHaveCSS('opacity', '0.28')
  await d.snap(info.outputPath('theme-pad-light.png'))
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme.colors).toEqual([])
  await d.restart()
  await d.page.locator('.space-heading').hover()
  await pick(d, d.page.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await expect(d.page.locator('.dot-sheet')).toContainText('Tap to pick a color for this space')
  await expect(d.page.getByLabel('Next colors')).toBeDisabled()
  for (let page = 4; page > 1; page--) await d.page.getByLabel('Previous colors').click()
  await d.page.getByLabel('Preset 8').click()
  await expect(d.page.locator('.pad-knob')).toHaveCount(3)
  await d.snap(info.outputPath('theme-gradient.png'))
  await d.page.getByLabel('Remove color').click()
  await d.page.getByLabel('Add color').click()
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject({
    colors: ['#6cbad9', '#7f7edc', '#5cd8b8'],
    wheel: 'analogous',
  })
})

test('grabbing the rim preserves its offset, and swiping commits that Space’s color before the new list lands', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await p.getByLabel('Preset 4').click()
  const primary = p.getByLabel('Adjust color 1')
  const before = (await primary.boundingBox())!
  const cx = before.x + before.width / 2,
    cy = before.y + before.height / 2
  await p.mouse.move(cx + 13, cy + 6)
  await p.mouse.down()
  await p.mouse.move(cx - 12, cy + 42, { steps: 20 })
  await p.mouse.up()
  const after = (await primary.boundingBox())!
  expect(Math.abs(after.x + after.width / 2 - (cx - 25))).toBeLessThan(2)
  expect(Math.abs(after.y + after.height / 2 - (cy + 36))).toBeLessThan(2)
  const original = await d.snapshot()
  await p.mouse.move(86, 360)
  await p.mouse.wheel(178, 0)
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  await expect(p.locator('.space-name')).toHaveText([original.spaces[1].name])
  const next = await d.snapshot()
  expect(next.spaces[1].theme).toEqual(original.spaces[1].theme)
  expect(next.spaces[0].theme.colors).toHaveLength(1)
  expect(next.spaces[0].theme.colors[0]).not.toBe('#f25e6b')
  await expect(p.locator('.theme-transition')).toHaveCount(0)
})

test('the selected dark row loses its highlight and desktop translucency on blur, then regains them on focus', async ({
  desktop: d,
}) => {
  await d.page.emulateMedia({ reducedMotion: 'reduce' })
  await d.page.getByLabel('Continue', { exact: true }).click()
  await d.page.getByRole('button', { name: 'Start Browsing' }).click()
  await expect(d.page.locator('.favorite')).toHaveCount(2)
  await d.open()
  await d.ready('Hotel de Russie')
  await applicationAction(d, 'dark')
  const page = d.page
  const row = page.locator('.side-row.current.tab')
  await expect(page.locator('.app')).toHaveClass(/light-ink/)
  const read = () =>
    row.evaluate((node) => {
      const css = getComputedStyle(node)
      return {
        fill: getComputedStyle(node, '::before').backgroundColor,
        shadow: css.boxShadow,
        opacity: Number(css.getPropertyValue('--window-opacity')),
      }
    })
  const active = { fill: 'rgba(255, 255, 255, 0.2)', shadow: 'none', opacity: 0.89 }
  const favorite = page.locator('.favorite .favorite-surface').first()
  await page.mouse.move(540, 300)
  await expect.poll(read).toEqual(active)
  await expect(favorite).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.094)')
  const next = d.app.waitForEvent('window')
  await applicationAction(d, 'newWindow')
  const background = await next
  await expect(background.locator('.command')).toBeVisible()
  await expect.poll(read).toEqual({ fill: 'rgba(255, 255, 255, 0.1)', shadow: 'none', opacity: 1 })
  await expect(favorite).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.1)')
  await sidebarFill(page.locator('.address').first()).toBe('rgba(255, 255, 255, 0.1)')
  const main = await d.app.browserWindow(page)
  await main.evaluate((w) => w.focus())
  await main.dispose()
  await expect.poll(read).toEqual(active)
  await expect(favorite).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.094)')
})

test('an imported default has an empty pad in either appearance and Undo recovers both original fills', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const original = {
    appearance: 'auto',
    angle: 135,
    colors: ['#c8caff', '#ffe5e5'],
    intensity: 0.5,
    grain: 0,
    accent: '#1f2aff',
    material: 'light',
    vibrant: false,
    darkFill: {
      angle: 135,
      colors: ['#01021f', '#1a001f'],
      intensity: 0.8,
      grain: 0,
      extended: [
        [1 / 255, 2 / 255, 31 / 255],
        [26 / 255, 0, 31 / 255],
      ],
      accent: '#1f2aff',
      material: 'dark',
      vibrant: false,
    },
  }
  await d.page.evaluate(async (theme) => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'replace', path: ['spaces', 0, 'theme'], value: theme }])
  }, original)
  await d.restart()
  async function show() {
    await d.page.locator('.space-heading').hover()
    await pick(d, d.page.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
    await expect(d.page.locator('.dot-sheet')).toContainText('Tap to pick a color for this space')
    await expect(d.page.locator('.pad-knob')).toHaveCount(0)
    await expect(d.page.getByLabel('Remove color')).toBeDisabled()
    await expect(d.page.getByLabel('Add color')).toBeDisabled()
    await expect(d.page.getByRole('slider', { name: 'Intensity' })).toBeDisabled()
    await expect(d.page.getByRole('slider', { name: 'Grain' })).toBeDisabled()
    await expect(d.page.getByLabel('Cycle noise texture')).toBeDisabled()
    await expect(d.page.locator('.wave span, .grain-ring span')).toHaveCount(0)
  }
  await show()
  const p = d.page
  const slider = p.getByRole('slider', { name: 'Intensity' })
  await p.getByRole('button', { name: 'Light', exact: true }).click()
  await expect(slider).toHaveAttribute('aria-valuenow', '50')
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(slider).toHaveAttribute('aria-valuenow', '80')
  await p.getByLabel('Preset 1').click()
  await expect(p.locator('.pad-knob')).toHaveCount(1)
  await p.keyboard.press('ControlOrMeta+z')
  await expect(p.locator('.pad-knob')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject(original)
  await d.restart()
  await show()
  const page = d.page
  const wave = page.getByRole('slider', { name: 'Intensity' })
  const grain = page.getByRole('slider', { name: 'Grain' })
  const texture = page.getByLabel('Cycle noise texture')
  for (const [mode, amount] of [
    ['Dark', '80'],
    ['Light', '50'],
  ]) {
    await page.getByRole('button', { name: mode, exact: true }).click()
    await d.snap(info.outputPath('empty-pad-' + mode + '.png'))
    for (const control of [wave, grain, texture]) {
      const r = (await control.boundingBox())!
      await page.mouse.click(r.x + r.width - 7, r.y + r.height / 2)
      await page.mouse.wheel(0, -30)
    }
    await expect(wave).toHaveAttribute('aria-valuenow', amount)
    await expect(grain).toHaveAttribute('aria-valuenow', '0')
    await expect(texture).toHaveAttribute('data-texture', 'grain')
  }
  await page.getByLabel('Preset 4').click()
  await expect(wave).toBeEnabled()
  await wave.press('End')
  await wave.press('Shift+ArrowLeft')
  await wave.press('Shift+ArrowLeft')
  await expect(wave).toHaveAttribute('aria-valuenow', '80')
  await grain.press('End')
  await texture.click()
  await page.getByLabel('Remove color').click()
  await expect(wave).toBeDisabled()
  await expect(grain).toBeDisabled()
  await expect(texture).toBeDisabled()
  await page.getByLabel('Preset 3').click()
  await expect(wave).toHaveAttribute('aria-valuenow', '80')
  await expect(grain).toHaveAttribute('aria-valuenow', '100')
  await expect(texture).toHaveAttribute('data-texture', 'sand')
  await page.getByLabel('Remove color').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject({ colors: [], intensity: 0.8, grain: 0 })
  await d.restart()
  await show()
  await expect(d.page.getByRole('slider', { name: 'Intensity' })).toHaveAttribute('aria-valuenow', '50')
})
