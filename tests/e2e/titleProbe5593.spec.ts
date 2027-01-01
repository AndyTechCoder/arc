import { test, expect } from './browser'
import { buildFixture, titleBarHits } from './macFixture'

test('Little Arc title double press probe', async ({desktop:d},info)=>{
  test.setTimeout(80000)
  await d.shutdown()
  await d.launch('.', undefined, undefined, true)
  await d.skip()
  const main=d.page
  const opened=d.app.waitForEvent('window')
  await main.evaluate(url=>window.arc.request('openWindow',{mode:'little',url}),d.url+'next?item=one')
  d.page=await opened
  await d.ready('A postcard from Rome')
  await d.waitForWindowFocus(d.page)
  const path=buildFixture(d)
  const win=await d.app.browserWindow(d.page)
  const state=()=>win.evaluate(w=>[w.getBounds(),w.getNormalBounds(),w.isMaximized(),w.isResizable(),w.isMaximizable()])
  const release=(x:number,y:number)=>d.app.evaluate((_e,{path,x,y})=>{
    const req=process.getBuiltinModule('node:module')!.createRequire(path)
    return req(path).titleRelease(x,y)
  },{path,x,y})
  for(const [x,y] of [[169,5],[169,5],[169,41],[169,41]]) {
    await expect.poll(titleBarHits(d,[[x,y]],path)).toEqual([true])
    const before=await state()
    const result=await release(x,y)
    await d.page.waitForTimeout(880)
    console.log('TITLE_PAIR',x,y,JSON.stringify(before),result,JSON.stringify(await state()))
    await d.snap(info.outputPath('little-release-'+y+'.png'))
  }
})
