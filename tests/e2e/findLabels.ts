import type { Page, TestInfo } from '@playwright/test'

// Compare the actual placeholder raster, including Chromium’s baseline
// and system font fallback. The real input keeps focus during capture.
export async function sampleFindLabels(page: Page, info: TestInfo) {
  const bounds = await page.locator('.find').boundingBox()
  await page.screenshot({ path: info.outputPath('find-bar.png'), clip: bounds! })
  for (const size of [13, 13.25, 13.5, 14]) {
    await page.evaluate((size) => {
      const current = document.querySelector<HTMLInputElement>('.find input')!
      const grid = document.createElement('div')
      grid.id = 'find-samples'
      grid.inert = true
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(8,120px);grid-auto-rows:32px;align-content:start'
      for (let i = 0; i < 144; i++) {
        const row = document.createElement('div')
        row.className = 'find'
        row.style.cssText =
          'position:static;width:120px;padding:0 6px;animation:none;border-radius:0;box-shadow:none'
        const field = current.cloneNode() as HTMLInputElement
        field.style.fontSize = size + 'px'
        field.style.fontWeight = String(470 + Math.floor(i / 8) * 10)
        field.style.letterSpacing = (-0.255 + (i % 8) * 0.035).toFixed(3) + 'px'
        row.append(field)
        grid.append(row)
      }
      document.body.append(grid)
    }, size)
    try {
      await page.screenshot({
        path: info.outputPath('find-samples-' + size + '.png'),
        clip: { x: 0, y: 0, width: 960, height: 576 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('find-samples')?.remove())
    }
  }
}

// Preserve the system face and bdi layout of a real hovered address.
// Draw the grid only after the actual hover and modifier sequence.
export async function sampleLinkLabels(page: Page, info: TestInfo) {
  const pill = page.locator('.status-pill')
  const bounds = await pill.boundingBox()
  const template = await pill.evaluateHandle((el) => el.cloneNode(true))
  await page.screenshot({
    path: info.outputPath('link-label.png'),
    clip: { ...bounds!, width: Math.ceil(bounds!.width) },
  })
  try {
    for (const size of [11.75, 12, 12.25, 12.5]) {
      await page.evaluate(
        ({ size, current }) => {
          const grid = document.createElement('div')
          grid.id = 'link-samples'
          grid.inert = true
          grid.style.cssText =
            'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(4,240px);grid-auto-rows:24px;align-content:start'
          for (let i = 0; i < 96; i++) {
            const row = current.cloneNode(true) as HTMLElement
            row.style.cssText =
              'position:static;width:240px;padding:0 10px;transition:none;opacity:1;border-radius:0;box-shadow:none;background:black'
            row.style.fontSize = size + 'px'
            row.style.fontWeight = String(470 + Math.floor(i / 8) * 20)
            row.style.letterSpacing = (-0.25 + (i % 8) * 0.05).toFixed(3) + 'px'
            grid.append(row)
          }
          document.body.append(grid)
        },
        { size, current: template },
      )
      try {
        await page.screenshot({
          path: info.outputPath('link-samples-' + size + '.png'),
          clip: { x: 0, y: 0, width: 960, height: 576 },
        })
      } finally {
        await page.evaluate(() => document.getElementById('link-samples')?.remove())
      }
    }
  } finally {
    await template.dispose()
  }
}
