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
})
