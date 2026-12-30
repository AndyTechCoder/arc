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
  await media.detach()
})
