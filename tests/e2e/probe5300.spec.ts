import { test, expect, primary } from './browser'
for(const variant of ['passive','refresh','wake','show','invalidate','resize'] as const) test('measure page pixels after zoom '+variant,async ({desktop:d},info)=>{
 await d.skip()
 await d.open()
 await d.ready('Hotel de Russie')
 const p=d.page
 const scale=await p.evaluate(()=>devicePixelRatio)
 const target=p.locator('.page-frame.active webview')
 const id=await target.evaluate((w:Electron.WebviewTag)=>w.getWebContentsId())
 const size=await target.boundingBox()
 await d.guestKey('-', [primary])
 await expect.poll(()=>d.guest<number>('devicePixelRatio')).toBeCloseTo(scale*0.9,3)
 await d.guest(`document.body.innerHTML='<a href="/visit" id="link" style="position:fixed;left:125.94px;top:93px;width:128.19px;height:31.86px;margin:0;padding:0;border-radius:0;background:#ff006c"></a>';true`)
 await d.snap(info.outputPath('probe-'+variant+'.png'))
 const stats=await d.app.evaluate(async ({webContents,screen,BaseWindow},args)=>{
   const wc=webContents.fromId(args.id)!
   const win=BaseWindow.getAllWindows().find(w=>w.isVisible())!
   const sample=async (i:number)=>{
     const geom=await wc.executeJavaScript('[innerWidth,innerHeight,document.visibilityState,devicePixelRatio,document.hasFocus()]')
     if(args.variant==='invalidate')wc.invalidate()
     if(i===1&&args.variant==='resize'){
       const normal=win.getBounds()
       win.setBounds({...normal,width:normal.width-2})
       await new Promise(r=>setTimeout(r,70))
       win.setBounds(normal)
     }
     if(args.variant==='refresh')await wc.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
     const shot=await wc.capturePage(undefined,{stayHidden:args.variant!=='show',stayAwake:args.variant==='wake'})
     const bgra=shot.toBitmap()
     const {width,height}=shot.getSize()
     let count=0,x=width,y=height,right=0,bottom=0
     for(let i=0;i<height*width;i++)if(bgra[4*i+2]>235&&bgra[4*i+1]<29&&bgra[4*i]>84&&bgra[4*i]<131){count++;x=Math.min(x,i%width);y=Math.min(y,Math.floor(i/width));right=Math.max(right,(i%width)+1);bottom=Math.max(bottom,Math.floor(i/width)+1)}

     return [...geom,width,height,count,x,y,right,bottom]
   }
   const result:any[]=[]
   for(const delay of [0,20,60,130,320,640]){
     if(delay)await new Promise(r=>setTimeout(r,delay))
     const shot=await sample(result.length)
     result.push(shot)
     if(result.length>=3&&shot[7]>3000&&shot[5]===Math.round(args.size!.width*args.scale))break
   }
   return [screen.getPrimaryDisplay().scaleFactor,win?.getBounds(),wc.getZoomFactor(),result]
 },{variant,id,size,scale,out:info.outputPath('grab-'+variant)})
 console.log('CropProbe: '+JSON.stringify([variant,size,scale,stats]))
})
