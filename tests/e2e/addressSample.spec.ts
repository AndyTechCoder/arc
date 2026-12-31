import { test, expect } from './browser'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

test('measure the small envelope and the search lens', async ({ desktop:d },info)=>{
  const data = createWorkspace()
  data.onboarded=true
  const space=data.spaces[0]
  space.activeId=null
  data.settings.toolbar=false
  for(const [index,url] of ['https://www.youtube.com/','https://mail.google.com/'].entries())
    openTab(data,url,{spaceId:space.id,zone:'favorites',index},'',false).sleeping=true
  await d.shutdown()
  await writeFile(join(d.profile,'Sidebar.json'),JSON.stringify(data))
  await d.launch()
  const p=d.page
  const marks = p.locator('[data-tray-icon="youtube"],[data-tray-icon="gmail"],.address button.address-body > svg')
  await expect(marks).toHaveCount(3)
  for(const name of ['lens','gmail']) {
    await p.evaluate((name)=>{
      const base=document.querySelector<SVGSVGElement>(name==='lens'?'.address button.address-body > svg':'[data-tray-icon="'+name+'"]')!
      const frame = document.getElementById('sample') ?? document.body.appendChild(document.createElement('div'))
      frame.id='sample'
      frame.replaceChildren()
      frame.style.cssText='position:fixed;inset:0;z-index:10000;pointer-events:none;background:#f0e0b8;color:#000;display:grid;grid-template-columns:repeat(22,32px);grid-auto-rows:24px;align-content:start;text-align:left'
      const mark=base.cloneNode(true) as SVGSVGElement
      for(let y=0;y<24;y++)for(let x=0;x<22;x++){
        const cell=document.createElement('div')
        cell.style.cssText="display:grid;place-items:center"
        const clone=mark.cloneNode(true) as SVGSVGElement
        clone.removeAttribute('data-tray-icon')
        const scale=(name==='lens'?0.95:0.91)+x*.005
        const blur=.2+.04*(y%12)
        if(name==='lens'){
          clone.style.color="black"
          clone.style.opacity=String(0.35+0.005*(y%12))
          clone.setAttribute('stroke-width',String(1.25+x*.015))
          clone.setAttribute('width','14')
          const handle=clone.querySelector('path')!
          if(y>=12) handle.setAttribute('d','M10.2 10.2 12.2 12.2')
          clone.style.transform='translateX(.5px)'
        } else {
          const g=document.createElementNS("http://www.w3.org/2000/svg","g")
          while(clone.firstChild)g.appendChild(clone.firstChild)
          clone.appendChild(g)
          const b=clone.viewBox.baseVal
          const cx=b.width/2
          const cy=b.height/2
          const w=scale
          const h=name==='youtube'?(y>=12?0.97:scale):w
          g.setAttribute('transform','translate('+cx+' '+cy+') scale('+w+' '+h+') translate('+(-cx)+' '+(-cy)+')')
          const filter=y%12===0?'none':'blur('+blur+'px)'
          clone.style.filter=filter
          if(name==='gmail')clone.style.transform='translateX('+(y>=12?-.5:0)+'px)'
        }
        cell.appendChild(clone)
        frame.appendChild(cell)
      }
    },name)
    await p.locator('#sample > div').first().waitFor({state:'visible'})
    await p.evaluate(async () => {for(let n=0;n<4;n++)await new Promise(r=>requestAnimationFrame(r))})
    await p.screenshot({path: info.outputPath('small-'+name+'.png'),animations:'disabled'})
  }
})
