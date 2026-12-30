import { test,expect } from './browser'
import { applicationAction } from './nativeMenu'
import {copyFile,writeFile,stat} from 'node:fs/promises'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'

test('Measure the download labels and their colors',async({desktop:d},info)=>{
  test.setTimeout(120000)
  await d.skip()
  const profileId=(await d.snapshot()).profiles[0].id
  await d.shutdown()
  const db=new DatabaseSync(join(d.profile,'Library.sqlite'))
  try{
    const insert=db.prepare('INSERT OR REPLACE INTO downloads VALUES(?,?,?,?)')
    const add=async(name:string,site:string,age:number)=>{
      const path=join(d.profile,name)
      if(!age) await copyFile(new URL('../fixtures/movies/orchard.mp4',import.meta.url),path)
      else await writeFile(path,'Example for the sidebar')
      const s=await stat(path,{bigint:true})
      const fileVersion=[s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.size].join(':')
      const started=Date.now()-age*86400000
      const data={id:name,name,path,source:'https://'+site+'/'+name,profileId,started,fileVersion,state:'completed',size:Number(s.size),bytes:Number(s.size)}
      insert.run(data.id,profileId,started,JSON.stringify(data))
    }
    await add('384550_medium.mp4','pixabay.com',0)
    await add('rex.dmg','superlogical.com',9)
  }finally{db.close()}
  await d.launch()
  const p=d.page
  await p.emulateMedia({reducedMotion:'reduce'})
  await applicationAction(d,'dark')
  await p.getByRole('button',{name:'Library',exact:true}).click()
  await p.getByRole('button',{name:'Downloads',exact:true}).click()
  await p.mouse.move(531,230)
  await expect(p.locator('.download-row small')).toHaveText(['Movie from pixabay.com','Disk Image from superlogical.com'])
  await expect(p.locator('.day-item h4')).toHaveText(['Today','1 week ago'])
  await p.evaluate(()=>{
    document.querySelector<HTMLElement>('.library')!.style.cssText="background:#303030;--rgb:255 255 255;--tile-fill:rgb(255 255 255 / .08)"
    document.querySelector<HTMLInputElement>('.library-tools input')!.blur()
  })
  if(process.platform === 'darwin')await expect(p.locator('.download-row img')).toHaveCount(2)
  await d.snap(info.outputPath('detail-download-labels.png'))
  console.log('Words',await p.evaluate(()=>[...document.querySelectorAll('.library-tools input,.filter-button,h4,.download-row .row-info > span,.download-row small')].map(e=>{
    const f=getComputedStyle(e)
    return [e.tagName,e.getBoundingClientRect().toJSON(),f.backgroundColor,f.color,f.opacity,f.font,f.letterSpacing]
  })))
  const media=await p.context().newCDPSession(p)
  await media.send('Emulation.setDeviceMetricsOverride',{width:2560,height:3000,mobile:false,deviceScaleFactor:1})
  for(const delta of [.0,.05,.1,.15,.2,.25,.3,.35,.4]){
    await p.evaluate(delta=>{
      const layer=document.createElement('div')
      layer.id='labels'
      layer.style.cssText='position:fixed;top:0;left:0;z-index:2147483647;display:grid;grid-template-columns:repeat(10,256px);background:black;color:white;grid-auto-rows:100px'
      const sample=[
        ['Search Downloads…',4,0,14],['Filter',174,0,14],
        ['Today',4,20,12],['1 week ago',78,20,12],
        ['384550_medium.mp4',4,40,14],['rex.dmg',181,40,14],
        ['Movie from pixabay.com',4,60,12],['Disk Image from superlogical.com',4,80,12],
      ] as const
      for(let i=0;i<300;i++){
        const cell=document.createElement('div')
        cell.style.cssText='height:100px;width:256px;position:relative;overflow:hidden;text-align:left;white-space:nowrap;line-height:20px'
        const k=Math.floor(i/10)
        cell.style.fontWeight=String(k*10+420)
        cell.style.letterSpacing=(i%10*.04-.435)+'px'
        cell.style.webkitTextStrokeWidth=delta+'px'
        for(const [text,x,y,size] of sample){
          const line=document.createElement('span')
          line.style.cssText='position:absolute;top:'+y+'px;left:'+x+'px;font-size:'+size+'px'
          line.textContent=text
          cell.append(line)
        }
        layer.append(cell)
      }
      document.body.append(layer)
    },delta)
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const {data}=await media.send('Page.captureScreenshot',{format:'png',fromSurface:true})
    const encoded=Buffer.from(data,'base64')
    expect([encoded.readUInt32BE(16),encoded.readUInt32BE(20)]).toEqual([2560,3000])
    await writeFile(info.outputPath('detail-download-font-'+(delta*100)+'.png'),encoded)
    await p.evaluate(()=>document.getElementById('labels')!.remove())
  }
  await media.send('Emulation.clearDeviceMetricsOverride')
  await media.detach()
})
