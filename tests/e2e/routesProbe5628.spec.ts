import { test, expect, mod } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { newSpace } from '../../src/shared/workspace'

for (const [routes,spaces] of [[120,32],[1000,64],[1000,1000]]) test('route timings '+routes+' x '+spaces, async ({ desktop:d })=>{
 test.setTimeout(180000)
 await d.skip()
 const data = await d.snapshot()
 while(data.spaces.length<spaces)data.spaces.push(newSpace('Group '+data.spaces.length,data.profiles[0].id))
 data.settings.routes=Array.from({length:routes},(_,i)=>({id:crypto.randomUUID(),match:'contains',pattern:'some'+i+'.example',target:data.spaces[i%spaces].id}))
 await d.shutdown()
 await writeFile(join(d.profile,'Sidebar.json'),JSON.stringify(data))
 await d.launch()
 const opening=d.app.waitForEvent('window')
 await d.page.keyboard.press(mod+'+Comma')
 const p=await opening
 await p.getByRole('tab',{name:'Links'}).click()
 const trigger=p.getByRole('button',{name:'Air Traffic Control…'})
 const metrics=await trigger.evaluate(async button=>{
   const start=performance.now()
   button.click()
   const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
   await frame()
   const input=document.querySelector<HTMLInputElement>('.route-row input')!
   const rows=document.querySelectorAll('.route-row')
   const height=rows[rows.length-1].getBoundingClientRect().y
   const first=performance.now()-start
   const nodes=document.querySelectorAll('.route-list *').length
   const options=document.querySelectorAll('.route-list option').length
   await frame()
   await new Promise(resolve=>setTimeout(resolve,300))
   const typing=[]
   for(let i=0;i<8;i++){
     const before=performance.now()
     const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!
     setter.call(input,input.value+'a')
     input.dispatchEvent(new Event('input',{bubbles:true}))
     input.getBoundingClientRect()
     typing.push(Math.round(performance.now()-before))
     await frame()
   }
   return {first:Math.round(first),rows:rows.length,height:Math.round(height),nodes,options,typing}
 })
 console.log('ROUTE_TIMES',routes,spaces,JSON.stringify(metrics))
 const last=p.locator('.route-row select[aria-label="Open in"]').last()
 await last.focus()
 await last.selectOption('current')
 await expect(last).toHaveValue('current')
 await last.selectOption(data.spaces[0].id)
 await expect(last).toHaveValue(data.spaces[0].id)
 await expect(p.locator('.route-row input').first()).toHaveValue('some0.exampleaaaaaaaa')
})
