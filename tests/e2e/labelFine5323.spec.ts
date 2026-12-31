import { test,expect,mod } from './browser'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createWorkspace,openTab} from '../../src/shared/workspace'
import {emptyTheme} from '../../src/shared/themes'
import {primaryPalette} from '../../src/shared/colors'

test('refine Switch to Tab labels on a narrow dark sidebar',async({desktop:d},info)=>{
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
    for(let n=0;n<6;n++){
      await p.evaluate((batch)=>{
        document.getElementById('sample-shell')?.remove()
        const shell=document.createElement('div')
        shell.className='mac'
        shell.id='sample-shell'
        const grid=document.createElement('div')
        grid.className='centered bar-dark'
        grid.setAttribute('data-new-tab','true')
        grid.style.cssText='position:fixed;inset:0;z-index:9999;--panel-rgb:255 255 255;background:#171717;color:#d0d0d0;display:grid;grid-template-columns:repeat(9,112px);grid-template-rows:repeat(29,23px);'
        const selected=batch>=3
        for(let i=0;i<261;i++){
          const idx=261*(batch%3)+i
          const row=document.createElement('div')
          row.className='result'+(selected?' selected':'')
          row.style.cssText='display:flex;align-items:center;justify-content:flex-end;padding:0 11px 0 0;gap:0;box-sizing:border-box;width:112px;height:23px;border:0;border-radius:0'
          row.style.background=selected?'rgb(54 54 54)':'rgb(23 23 23)'
          const icon=document.createElement('div')
          icon.className='result-tab'
          icon.style.display='none'
          const text=document.createElement('span')
          text.className='result-trailing'
          text.textContent='Switch to Tab'
          const weight=468+2*(idx%27)
          const track=-.0015+.0005*(Math.floor(idx/27)%7)
          const size=[13,12.96875,13.03125,13.0625][Math.floor(idx/189)%4]
          text.style.fontSize=size+'px'
          text.style.letterSpacing=track+'em'
          text.style.fontWeight=String(weight)
          text.style.setProperty('-webkit-font-smoothing','auto')
          if(idx>=756) {
            text.style.fontSize='13px'
            text.style.letterSpacing='normal'
            text.style.setProperty('-webkit-font-smoothing','antialiased')
          }
          row.append(icon,text)
          grid.append(row)
        }
        shell.append(grid)
        document.body.append(shell)
      },n)
      await snap('switch-fine-'+n,691)
    }
    await p.evaluate(()=>document.getElementById('sample-shell')?.remove())

    await p.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
  }finally{await s.send('Emulation.clearDeviceMetricsOverride');await s.detach()}
})
