import { test, expect, primary } from './browser'
test('Find count spacing and arrow shapes', async ({desktop: d}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('p').textContent='cra '.repeat(27)")
  await d.guestKey('F',[primary])
  const input = d.page.getByRole('textbox',{name:'Find in page'})
  await input.fill('cra')
  await expect(d.page.locator('.find [role=status]')).toHaveText('1/27')
  for (const [label, base, size] of [
    ['arrows',1.45,0],
    ...['1/27','3/27','NOT FOUND'].flatMap(label=>[-0.5,-0.25,0,0.25,0.5,0.75].map(i=>[label,0,(label==='NOT FOUND'?10:11)+i] as const)),
  ] as const){
    await d.page.evaluate(({label,base,size})=>{
      const grid=document.createElement('div')
      grid.id='find-sample'
      grid.style.cssText='position:fixed;top:0;left:0;z-index:2147483647;display:grid;grid-template-columns:repeat(10,96px)'
      const bar=document.querySelector('.find')!
      for (let i=0;i<180;i++){
        const row=document.createElement('div')
        row.className='find'
        row.style.cssText='position:static;width:96px;padding:0;justify-content:end;animation:none;border-radius:0;box-shadow:none'
        if(label==='arrows'){
          for(const btn of Array.from(bar.querySelectorAll('button')).slice(0,2)){
            const node=btn.cloneNode(true) as HTMLElement
            node.style.margin='0 11px'
            const svg=node.querySelector('svg')!
            svg.setAttribute('stroke-width',String(base+Math.floor(i/10)*.01))
            const path=svg.querySelector('path')!
            const offset=(i%10-5)*.045
            path.setAttribute('d','M8 '+(3.6+offset)+'V'+(12.85+offset)+'M3.3 '+(8.3+offset)+' 8 '+(3.6+offset)+'l4.7 4.7')
            row.append(node)
          }
        }else{
          const node=document.createElement('span')
          node.textContent=label
          if(label==='NOT FOUND')node.className='no-match'
          node.style.fontSize=String(size)+'px'
          node.style.letterSpacing=String((i%10-4)*.1)+'px'
          node.style.fontWeight=String(480+Math.floor(i/10)*10)
          row.append(node)
        }
        grid.append(row)
      }
      document.querySelector('.app')!.append(grid)
    },{label,base,size})
    await d.page.screenshot({path:info.outputPath('detail-'+label.replace(/[^\w]/g,'')+'-'+size+'.png'),clip:{x:0,y:0,width:960,height:576}})
    await d.page.evaluate(()=>document.getElementById('find-sample')!.remove())
  }
})
