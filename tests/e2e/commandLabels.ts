import type { TestInfo } from '@playwright/test'
import type { Desktop } from './browser'

// Optional visual calibration on the actual desktop running the app. The
// weights in each column go from 450 through 780 in steps of 15. Use the
// same Chromium font selection, antialiasing and compositor as the live bar.
export async function sampleCommandLabels(d: Desktop, info: TestInfo) {
  const p = d.page
  const frame = await d.app.browserWindow(p)
  try {
    await frame.evaluate((w) => {
      w.setContentSize(1220, 690)
      w.center()
    })
    await p.waitForFunction(() => innerWidth >= 1200)
    const remove = p.getByRole('button', { name: 'Delete Suggestion' })
    await p.locator('.result').filter({ hasText: 'The Great San Francisco Earthquake' }).hover()
    await remove.hover()
    await p.getByRole('tooltip').filter({ hasText: 'Delete Suggestion' }).waitFor()
    await d.snap(info.outputPath('wide-history.png'))
    for (const tracking of [-0.03, -0.02, -0.01, 0]) {
      await p.evaluate((spacing) => {
        const field = document.createElement('section')
        field.id = 'command-types'
        field.style.cssText =
          'position:fixed;inset:0;z-index:2000;background:white;pointer-events:none;display:grid;align-content:start;grid-template-columns:60px 100px 108px 280px 330px 90px 132px 110px;grid-auto-rows:30px;text-align:left'
        const add = (
          text: string,
          size: number,
          weight: number,
          bg: string,
          color: string,
          ls = spacing,
          tag = 'strong',
        ) => {
          const el = document.createElement(tag)
          Object.assign(el.style, {
            fontSize: size + 'px',
            fontWeight: weight,
            letterSpacing: ls + 'em',
            padding: '0 6px',
            margin: 0,
            lineHeight: '30px',
            height: '30px',
            color,
            background: bg,
            border: 0,
            whiteSpace: 'nowrap',
          })
          if (el instanceof HTMLInputElement) el.value = text
          else el.textContent = text
          field.appendChild(el)
        }
        const url = document.querySelector('.result.hovered .result-main span')?.textContent?.trim()
        if (!url) throw Error('Need a hovered visit')
        for (let w = 450; w <= 780; w += 15) {
          add(w + ' / ' + Math.abs(spacing * 100), 11, 500, '#eee', '#333')
          add('history', 18, w, '#f2f7fb', '#393939', spacing, 'input')
          add('View History', 13, w, '#7599c9', '#fff')
          add('The Great San Francisco Earthquake', 13, w, '#e6ebef', '#323232')
          add(url, 13, w, '#e6ebef', '#9c9da0')
          add('history', 13, w, '#f2f7fb', '#323232')
          add('Switch to Tab', 13, w, '#f7f7f7', '#999')
          add('JOODALOOP', 13, w, '#c49286', '#fff')
        }
        document.body.appendChild(field)
      }, tracking)
      // Capture just the shell. A compositor frame from before the new grid
      // was mounted can otherwise end up in a native window screenshot.
      await p.screenshot({ path: info.outputPath('type-tracking-' + Math.abs(tracking * 100) + '.png') })
      await p.evaluate(() => document.getElementById('command-types')?.remove())
    }
  } finally {
    await frame.evaluate((w) => {
      w.setContentSize(1024, 640)
      w.center()
    })
    await frame.dispose()
  }
}
