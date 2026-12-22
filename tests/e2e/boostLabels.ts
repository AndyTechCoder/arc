import type { CDPSession, Page, TestInfo } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// The label shares its width with a system symbol. Keep the two end
// buttons and the layout intact when comparing advances at both scales.
export async function sampleBoostLabels(page: Page, session: CDPSession, info: TestInfo, scale: number) {
  for (const stroke of [0, 0.05, 0.1, 0.15]) {
    await page.evaluate((stroke) => {
      const header = document.querySelector<HTMLElement>('.boost-head')!
      const table = document.createElement('div')
      table.id = 'boost-labels'
      table.className = 'boost-editor'
      table.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:8000;display:grid;grid-template-columns:repeat(5,183px);grid-auto-rows:40px;align-content:start;animation:none'
      for (let i = 0; i < 75; i++) {
        const row = header.cloneNode(true) as HTMLElement
        const title = row.querySelector<HTMLElement>('.boost-title')!
        title.style.fontWeight = String(420 + 10 * Math.floor(i / 5))
        title.style.letterSpacing = -0.028 + (i % 5) * 0.01 + 'em'
        title.style.webkitTextStrokeWidth = stroke + 'px'
        table.append(row)
      }
      header.parentElement!.parentElement!.append(table)
    }, stroke)
    try {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        clip: { x: 0, y: 0, width: 915, height: 600, scale: 1 },
      })
      await writeFile(
        info.outputPath('boost-labels-' + scale + 'x-' + Math.round(stroke * 100) + '.png'),
        Buffer.from(data, 'base64'),
      )
    } finally {
      await page.evaluate(() => document.getElementById('boost-labels')?.remove())
    }
  }
}
