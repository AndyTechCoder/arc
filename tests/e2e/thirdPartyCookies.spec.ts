import { join } from 'node:path'
import { readFile,writeFile } from 'node:fs/promises'
import { writeArcFolder } from '../arcSwitch'
import { test, expect, type Desktop } from './browser'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

async function start(d:Desktop){
  await d.shutdown()
  await d.launch('./tests/e2e/partitioned.cjs')
}

function cookieSite(){
  return createServer((req,res)=>{
    res.setHeader('content-type','text/html;charset=utf-8')
    res.setHeader('cache-control','no-store')
    const name=req.url?.split('?')[0]
    const received = req.headers.cookie?.split('; ').includes('bookmarks_demo=sample')??false
    if(name==='/frame'){
      res.end(`<!doctype html><title>Frame</title><p>Frame</p><script>
      document.cookie='bookmarks_frame=sample; Secure; SameSite=None; Path=/'
      parent.postMessage({header:${received}, script:document.cookie.split('; ').includes('bookmarks_demo=sample'),
        write:document.cookie.split('; ').includes('bookmarks_frame=sample')},'*')</script>`)
      return
    }
    res.end('<!doctype html><title>'+ (name==='/first'?'Cookie example':'Different site')+'</title><p>Cookie example</p>')
  })
}
async function check(d:Desktop,port:number){
  const first='http://localhost:'+port
  const other='http://127.0.0.1:'+port
  await d.open(first+'/first')
  await d.ready('Cookie example')
  expect(await d.guest(`document.cookie='bookmarks_demo=sample; Secure; SameSite=None; Path=/';document.cookie.split('; ').includes('bookmarks_demo=sample')`)).toBe(true)
  await d.open(other+'/other')
  await expect.poll(()=>d.guest('location.origin').catch(()=>undefined)).toBe(other)
  await d.ready('Different site')
  return d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    const timeout=setTimeout(()=>resolve('frame timed out'),8000)
    addEventListener('message',e=>{if(e.source===f.contentWindow && e.origin==='${first}'){clearTimeout(timeout);resolve(e.data)}})
    f.src='${first}/frame'
    document.body.appendChild(f)
  })`)
}
test('third-party cookies respect the pending setting, restart and reversal in the network and renderer',async ({desktop:d})=>{
  test.setTimeout(90000)
  const server=cookieSite()
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
    await start(d)
    await d.skip()
    const port=(server.address() as AddressInfo).port
    const inspect=(blocked:boolean)=>expect.poll(()=>d.page.evaluate(()=>window.arc.request('cookieControls',undefined))).toMatchObject({active:blocked,blocked,managed:false})
    await inspect(false)
    expect(await check(d,port)).toEqual({header:true,script:true,write:true})
    await d.open('arc://settings/privacy')
    await d.page.getByRole('button',{name:'Third-party cookies',exact:true}).click()
    const choice=(block:boolean)=>d.page.getByRole('radio',{name:block?/^Block third-party cookies/:/^Allow third-party cookies/})
    await expect(choice(false)).toBeChecked()
    await choice(true).check()
    await expect(d.page.getByText('Quit and reopen',{exact:false})).toBeVisible()
    expect(await d.page.evaluate(()=>window.arc.request('cookieControls',undefined))).toMatchObject({active:false,blocked:true})
    await start(d)
    await inspect(true)
    expect(await check(d,port)).toEqual({header:false,script:false,write:false})
    await d.open('chrome://settings/cookies')
    await expect(choice(true)).toBeChecked()
    await choice(false).check()
    await expect(d.page.getByText('Quit and reopen',{exact:false})).toBeVisible()
    await start(d)
    await inspect(false)
    expect(await check(d,port)).toEqual({header:true,script:true,write:true})
  }finally{server.closeAllConnections();server.close()}
})

test('Switch carries a chosen cookie reminder by Profile and waits for separate browser-wide consent',async ({desktop:d},info)=>{
  test.setTimeout(90000)
  const root=join(d.profile,'Arc Fixture')
  writeArcFolder(root)
  const path=join(root,'User Data/Profile 2/Preferences')
  const data=JSON.parse(await readFile(path,'utf8'))
  data.profile.cookie_controls_mode=1
  data.profile.content_settings.exceptions.cookies={'https://private.example,*':{setting:4}}
  const raw=JSON.stringify(data)
  await writeFile(path,raw)
  await writeFile(join(root,'User Data/Default/Preferences'),JSON.stringify({
    profile:{name:'Home',cookie_controls_mode:1},
  }))
  await start(d)
  await d.app.evaluate(({dialog},root)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]})
  },root)
  const report=d.page.getByRole('dialog',{name:'Switch from Arc'})
  const button=(name:string)=>report.getByRole('button',{name,exact:true})
  const current=()=>d.page.evaluate(()=>window.arc.request('cookieControls',undefined))
  await d.beginSetup()
  await d.page.getByRole('button',{name:'Switch from Arc…'}).click()
  await button('Choose Arc Folder…').click()
  await button('Continue').click()
  const studio=report.getByRole('checkbox',{name:/Review cookie settings for Studio/})
  const home=report.getByRole('checkbox',{name:/Review cookie settings for Home/})
  await expect(home).not.toBeChecked()
  await expect(studio).not.toBeChecked()
  await studio.click()
  await expect(studio).toBeChecked()
  await expect(report).not.toContainText('private.example')
  await d.snap(info.outputPath('switch-cookie-options.png'))
  await button('Start Switch').click()
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  expect(await current()).toMatchObject({active:false,blocked:false})
  const select=report.getByLabel('Destination Profile')
  const review=report.locator('summary').filter({hasText:'Review cookie settings'})
  await select.selectOption({label:'Home · Default'})
  await expect(review).toHaveCount(0)
  await select.selectOption({label:'Studio · Profile 2'})
  await review.click()
  await expect(report).toContainText('rules to clear data on exit')
  const apply=button('Block after restart')
  await expect(apply).toBeDisabled()
  await report.getByRole('checkbox',{name:'Block for all Profiles and Incognito'}).click()
  expect(await current()).toMatchObject({active:false,blocked:false})
  await d.snap(info.outputPath('switch-cookie-review.png'))
  await apply.click()
  await expect(report).toContainText('Quit and reopen Arc Rebuilt to start blocking')
  expect(await current()).toMatchObject({active:false,blocked:true})
  await button('Done').click()
  await start(d)
  expect(await current()).toMatchObject({active:true,blocked:true})
  const saved=await d.page.evaluate(()=>window.arc.request('switchArc',{op:'report'}))
  expect(saved.stage).toBe('done')
  if(saved.stage!=='done')throw Error('Missing receipt')
  expect(JSON.stringify(saved.report)).not.toContain('private.example')
  expect(saved.report.profiles.find(p=>p.directory==='Default')?.cookieReview).toBeUndefined()
  expect(saved.report.profiles.find(p=>p.directory==='Profile 2')?.cookieReview).toBe('both')
  expect(await readFile(path,'utf8')).toBe(raw)
})
