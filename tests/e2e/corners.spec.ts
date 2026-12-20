import { test, expect } from './browser'

// Use the running browser's actual CSS variables. Each of the three bands
// has a continuous row above its circular control, as in corner-samples.swift.
test('sidebar and Library curves render with their calibrated continuous corners', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const [address, button, pane] = await p.evaluate(() => {
    const geometry = (target: string) => {
      const style = getComputedStyle(document.querySelector(target)!)
      return {
        shape: style.getPropertyValue('corner-top-left-shape'),
        radius: parseFloat(style.borderTopLeftRadius),
      }
    }
    return [geometry('.address'), geometry('.sidebar .window-header .icon-btn'), geometry('.side-row')]
  })
  expect(address).toEqual(pane)
  expect(address.radius).toBeCloseTo(12 * 1.362, 2)
  expect(button.radius).toBeCloseTo(6 * 1.362, 2)
  expect(address.shape).toBe('superellipse(1.545)')
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.locator('.library-tools label')).toHaveCSS('corner-top-left-shape', address.shape)
  // The target is a shell-only overlay, so it is safe to crop the
  // compositor directly. The normal page stays behind the Library here.
  await p.evaluate(() => {
    const sheet = document.createElement('dialog')
    sheet.id = 'corner-comparison'
    sheet.style.cssText =
      'position:fixed;inset:14px auto auto 180px;margin:0;width:663px;height:612px;padding:0;border:0;background:black;color:white;border-radius:0;overflow:hidden;max-height:none;max-width:none;'
    let top = 0
    for (const scale of [1, 2, 3])
      for (const continuous of [true, false]) {
        let x = 4
        for (const [width, height, radius] of [
          [62, 36, 12],
          [47, 47, 12],
          [28, 28, 6],
          [36, 36, 12],
          [24, 24, 6],
        ]) {
          const tile = document.createElement('i')
          tile.style.cssText = 'position:absolute;background:white;'
          Object.assign(tile.style, {
            left: x * scale + 'px',
            top: top + 2 * scale + 'px',
            width: width * scale + 'px',
            height: height * scale + 'px',
            borderRadius: continuous
              ? 'calc(' + scale + ' * var(--curve-' + radius + '))'
              : radius * scale + 'px',
          })
          if (continuous) tile.style.setProperty('corner-shape', 'var(--continuous)')
          sheet.append(tile)
          x += width + 4
        }
        top += 51 * scale
      }
    document.body.append(sheet)
    sheet.showModal()
  })
  const sheet = p.locator('#corner-comparison')
  expect(await sheet.boundingBox()).toMatchObject({ width: 663, height: 612 })
  await sheet.screenshot({ path: info.outputPath('browser-corners.png'), scale: 'css' })
})
