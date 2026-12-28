import { test, expect } from './browser'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'

test('local speech engine availability', async ({ desktop: d }) => {
  await d.skip()
  const source=join(d.profile,'voices.m'), bin=join(d.profile,'voices')
  await writeFile(source,`#import <AppKit/AppKit.h>
#import <AVFoundation/AVFoundation.h>
int main(void){
  @autoreleasepool {
    printf("System voice counts %ld %ld\\n", (long)[AVSpeechSynthesisVoice speechVoices].count, (long)[NSSpeechSynthesizer availableVoices].count);
  }
  return 0;
}
`)
  execFileSync('xcrun',['clang','-fobjc-arc','-framework','AppKit','-framework','AVFoundation','-framework','AVFAudio',source,'-o',bin])
  console.log(execFileSync(bin,[],{encoding:'utf8'}))
  await d.open()
  await d.ready('Hotel de Russie')
  console.log("Web speech engine",await d.guest(`(async()=>{const v=()=>speechSynthesis.getVoices().length;for(let i=0;i<60&&!v();i++)await new Promise(r=>setTimeout(r,60));return v()})()`))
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
        for(let i=0;i<120 && !speechSynthesis.getVoices().length;i++)await new Promise(r=>setTimeout(r,65))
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
