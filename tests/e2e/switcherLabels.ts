import type { TestInfo } from '@playwright/test'
import type { CDPSession, Page } from 'playwright'
import { writeFile } from 'node:fs/promises'

// Compare on the same machine that rendered the browser. Width and ink
// coverage change independently with weight, tracking and optical size.
export async function sampleSwitcherLabels(p: Page, session: CDPSession, info: TestInfo) {
  for (const group of [0, 2, 4]) {
    await p.evaluate((start) => {
      const field = document.createElement('section')
      field.id = 'switcher-types'
      field.style.cssText =
        'position:fixed;inset:0;z-index:2000;display:flex;flex-flow:column;background:#1b1b1b;pointer-events:none;text-align:left;line-height:22px'
      const text = (weight: number, spacing: number) => {
        const line = document.createElement('div')
        Object.assign(line.style, {
          display: 'flex',
          height: '22px',
          whiteSpace: 'nowrap',
          fontWeight: weight,
        })
        function label(value: string, width: number, size: number, ink: string, bg = '#1b1b1b') {
          const sample = document.createElement('div')
          Object.assign(sample.style, {
            background: bg,
            color: ink,
            fontSize: size + 'px',
            letterSpacing: spacing + 'em',
            width: width + 'px',
            paddingLeft: '4px',
            overflow: 'hidden',
          })
          sample.textContent = value
          line.appendChild(sample)
        }
        label('Example Domain', 146, 14, 'white', '#191818')
        label('SailfishBrowser…', 146, 14, 'white', '#373737')
        label('New Tab', 85, 14, '#818181')
        label('Space', 68, 13, '#818181')
        label('Pull Requ…', 106, 14, '#dedede')
        label('example.com', 111, 13, '#aaaaaa', '#313131')
        label('An Adventure…', 142, 14, '#dedede')
        label('Example Dom…', 144, 14, '#dedede', '#474747')
        label('Clear', 71, 11, '#626262')
        field.appendChild(line)
      }
      for (const spacing of [start, start + 1]) {
        for (let w = 420; w <= 745; w += 25) text(w, (1 - spacing) * 0.01)
      }
      document.body.appendChild(field)
    }, group)
    try {
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 1020, height: 616, scale: 1 },
      })
      await writeFile(info.outputPath('switch-types-' + group + '.png'), Buffer.from(data, 'base64'))
    } finally {
      await p.evaluate(() => document.getElementById('switcher-types')?.remove())
    }
  }
}
