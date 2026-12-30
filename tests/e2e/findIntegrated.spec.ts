import { test,expect,primary } from './browser'
test('Find live match alignment',async({desktop:d},info)=>{
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p=d.page
  await d.guest("document.querySelector('p').textContent='cra '.repeat(27)")
  await d.guestKey('F',[primary])
  const input=p.getByRole('textbox',{name:'Find in page'})
  await input.fill('cra')
  await expect(p.locator('.find [role=status]')).toHaveText('1/27')
  await p.locator('.find').evaluate(el=>Promise.all(el.getAnimations({subtree:false}).map(a=>a.finished.catch(()=>{}))).then(()=>true))
  const cdp=await p.context().newCDPSession(p)
  try {
    for(const scale of [1,2]){
      await cdp.send('Emulation.setDeviceMetricsOverride',{mobile:false,width:1010,height:640,deviceScaleFactor:scale})
      await input.fill('cra')
      for(const [text,label] of [['1/27','1'],['3/27','3'],['NOT FOUND','none']] as const){
        if(label==='3'){await input.press('ArrowDown');await input.press('ArrowDown')}
        if(label==='none')await input.fill('crac')
        await expect(p.locator('.find [role=status]')).toHaveText(text)
        const box=(await p.locator('.find').boundingBox())!
        await p.screenshot({clip:{x:box.x-7,y:box.y-7,width:312,height:46},path:info.outputPath('detail-live-'+scale+'-'+label+'.png')})
      }
    }
  }finally{await cdp.send('Emulation.clearDeviceMetricsOverride');await cdp.detach()}
})
