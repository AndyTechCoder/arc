import { test } from './browser'
test('tab shape paint performance',async({desktop:d})=>{
 test.setTimeout(120000)
 await d.skip()
 const p=d.page
 await p.mouse.move(600,280)
 const data=await p.evaluate(async()=>{
   const h=document.createElement('div')
   h.className='app'
   h.style.cssText='position:fixed;inset:0;z-index:50000;display:block;background:gray;'
   const host=document.createElement('div')
   host.className='tab-stack'
   host.style.cssText='height:700px;width:230px;position:relative;overflow-y:scroll;'
   const style=document.createElement('style')
   h.append(host,style)
   document.body.append(h)
   const lines=[]
   for(let i=0;i<2000;i++){
     const line=document.createElement('div')
     line.innerHTML='<span class="row-icon">A</span><span class="row-title truncate">Your Tab '+i+'</span>'
     line.className='side-row tab'
     line.dataset.activeTab=''
     line.style.animation='none'
     host.append(line)
     lines.push(line)
   }
   const variants={
    baseline:'.side-row {isolation:auto} .side-row::before {content:none} .side-row.current {background:var(--active-fill)}',
    revised:'',
    uniform:'.side-row{isolation:isolate} .side-row::before{visibility:visible!important}',
   }
   let current=lines[0]
   const frame=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve))
   const result=[]
   for (const [k,v] of [...Object.entries(variants),...Object.entries(variants).reverse(),...Object.entries(variants)]){
     const a=performance.now()
     style.textContent=v
     host.scrollTop=0
     const cold=performance.now()-a
     await frame();let last=await frame()
     const frameTimes=[],script=[]
     for(let i=0;i<44;i++){
      const now=performance.now()
      const index=(i+1)*11
      current.classList.remove('current')
      current=lines[index]
      current.classList.add('current')
      host.scrollTop=index*36
      current.getBoundingClientRect()
      script.push(performance.now()-now)
      const next=await frame()
      frameTimes.push(next-last)
      last=next
     }
     const report=(values:number[])=>{
        const m=values.slice(2).sort((a,b)=>a-b)
        return [m.reduce((a,b)=>a+b)/m.length,m[21],m[39]].map(x=>+x.toFixed(2))
     }
     result.push([k,+cold.toFixed(2),report(frameTimes),report(script)])
   }
   return result
 })
 console.log('PERF',JSON.stringify(data))
})
