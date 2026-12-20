import type { CDPSession, Page, TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// Full-window samples for comparing antialiasing, the optical size of the
// typeface and letter spacing to a capture at the same scale. Each column
// raises size by a quarter point. Each row raises weight by 20.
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
          const title = document.createElement('div')
          title.textContent = 'Drag to add Favorites'
          title.style.cssText =
            'height:24px;line-height:24px;letter-spacing:-.1px;font-weight:' +
            (540 + r * 20) +
            ';font-size:' +
            (12.25 + col * 0.25) +
            'px'
          const detail = document.createElement('div')
          detail.textContent = 'Favorites keep your most\nused sites and apps close'
          detail.style.cssText =
            'height:36px;white-space:pre;line-height:18px;opacity:.7;letter-spacing:-.25px;font-weight:' +
            (400 + r * 20) +
            ';font-size:' +
            (11.25 + col * 0.25) +
            'px'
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
