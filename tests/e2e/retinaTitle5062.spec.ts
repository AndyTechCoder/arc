import {test, expect} from './browser'
import {writeFile} from 'node:fs/promises'

test('measure Retina navigation and developer title samples', async ({desktop:d},info)=>{
  test.setTimeout(110000)
  await d.skip()
  const p=d.page
  const session=await p.context().newCDPSession(p)
  try {
    await session.send('Emulation.setDeviceMetricsOverride',{mobile:false,width:1024,height:640,deviceScaleFactor:2})
    await p.mouse.move(1023,620)
    const columns = [
      {width:213, text:'Developer bar: Console logs'},
      {width:213,text:'Issues · VictorKildahl/cra'},
      {width:229,text:'Chill Corner - Electro, Ambient, Beats'},
      {width:148,text:'Example Domain'},
      {width:213,text:'Issues · VictorKildahl/cra'}
    ]
    for(let page=0;page<10;page++){
      const rows=await p.evaluate(({page,columns})=>{
        const app=document.querySelector<HTMLElement>('.app')!
        document.querySelector('#samples')?.remove()
        const panel=document.createElement('main')
        panel.id='samples'
        panel.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;background:#545555;'
        app.append(panel)
        for(let r=0;r<16;r++){
          const n=r+16*page
          const index=n%80
          const spacing=[-0.0075,-0.005,-0.0025,0,0.0025][index%5]
          const weight=[390,400,410,415,420,425,430,440][Math.floor(index/5)%8]
          const stroke=index<40?0.06:0
          let x=0
          for(const [j,col] of columns.entries()){
            const el=document.createElement('div')
            el.className='side-row tab current'+(j===0?' away':j===4?' developer':'')
            el.style.cssText='position:absolute;left:'+x+'px;top:'+36*r+'px;width:'+col.width+'px;animation:none;color:#dadada;background:#545555;box-shadow:none'
            const skip=document.createElement('span')
            skip.className='row-icon'
            el.append(skip)
            if(!j){
              const icon=document.createElement('div')
              icon.style.cssText='position:absolute;left:30px;top:10.5px;width:4px;height:15px;line-height:0;color:rgba(255,255,255,0.30);'
              const method=n%4
              icon.style.top=method===0?'10.5px':'10px'
              if(method===1)icon.style.transform='translateY(.5px)'
              if(method===2)icon.style.height='16px'
              icon.innerHTML=method===2?
                '<svg width="4" height="16" viewBox="0 -0.5 4 16"><path d="M1 14 3 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>':
                '<svg width="4" height="15" viewBox="0 0 4 15"><path d="M1 14 3 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
              el.append(icon)
            }
            const text=document.createElement('span')
            text.className='row-title truncate'
            text.dir='auto'
            text.style.fontWeight=String(weight)
            text.style.letterSpacing=spacing+'em'
            text.style.webkitTextStrokeWidth=stroke+'px'
            text.style.translate=page>=5?'0 0':'0 .5px'
            text.textContent=col.text
            if(j===4){
              const small=document.createElement('small')
              small.className='truncate'
              small.textContent='github.com'
              small.style.cssText='font-size:'+([10.5,11,11.5,12][n%4])+'px;letter-spacing:'+[-.02,-.01,0,.01][Math.floor(n/4)%4]+'em;font-weight:'+([410,450,480,500,520][Math.floor(n/16)%5])+';opacity:.64;-webkit-text-stroke-width:0px;translate:0 '+(n<80?'0':'.5px')
              text.append(small)
            }
            el.append(text)
            if(j===2){
              const button=document.createElement('span')
              button.className='row-action visible'
              el.append(button)
            }
            x+=col.width
            panel.append(el)
          }
        }
        return [...panel.querySelectorAll('.row-title')].slice(0,5).map((el)=>{
          const s=getComputedStyle(el)
          return [el.getBoundingClientRect().toJSON(),s.font,s.letterSpacing,s.paddingRight,s.translate,s.webkitFontSmoothing]
        })
      },{page,columns})
      if(!page)console.log('bounds sample',JSON.stringify(rows))
      await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      const {data}=await session.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})
      await writeFile(info.outputPath('retina-title-'+page+'.png'),Buffer.from(data,'base64'))
    }
  }finally{await session.detach()}
})
