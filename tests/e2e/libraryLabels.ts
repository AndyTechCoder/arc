import type { TestInfo } from '@playwright/test'
import type { Desktop } from './browser'

// Calibration for the 1x Archive reference. Keep the 24 pt baselines
// identical across weights and vary tracking in separate captures.
export async function sampleLibraryLabels(d: Desktop, info: TestInfo) {
  const page = d.page
  for (const tracking of [-30, -20, -15, -10, -5, 0, 5]) {
    await page.evaluate((tracking) => {
      const field = document.createElement('section')
      field.id = 'library-types'
      field.style.cssText =
        'position:fixed;inset:0;z-index:3000;background:#252235;color:#dddcea;pointer-events:none;display:grid;align-content:start;grid-template-columns:65px 88px 84px 66px 92px 162px 165px 55px 142px 57px;grid-auto-rows:24px;text-align:left'
      const sample = (value: string, size: number, weight: number) => {
        const label = document.createElement('span')
        label.style.cssText = 'white-space:nowrap;overflow:hidden;padding-left:4px;line-height:24px'
        label.style.letterSpacing = tracking / 1000 + 'em'
        label.style.fontSize = size + 'px'
        label.style.fontWeight = String(weight)
        label.textContent = value
        field.append(label)
      }
      for (let weight = 390; weight <= 640; weight += 10) {
        for (const text of ['Rome', 'History', 'Regular', 'Details']) sample(text, 14, weight)
        for (const text of ['arc://history', '127.0.0.1:48174/rome', '127.0.0.1:48174/regular', 'Today'])
          sample(text, 12, weight)
        sample('Search Archive…', 14, weight)
        sample('Filter', 14, weight)
      }
      document.body.append(field)
    }, tracking)
    await d.snap(info.outputPath('archive-type-' + tracking + '.png'))
    await page.locator('#library-types').evaluate((node) => node.remove())
  }
}
