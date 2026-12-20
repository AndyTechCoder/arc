import type { CDPSession, Page, TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// Full-window samples for comparing antialiasing, the optical size of the
// typeface and letter spacing to a capture at the same scale. Each column
// adds .02 pt tracking. Five stroke widths are tested with each rasterizer.
export async function sampleEmptyCard(p: Page, session: CDPSession, info: TestInfo, scale: number) {
  for (const dark of [false, true]) {
    await p.evaluate((dark) => {
      const grid = document.createElement('div')
      grid.id = 'empty-card-label-samples'
      grid.style.cssText =
        'position:fixed;inset:0;z-index:10000;pointer-events:none;display:grid;grid-template-columns:repeat(6,170px);grid-auto-rows:60px;align-content:start;text-align:center'
      grid.style.background = dark ? '#161629' : '#e4e4e4'
      grid.style.color = dark ? '#dedffd' : '#1a1a1a'
      for (let r = 0; r < 10; r++)
        for (let col = 0; col < 6; col++) {
          const el = document.createElement('section')
          const stem =
            ';-webkit-text-stroke-width:' +
            (r % 5) * 0.05 +
            'px;-webkit-font-smoothing:' +
            (r < 5 ? 'antialiased' : 'auto')
          const title = document.createElement('div')
          title.textContent = 'Drag to add Favorites'
          title.style.cssText =
            'height:24px;line-height:24px;font-size:13px;font-weight:600;letter-spacing:' +
            (-0.16 + col * 0.02) +
            'px' +
            stem
          const detail = document.createElement('div')
          detail.textContent = 'Favorites keep your most\nused sites and apps close'
          detail.style.cssText =
            'height:36px;white-space:pre;line-height:18px;opacity:.7;font-size:12px;font-weight:500;letter-spacing:' +
            (-0.365 + col * 0.02) +
            'px' +
            stem
          el.append(title, detail)
          grid.appendChild(el)
        }
      document.body.appendChild(grid)
    }, dark)
    try {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 1020, height: 600, scale: 1 },
      })
      await writeFile(
        info.outputPath('card-labels-' + (dark ? 'dark' : 'light') + '-' + scale + 'x.png'),
        Buffer.from(data, 'base64'),
      )
    } finally {
      await p.evaluate(() => document.getElementById('empty-card-label-samples')?.remove())
    }
  }
}
