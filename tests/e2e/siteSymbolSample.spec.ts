import { test } from './browser'

test('Measure Site Control labels on macOS', async ({desktop:d},info)=>{
  test.skip(process.platform!=='darwin')
  await d.skip()
  const page=d.page
  for(let n=0;n<12;n++){
    await page.evaluate(n=>{
      const grid=document.createElement('div')
      grid.id='site-type-grid'
      grid.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;background:white;color:black'
      for(let j=0;j<32;j++){
        const i=n*32+j
        const weight=360+10*(i%40)
        const spacing=-0.45+Math.floor(i/40)*.05
        const sample=document.createElement('div')
        sample.style.cssText='position:absolute;zoom:2;display:flex;align-items:center;white-space:nowrap;line-height:19px;width:256px;height:19px;left:'+(j%2*256)+'px;top:'+(Math.floor(j/2)*19)+'px;letter-spacing:'+spacing+'px;font-size:14px;font-weight:'+weight+';'
        for(const [text,px,w] of [['Developer Mode',14,122],['Off',13,32],['Secure',14,58],['On',13,32]] as const) {
           const span=document.createElement('span')
           span.style.cssText='padding-left:3px;box-sizing:border-box;font-size:'+px+'px;display:block;width:'+w+'px;'
           span.textContent=text
           sample.appendChild(span)
        }
        grid.appendChild(sample)
      }
      document.body.append(grid)
    },n)
    await page.screenshot({path:info.outputPath('site-rows-'+n+'.png'),clip:{x:0,y:0,width:1024,height:608},scale:'css'})
    await page.evaluate(()=>document.getElementById('site-type-grid')?.remove())
  }
})
