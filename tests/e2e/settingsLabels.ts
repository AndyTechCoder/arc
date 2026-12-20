import type { TestInfo } from '@playwright/test'
import type { CDPSession, Page } from 'playwright'
import { writeFile } from 'node:fs/promises'

// Sample the same SF system renderer used by Settings. Keeping content,
// colors, size and line breaks fixed exposes the independent contributions
// of macOS font smoothing, stroke thickness and variable font weight.
export async function sampleSettingsLabels(p: Page, session: CDPSession, info: TestInfo) {
  for (const smoothing of ['antialiased', 'auto'] as const) {
    await p.evaluate((mode) => {
      const field = document.createElement('section')
      field.id = 'settings-types'
      field.style.cssText =
        'position:fixed;inset:0;z-index:2000;background:#fff;pointer-events:none;text-align:left;line-height:16px'
      const text = (weight: number, stroke: number, spacing: number) => {
        const line = document.createElement('div')
        Object.assign(line.style, {
          position: 'relative',
          height: '18px',
          whiteSpace: 'nowrap',
          WebkitFontSmoothing: mode,
          WebkitTextStroke: stroke + 'px',
          fontWeight: weight,
          letterSpacing: spacing + 'em',
          fontSize: '13px',
          color: '#464646',
          paddingLeft: '14px',
        })
        line.textContent =
          'Profiles help keep your data separate across Spaces — like history, logins, cookies, and'
        const detail = document.createElement('span')
        detail.style.cssText = 'position:absolute;left:565px;top:0;background:#fcfcfc;padding:0 4px'
        detail.textContent = 'Search engine'
        line.appendChild(detail)
        field.appendChild(line)
      }
      for (const spacing of [0, -0.005, -0.01]) {
        for (let w = 400; w <= 510; w += 10) text(w, 0, spacing)
      }
      document.body.appendChild(field)
    }, smoothing)
    const save = async (id: string) => {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 684, height: 650, scale: 1 },
      })
      await writeFile(
        info.outputPath('settings-types-' + smoothing + '-' + id + '.png'),
        Buffer.from(data, 'base64'),
      )
    }
    try {
      await save('weight')
      await p.evaluate(() => {
        document.querySelectorAll<HTMLElement>('#settings-types > div').forEach((el, i) => {
          el.style.fontWeight = String(400 + 25 * Math.floor(i / 12))
          el.style.letterSpacing = 'normal'
          el.style.webkitTextStrokeWidth = (i % 12) * 0.02 + 'px'
        })
      })
      await save('stroke')
    } finally {
      await p.evaluate(() => document.getElementById('settings-types')?.remove())
    }
  }
}
