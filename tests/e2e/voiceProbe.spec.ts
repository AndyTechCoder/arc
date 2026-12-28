import { test, expect } from './browser'

test('local speech engine availability', async ({ desktop: d }) => {
  await d.skip()
  const probe = await d.app.evaluate(async ({ WebContentsView, session }) => {
    const view = new WebContentsView({
      webPreferences: {
        session: session.fromPartition('speaker-probe'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    })
    const page = view.webContents
    try {
      await page.loadURL(
        'data:text/html,' +
          encodeURIComponent(
            '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Speaker</title>',
          ),
      )
      return await page.executeJavaScript(`(async () => {
        let changes=0
        speechSynthesis.onvoiceschanged=()=>{changes++}
        const before=speechSynthesis.getVoices().length
        for(let i=0;i<30 && !speechSynthesis.getVoices().length;i++)await new Promise(r=>setTimeout(r,65))
        const voices=speechSynthesis.getVoices()
        const local=voices.filter(v=>v.localService)
        const events=[]
        const say = new SpeechSynthesisUtterance('A postcard from Rome.')
        say.volume=0
        say.voice=local.find(v=>v.default) || local.find(v=>v.lang.startsWith('en')) || local[0] || null
        if(say.voice)await new Promise(resolve=>{
          for(const name of ['start','boundary','end','error','pause','resume'])say.addEventListener(name,e=>{
            if(events.length<20)events.push([name, e.name??'',e.error??'',e.charIndex,e.charLength])
            if(name==='end'||name==='error')resolve()
          })
          setTimeout(resolve,6000)
          speechSynthesis.speak(say)
        })
        return {before,changes, total:voices.length,local:local.length,events}
      })()`)
    } finally {
      page.close()
    }
  })
  console.log('Local speech engine', JSON.stringify(probe))
  expect(typeof probe.local).toBe('number')
})
