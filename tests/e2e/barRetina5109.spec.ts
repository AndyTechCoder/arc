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
    const names=['.result.selected .result-main strong','.result:not(.selected) .result-main strong','.result-trailing','.command-input input::placeholder']
    for (const [i,config] of [
      ['600,-.009,0,A','600,-.009,0,A','500,0,0,A','500,0,0,D'],
      ['500,0,0,D','480,.003,0,D','480,0,0,D','460,.003,0,D'],
      ['520,-.002,0,D','500,0,0,D','480,-.003,0,D','480,.003,0,D'],
      ['600,-.009,0,D','500,0,.13,A','500,0,.13,A','550,-.004,.13,A'],
      ['580,-.006,.13,A','460,.006,0,D','500,0,0,D','500,.001,.13,A'],
      ['600,-.010,.1,A','480,.002,0,D','470,0,0,D','490,.001,0,D']
    ].entries()) {
      const css = config.map((spec,col)=>{
        const [weight,tracking,stroke,mode]=spec.split(',')
        return '.mac .centered[data-new-tab] '+names[col]+'{font-weight:'+weight+'!important;letter-spacing:'+tracking+'em!important;-webkit-font-smoothing:'+(mode==='A'?'antialiased':'auto')+'!important;-webkit-text-stroke-width:'+stroke+'px!important;}'
      }).join(' ')
      const style=await p.addStyleTag({content:css})
      await snap('bar-variant-'+i,691)
      await style.evaluate(el=>el.remove())
    }
    await p.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
  }finally{await s.send('Emulation.clearDeviceMetricsOverride');await s.detach()}
})
