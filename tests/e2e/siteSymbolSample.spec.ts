import { test } from './browser'

test('Measure truncation in the Site Control settings column', async ({desktop:d},info)=>{
  test.skip(process.platform!=='darwin')
  await d.skip()
  const page=d.page
  for(const [k,text] of ['Automatic Picture-In-Picture','Developer Mode'].entries()) for(let n=0;n<6;n++){
    await page.evaluate(({n,text})=>{
      const grid=document.createElement('div')
      grid.id='site-type-grid'
      grid.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;background:white;color:black'
      for(let j=0;j<32;j++){
        const i=n*32+j
        const weight=640+4*(i%16)
        const spacing=-0.14-Math.floor(i/16)*.005
        for(const z of [1,2]){
          const sample=document.createElement('strong')
          sample.style.cssText='position:absolute;zoom:'+z+';display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:17px;width:168px;height:17px;left:'+((j%2*512+(z===1?340:0))/z)+'px;top:'+((Math.floor(j/2)*38+2)/z)+'px;letter-spacing:'+spacing+'px;font-size:14px;font-weight:'+weight+';'
          sample.textContent=text
          grid.appendChild(sample)
        }
      }
      document.body.append(grid)
    },{n,text})
    await page.screenshot({path:info.outputPath('site-tail-'+k+'-'+n+'.png'),clip:{x:0,y:0,width:1024,height:608},scale:'css'})
    await page.evaluate(()=>document.getElementById('site-type-grid')?.remove())
  }
})
