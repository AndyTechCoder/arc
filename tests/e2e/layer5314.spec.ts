import {test,expect,primary} from './browser'
test('observe the page density behind the Find bar during resize',async({desktop:d})=>{
 await d.skip()
 await d.open()
 await d.ready('Hotel de Russie')
 const p=d.page
 const view=p.locator('.page-frame.active webview')
 const id=await view.evaluate((v:Electron.WebviewTag)=>v.getWebContentsId())
 const win=await d.app.browserWindow(p)
 const video=view.locator('video.page-layer.painted')
 const sample=async()=>{
    const result=await view.evaluate(async(w:Electron.WebviewTag)=>{
      const video=w.querySelector<HTMLVideoElement>('video.page-layer.painted')
      const track=(video?.srcObject as MediaStream|undefined)?.getVideoTracks()[0]
      const current=track?.getSettings()
      const guest=await w.executeJavaScript('[innerWidth,innerHeight,devicePixelRatio]')
      return [w.clientWidth,w.clientHeight,devicePixelRatio,...guest,video?.videoWidth,video?.videoHeight,current?.width,current?.height,track?.getConstraints()]
    })
    const extra=await d.app.evaluate(async ({app,webContents},id)=>{
      const wc=webContents.fromId(id)!
      const shot=await wc.capturePage(undefined,{stayHidden:true})
      return [app.getGPUFeatureStatus().gpu_compositing,wc.isBeingCaptured(),wc.getZoomFactor(),shot.getSize()]
    },id)
    console.log("LayerSize: "+JSON.stringify([...result,...extra]))
 }
 await sample()
 await d.guestKey('F',[primary])
 await expect(video).toBeVisible()
 await p.waitForTimeout(380)
 await sample()
 for(const size of [[922,578],[1024,674],[900,552]]){
   await win.evaluate((w,[x,y])=>w.setContentSize(x,y),size)
   await p.waitForTimeout(620)
   await sample()
 }
 await p.keyboard.press('Escape')
 await expect(video).toHaveCount(0)
 await sample()
 await win.dispose()
})
