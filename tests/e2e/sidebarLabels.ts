import type { Page, TestInfo } from '@playwright/test'

// Optional 1x Mac measurement sheets. Each sample occupies a 263 × 24 pt
// box. Across the columns vary tracking. Down the rows vary stem weight.
// Derive the origins and typography from the live controls so that a
// future change to a sidebar inset also appears in the comparison.
export async function sampleSidebarLabels(page: Page, info: TestInfo) {
  const sources = [
    { name: 'notice', selector: '.build-message', start: 360, step: 5, gap: -0.015 },
    { name: 'space', selector: '.space-name', start: 545, step: 5, gap: -0.02 },
    { name: 'new', selector: '.new-tab-label', start: 390, step: 5, gap: -0.02 },
    { name: 'title', selector: '.pinned .side-row.tab .row-title', start: 350, step: 5, gap: -0.01 },
  ]
  for (const source of sources) {
    await page.evaluate(({ selector, name, start, step, gap }) => {
      const current = document.querySelector<HTMLElement>('.sidebar ' + selector)!
      const style = getComputedStyle(current)
      const centered = name === 'notice'
      const x = current.getBoundingClientRect().x + parseFloat(style.paddingLeft)
      const grid = document.createElement('div')
      grid.id = 'sidebar-samples'
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(4,263px);grid-auto-rows:24px;align-content:start'
      grid.style.background = centered ? '#58565e' : '#464646'
      for (let i = 0; i < 100; i++) {
        const sample = document.createElement('div')
        sample.textContent = current.textContent
        sample.style.cssText = 'height:24px;line-height:24px;white-space:nowrap;overflow:hidden'
        sample.style.color = style.color
        sample.style.fontFamily = style.fontFamily
        sample.style.fontSize = style.fontSize
        sample.style.fontWeight = String(start + Math.floor(i / 4) * step)
        sample.style.letterSpacing = gap + (i % 4) * 0.005 + 'em'
        sample.style.setProperty(
          '-webkit-font-smoothing',
          style.getPropertyValue('-webkit-font-smoothing'),
        )
        sample.style.webkitTextStrokeWidth = style.webkitTextStrokeWidth
        if (centered) sample.style.textAlign = 'center'
        else sample.style.paddingLeft = x + 'px'
        grid.appendChild(sample)
      }
      document.body.appendChild(grid)
    }, source)
    try {
      await page.screenshot({
        path: info.outputPath('sidebar-types-' + source.name + '.png'),
        clip: { x: 0, y: 0, width: 1052, height: 600 },
      })
    } finally {
      await page.evaluate(() => document.getElementById('sidebar-samples')?.remove())
    }
  }
}
