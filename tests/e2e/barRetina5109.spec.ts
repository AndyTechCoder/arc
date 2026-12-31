import { test,expect,mod } from './browser'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createWorkspace,openTab} from '../../src/shared/workspace'
import {emptyTheme} from '../../src/shared/themes'
import {primaryPalette} from '../../src/shared/colors'

test('measure New Tab selection on a narrow dark sidebar',async({desktop:d},info)=>{
  test.setTimeout(80000)
  const data=createWorkspace()
  data.settings.appearance='dark'
  data.settings.devLocalhost=false
  data.settings.animations=true
  data.settings.sidebarWidth=164
  data.onboarded=true
  const space=data.spaces[0]
  space.name='Space'
  space.icon=''
  space.theme={...emptyTheme,appearance:'dark',colors:['#2f2f2f'],intensity:1,palette:primaryPalette('#000000')}
  data.profiles[0].dismissedFavorites=true
  data.items={}
  space.pinned=[]
  const spaceId=space.id
  const titles=['Gmail: Secure, AI-Powered Email for Everyone | Google Workspace','YouTube','Gentle message to human - Claude','GitHub · Change is constant. GitHub keeps you ahead. · GitHub · GitHub']
  for(const [idx,name] of titles.entries()){
    const item=openTab(data,'https://'+['mail','video','claude','github'][idx]+'.example/',{spaceId,zone:'favorites'},name,false)
    item.name=name
    item.sleeping=false
    item.lastActive=Date.now()-(idx+1)*5000
  }
  const main=openTab(data,d.url,{spaceId,zone:'today'})
  main.name='Example Domain'
  await d.shutdown()
  await writeFile(join(d.profile,'Sidebar.json'),JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p=d.page
  const profileId=space.profileId
  await p.evaluate(profileId=>window.arc.request('visit',{profileId,page:{url:'https://youtube.com/c/thebrowsercompany',title:'The Browser Company'},count:true,transition:'typed'}),profileId)
  await p.emulateMedia({reducedMotion:'reduce'})
  await d.app.evaluate(({nativeTheme})=>{nativeTheme.themeSource='dark'})
  await d.resizeSidebar(164)
  await d.guest("document.documentElement.style.background='rgb(30,30,30)';document.body.replaceChildren();document.body.style.background='rgb(30,30,30)';true")
  await p.mouse.move(90,441)
  const s=await p.context().newCDPSession(p)
  try {
    await s.send('Emulation.setDeviceMetricsOverride',{mobile:false,width:1024,height:690,deviceScaleFactor:2})
    await p.waitForFunction(()=>devicePixelRatio===2)
    const row=p.locator('.sidebar .side-row.new-tab')
    const bar=p.locator('.command')
    const snap=async(name:string, height=690)=>{
      await p.evaluate(async()=> {
        await document.fonts.ready
        await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))
      })
      const shot=await s.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:true,clip:{x:0,y:0,width:1024,height,scale:1}})
      await writeFile(info.outputPath(name+'.png'),Buffer.from(shot.data,'base64'))
    }
    await snap('bar-closed')
    await row.click()
    await expect(bar).toBeVisible()
    await expect(p.locator('.command-layer')).toHaveClass(/bar-dark/)
    await expect(p.locator('.command-input input')).toBeFocused()
    console.log("Labels",await p.locator('.command .result').allTextContents())
    console.log("Boxes",await bar.boundingBox(),await row.boundingBox())
    await snap('bar-open')
    await row.click()
    await expect(bar).toHaveCount(0)
    await snap('bar-return')
    await p.keyboard.press(mod+'+t')
    await expect(bar).toBeVisible()
    await s.send('Emulation.setDeviceMetricsOverride',{mobile:false,width:1024,height:691,deviceScaleFactor:2})
    await p.waitForFunction(()=>innerHeight===691)
    await p.waitForTimeout(260)
    await snap('bar-odd',691)
    await p.evaluate(()=>{
      const sample = document.querySelector('.result.selected .result-arrow svg')!
      const grid=document.createElement('div')
      grid.id='sample-arrows'
      grid.style.cssText='position:fixed;inset:0;z-index:9999;background:#171717;display:grid;grid-template-columns:repeat(40,24px);grid-template-rows:repeat(26,24px);'
      for (const isLight of [true,false]){
        for (const width of [1.8,1.825,1.85,1.875,1.9,1.925,1.95,1.975,2])
        for (const x0 of [6.5,6.5625,6.625,6.6875])
        for(const x1 of [12,12.0625,12.125,12.1875,12.25,12.3125,12.375]){
          const arrow=sample.cloneNode(true) as SVGSVGElement
          arrow.style.background=isLight?'white':'#1f1f1f'
          arrow.style.color=isLight?'#585858':'#bdbdbd'
          arrow.setAttribute('stroke-width',String(width))
          arrow.querySelector('path')?.setAttribute('d','M'+x0+' 12.5H17.5M'+x1+' 7L17.5 12.5 '+x1+' 18')
          grid.append(arrow)
        }
        for(let i=0;i<8;i++)grid.append(document.createElement('div'))
      }
      document.body.append(grid)
    })
    await snap('arrow-samples',691)
    await p.evaluate(()=>document.getElementById('sample-arrows')?.remove())
    for(let n=0;n<6;n++){
      await p.evaluate((n)=>{
        const source = document.querySelector<HTMLElement>('.command .result-history')!
        const current = source.parentElement!
        if (!current.querySelector('.result-detail')) throw Error('missing history detail')
        document.getElementById('sample-history')?.remove()
        const frame=document.createElement('div')
        frame.id='sample-history'
        frame.className='centered bar-dark'
        frame.setAttribute('data-new-tab','true')
        frame.style.cssText='position:fixed;inset:0;z-index:9999;--panel-rgb:255 255 255;background:#1c1c1c;color:#d6d6d6;display:grid;grid-template-columns:repeat(2,512px);grid-template-rows:repeat(30,23px);'
        const shell=document.createElement('div')
        shell.className='mac'
        shell.id='sample-shell'
        document.getElementById('sample-shell')?.remove()
        const records=[]
        for(let i=0;i<60;i++){
          const idx=60*n+i
          const row = current.cloneNode(true) as HTMLElement
          row.style.cssText='display:flex;align-items:center;padding:0 12px;gap:0;box-sizing:border-box;width:512px;height:23px;border:0;border-radius:0'
          const icon=row.querySelector<HTMLElement>('.result-history')!
          icon.style.display='none'
          const detail = row.querySelector<HTMLElement>('.result-detail')!
          const idx2=idx%90
          const w=(idx>=180?470:594)+Math.floor(idx2/9)*4
          const l=idx>=180?[-.001,0,.001,.002,.003,.004,.005,.006,.007][idx2%9]:[-.018,-.017,-.016,-.015,-.014,-.013,-.012,-.011,-.01][idx2%9]
          detail.style.marginLeft=idx%180>=90?'1px':'0.5px'
          detail.style.opacity='.39'
          detail.style.fontWeight=String(w)
          detail.style.letterSpacing=l+'em'
          detail.style.setProperty('-webkit-font-smoothing',idx>=180?'auto':'antialiased')
          frame.append(row)
          if(i%27===0)records.push({idx,w,l})
        }
        shell.append(frame)
        document.body.append(shell)
        console.log('Samples',records)
      },n)
      await snap('history-'+n,691)
    }
    await p.evaluate(()=>document.getElementById('sample-shell')?.remove())

    await p.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
  }finally{await s.send('Emulation.clearDeviceMetricsOverride');await s.detach()}
})
