import {writeFile} from 'node:fs/promises'
import { test, expect } from './browser'
import { applicationAction } from './nativeMenu'

test('Measure the Mac camera prompt against its reference', async ({desktop:d},info)=>{
  await d.skip()
  const p=d.page
  const profile=(await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    session.fromPartition('persist:arc-'+id).protocol.handle('https', () => new Response(
      '<!doctype html><title>Call</title><style>body{background:#acacac;font:21px sans-serif}</style><body>Meeting room</body>',{headers:{'Content-Type':'text/html'}}
    ))
  }, profile)
  await d.open('https://meet.google.com')
  await d.ready('Call')
  await applicationAction(d, 'dark')
  const media=await p.context().newCDPSession(p)
  console.log('Default reduce transparency',await p.evaluate(()=>matchMedia('(prefers-reduced-transparency:reduce)').matches))
  await media.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'}]})
  expect(await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream'))).toBe(true)
  await d.guest("window.answer=null;void navigator.mediaDevices.getUserMedia({video:true,audio:true}).then(s=>{window.answer='granted';s.getTracks().forEach(t=>t.stop())},e=>window.answer=e.name)")
  const card=p.locator('.permission')
  await expect(card).toHaveAccessibleName('Allow meet.google.com to access your camera, microphone?')
  await p.evaluate(()=>{
    document.querySelector<HTMLElement>('.sidebar')!.style.backgroundColor='#0b0d12'
    const s=document.createElement('style');s.innerHTML='.sidebar>*:not(.window-header,.address,:has(.window-header),:has(.address)),.sidebar :is(.favorite-empty,.empty-favorites){opacity:0!important}'
    document.head.append(s)
  })
  await d.snap(info.outputPath('detail-permission-glass.png'))
  console.log('Glass',await p.locator('.permission-anchor').evaluate(row=>[...row.querySelectorAll('.site-material > div,h3,.permission-actions button')].map(e=>{
    const f=getComputedStyle(e)
    return [e.tagName,e.getBoundingClientRect().toJSON(),f.backdropFilter,f.backgroundColor,f.color,f.font,f.letterSpacing]
  })))
  await media.send('Emulation.setDeviceMetricsOverride',{width:2688,height:2208,mobile:false,deviceScaleFactor:1})
  for(const size of [.0,.05,.1,.15,.2,.25,.3,.35,.4]){
   await p.evaluate(size=>{
    const layer=document.createElement('div')
    layer.id='labels'
    layer.style.cssText='position:fixed;top:0;left:0;z-index:2147483647;display:grid;grid-template-columns:repeat(12,224px);background:black;color:white;grid-auto-rows:92px'
    const real=document.querySelector<HTMLElement>('.permission-anchor')!
    for(let i=0;i<288;i++){
      const section=document.createElement('section')
      section.className='permission-anchor'
      section.style.cssText='width:224px;height:92px;position:relative;animation:none;border-radius:0;box-shadow:none'
      const copy=real.querySelector('.permission')!.cloneNode(true) as HTMLDivElement
      const title=copy.querySelector('h3')!
      title.textContent='Allow meet.google.com to access your camera, microphone?'
      title.style.flex='0 0 176px'
      const badge=copy.querySelector('.permission-badge')!
      badge.remove()
      copy.style.cssText='width:224px;height:92px;padding:0 4px;box-shadow:none;overflow:hidden;background:none;color:white'
      title.style.width='176px'
      title.style.marginLeft='20px'
      const q=copy.querySelector<HTMLElement>('.permission-question')!
      q.style.cssText='width:216px;height:51px;overflow:hidden;margin:2px 0 4px 0'
      for(const node of copy.querySelectorAll<HTMLElement>('h3,button')){
        node.style.letterSpacing=(i%12*0.025-0.32)+'px'
        const k=Math.floor(i/12)
        node.style.fontWeight=String(k<10?k*10+410:(k-10)*10+580)
        node.style.fontSize='14px'
        node.style.webkitTextStrokeWidth=size+'px'
        node.style.background='none'
        node.style.color='white'
        node.style.boxShadow='none'
      }
      section.append(copy)
      layer.append(section)
    }
    document.body.append(layer)
   }, size)
   await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const {data}=await media.send('Page.captureScreenshot',{format:'png',fromSurface:true})
    const encoded=Buffer.from(data,'base64')
    expect([encoded.readUInt32BE(16),encoded.readUInt32BE(20)]).toEqual([2688,2208])
    await writeFile(info.outputPath('detail-permission-font-'+(size*100)+'.png'),encoded)
   await p.evaluate(()=>document.getElementById('labels')!.remove())
  }
  await media.send('Emulation.clearDeviceMetricsOverride')
  await media.detach()
})
