import { test, expect, type Desktop } from './browser'
import { pick, applicationAction } from './nativeMenu'

async function colors(d: Desktop) {
  await d.page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  )
  const win = await d.app.browserWindow(d.page)
  try {
    return await win.evaluate(async (w) => {
      const result: number[][] = []
      for (const y of [83, 221, 354, 549]) {
        const swatch = await w.capturePage({ x: 252, y, width: 4, height: 4 })
        const pixels = swatch.toBitmap()
        const channels = [0, 0, 0]
        for (let i = 0; i < pixels.length; i += 4)
          for (let c = 0; c < 3; c++) channels[c] += pixels[i + 2 - c]
        result.push(channels.map((v) => (v * 4) / pixels.length))
      }
      return result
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
    const base = await colors(d)
    for (let i = 0; i < base.length; i++)
      for (let c = 0; c < 3; c++) {
        const delta = bright[i][c] - base[i][c]
        expect(delta, 'Added light for swatch ' + i + ' at channel ' + c).toBeGreaterThanOrEqual(16)
        expect(delta, 'Added light for swatch ' + i + ' at channel ' + c).toBeLessThanOrEqual(24)
      }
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
  const raw = await colors(d)
  for (let i = 0; i < raw.length; i++)
    for (let c = 0; c < 3; c++) {
      const expected = raw[i][c] * (1 - opacity) + 255 * opacity
      expect(Math.abs(white[i][c] - expected)).toBeLessThan(4)
    }
  await card.evaluate((el) => {
    ;(el as HTMLElement).style.visibility = ''
  })
  await applicationAction(d, 'dark')
  await expect(lift).toBeVisible()
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await expect(lift).toHaveCount(0)
})
