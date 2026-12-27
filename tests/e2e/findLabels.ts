import type { Page, TestInfo } from '@playwright/test'

// Compare the actual placeholder raster, including Chromium’s baseline
// and system font fallback. The real input keeps focus during capture.
export async function sampleFindLabels(page: Page, info: TestInfo) {
  for (const size of [13, 13.25, 13.5, 14]) {
    await page.evaluate((size) => {
      const current = document.querySelector<HTMLInputElement>('.find input')!
      const grid = document.createElement('div')
      grid.id = 'find-samples'
      grid.inert = true
      grid.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:10000;display:grid;grid-template-columns:repeat(8,120px);grid-auto-rows:32px;align-content:start'
      for (let i=0;i<144;i++) {
        const row = document.createElement('div')
        row.className = 'find'
        row.style.cssText = 'position:static;width:120px;padding:0 6px;animation:none;border-radius:0;box-shadow:none'
        const field = current.cloneNode() as HTMLInputElement
        field.style.fontSize = size+'px'
        field.style.fontWeight = String(470 + Math.floor(i/8)*10)
        field.style.letterSpacing = (i%8-2)*0.03+'px'
        row.append(field)
        grid.append(row)
      }
      document.body.append(grid)
    },size)
    try{
      await page.screenshot({path:info.outputPath('find-samples-'+size+'.png'),clip:{x:0,y:0,width:960,height:576}})
    }finally{
      await page.evaluate(()=>document.getElementById('find-samples')?.remove())
    }
  }
}
