import type { TestInfo } from '@playwright/test'
import type { CDPSession, Page } from 'playwright'
import { writeFile } from 'node:fs/promises'

// Optional diagnostic sheets. Render the same strings as the measured
// window captures, at both scales. A weight can reproduce the advance
// and still differ substantially in coverage or baseline.
export async function sampleSwitcherLabels(p: Page, session: CDPSession, info: TestInfo, scale: number) {
  const modes = process.platform === 'darwin' ? ['auto', 'antialiased'] : ['antialiased']
  for (const smoothing of modes) {
    for (const stroke of [0, 0.1, 0.2]) {
      await p.evaluate(
        ({ smoothing, stroke }) => {
          const field = document.createElement('section')
          field.id = 'switcher-types'
          field.style.cssText =
            'position:fixed;inset:0;z-index:2000;display:flex;flex-flow:column;background:#1b1b1b;pointer-events:none;text-align:left;line-height:22px'
          field.style.setProperty('-webkit-font-smoothing', smoothing)
          field.style.setProperty('-webkit-text-stroke-width', stroke + 'px')
          for (const spacing of [0, -0.01, -0.02, -0.03]) {
            for (let weight = 400; weight <= 550; weight += 25) {
              const line = document.createElement('div')
              Object.assign(line.style, { display: 'flex', height: '22px', whiteSpace: 'nowrap' })
              function label(
                value: string,
                width: number,
                size: number,
                offset: number,
                ink: string,
                bg = '#1b1b1b',
              ) {
                const sample = document.createElement('div')
                Object.assign(sample.style, {
                  background: bg,
                  color: ink,
                  fontSize: size + 'px',
                  fontWeight: weight + offset,
                  letterSpacing: spacing + 'em',
                  width: width + 'px',
                  paddingLeft: '4px',
                  overflow: 'hidden',
                })
                sample.textContent = value
                line.appendChild(sample)
              }
              label('Example Domain', 130, 14, 150, 'white', '#191818')
              label('SailfishBrowser…', 138, 14, 150, 'white', '#373737')
              label('New Tab', 73, 14, 0, '#828282')
              label('Space', 57, 13, 110, '#828282')
              label('Pull Requ…', 91, 14, 170, '#dedede')
              label('An Adventure…', 121, 14, 0, '#dedede')
              label('Example Dom…', 120, 14, 0, '#dedede', '#474747')
              label('Clear', 47, 11, 160, '#626262')
              label('Temp', 48, 13, 110, '#9a9a9a', '#474747')
              label('Example Domain', 129, 14, 0, '#e0e0e0', '#494949')
              label('Arc', 47, 14, 170, '#f4f2ff', '#0f0f1d')
              field.appendChild(line)
            }
          }
          document.body.appendChild(field)
        },
        { smoothing, stroke },
      )
      try {
        const { data } = await session.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 1010, height: 616, scale: 1 },
        })
        const name = ['switch-types', scale, smoothing, stroke * 10].join('-')
        await writeFile(info.outputPath(name + '.png'), Buffer.from(data, 'base64'))
      } finally {
        await p.evaluate(() => document.getElementById('switcher-types')?.remove())
      }
    }
  }
}
