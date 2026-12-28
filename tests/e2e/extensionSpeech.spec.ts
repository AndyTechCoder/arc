import { test, expect } from './browser'
import { notebook } from './notebook'

const worker = `
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(!chrome.tts?.speak){reply('absent');return}
  if(message==='voices')return void chrome.tts.getVoices(reply) || true
  const ack=[]
  chrome.tts.speak('A short reading.',{
    volume:0,rate:2,
    onEvent(event) {
      ack.push(event.type)
      if(['end','error','cancelled','interrupted'].includes(event.type))reply(ack)
    },
  },()=>ack.push(chrome.runtime.lastError?.message ?? 'accepted'))
  return true
})`

test('only an extension declaring tts can ask the local reader to speak', async ({ desktop: d }) => {
  const page = await notebook(d, false, worker, ['storage'])
  expect(await page.evaluate(() => typeof chrome.tts?.speak)).toBe('undefined')
  expect(await page.evaluate(() => chrome.runtime.sendMessage('test'))).toBe('absent')
})

test('the local reader lists installed voices, validates settings and delivers the final event in a worker', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['tts'])
  expect(await page.evaluate(() => typeof chrome.tts?.speak)).toBe('function')
  const voices = await page.evaluate(() => chrome.tts.getVoices())
  console.log('Requested voices',voices.length)
  expect(voices.every((v) => v.voiceName && v.remote === false && v.eventTypes?.includes('start'))).toBe(
    true,
  )
  expect(await page.evaluate(() => chrome.runtime.sendMessage('voices'))).toEqual(voices)
  const error = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          chrome.tts.speak('Test', { rate: 0, volume: 0 }, () =>
            resolve(chrome.runtime.lastError?.message),
          )
        }),
    )
  expect(await error()).toMatch(/invalid rate/i)
  expect(await page.evaluate(() => chrome.runtime.lastError)).toBeUndefined()
  await expect(
    page.evaluate(async () => await chrome.tts.speak('é'.repeat(16385), { volume: 0 })),
  ).rejects.toThrow(/too long/i)
  const result = await page.evaluate(() => chrome.runtime.sendMessage('test'))
  expect(result[0]).toBe('accepted')
  if (voices.length) {
    expect(result).toContain('start')
    expect(result.at(-1)).toBe('end')
  } else expect(result).toEqual(['accepted', 'error'])
  expect(await page.evaluate(() => chrome.tts.isSpeaking())).toBe(false)
})

test('a reader can pause before speech, replace a queued line and cancel without exposing the text', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['tts'])
  const result = await page.evaluate(async () => {
    const seen: chrome.tts.TtsEvent[] = []
    const onEvent = (e: chrome.tts.TtsEvent) => seen.push(e)
    chrome.tts.pause()
    await chrome.tts.speak('A first message', { volume: 0, onEvent })
    await chrome.tts.speak('A second message', { volume: 0, onEvent })
    await chrome.tts.speak('A third message', { volume: 0, onEvent, enqueue: true })
    const playing = await chrome.tts.isSpeaking()
    chrome.tts.stop()
    for (let i = 0; i < 60 && seen.length < 3; i++) await new Promise((r) => setTimeout(r, 25))
    return { seen, playing }
  })
  expect(result).toEqual({
    playing: false,
    seen: [{ type: 'cancelled' }, { type: 'cancelled' }, { type: 'cancelled' }],
  })
})

test('the extension page receives only requested speech events and disables pending work on unload', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['tts'])
  const asPage = await page.evaluate(async () => {
    const voices = await chrome.tts.getVoices()
    const seen: string[] = []
    await chrome.tts.speak('A postcard from Rome.', {
      volume: 0,
      rate: 1.75,
      ...(voices.length ? { voiceName: voices[0].voiceName } : {}),
      desiredEventTypes: ['error', 'end'],
      onEvent: (e) => seen.push(e.type),
    })
    for (let i = 0; i < 150 && !seen.length; i++) await new Promise((r) => setTimeout(r, 50))
    return { count: voices.length, seen }
  })
  expect(asPage.seen).toEqual([asPage.count ? 'end' : 'error'])
  const id = await page.evaluate(async () => {
    chrome.tts.pause()
    await chrome.tts.speak('Private draft', { volume: 0 })
    return chrome.runtime.id
  })
  const profileId = (await d.snapshot()).profiles[0].id
  const change = (op: 'disable' | 'enable' | 'options') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await change('disable')
  await change('enable')
  const opened = d.app.waitForEvent('window')
  await change('options')
  const next = await opened
  await expect(next.getByText('Notebook settings')).toBeVisible()
  expect(await next.evaluate(() => chrome.tts.isSpeaking())).toBe(false)
  const result = await next.evaluate(() => chrome.runtime.sendMessage('test'))
  expect(result.at(-1)).toBe(asPage.count ? 'end' : 'error')
})

if (process.platform === 'darwin') {
  test('the local system voice resumes in the middle of a passage and reports word positions', async ({
    desktop: d,
  }) => {
    const page = await notebook(d, false, worker, ['tts'])
    const count = await page.evaluate(async () => (await chrome.tts.getVoices()).length)
    console.log('Requested mid speech voices',count)
    const probe = () => d.app.evaluate(async ({webContents})=>{
      const w=webContents.getAllWebContents().find(w=>w.getTitle()==='Local Speech')
      if (!w) return -1
      return await w.executeJavaScript('speechSynthesis.getVoices().length')
    })
    console.log('Local engine probe before',await probe())
    await page.waitForTimeout(1000)
    console.log('Local engine probe after',await probe(), await page.evaluate(async ()=>(await chrome.tts.getVoices()).length))
    await expect.poll(()=>page.evaluate(async ()=>(await chrome.tts.getVoices()).length),{timeout:10000}).toBeGreaterThan(0)
    const events = await page.evaluate(async () => {
      const seen: chrome.tts.TtsEvent[] = []
      let paused = false
      await chrome.tts.speak('A postcard from Rome. Another day in the Italian Gardens.', {
        volume: 0,
        rate: 1.4,
        lang: 'en-US',
        onEvent: (event) => {
          seen.push(event)
          if (!paused && event.type === 'word') {
            paused = true
            chrome.tts.pause()
          }
          if (event.type === 'pause') window.setTimeout(() => chrome.tts.resume(), 120)
        },
      })
      for (let i = 0; i < 200 && !seen.some((e) => ['end', 'error'].includes(e.type)); i++)
        await new Promise((r) => setTimeout(r, 50))
      chrome.tts.stop()
      return seen
    })
    console.log('Local engine notifications',JSON.stringify(events).slice(0,830))
    expect(events.filter((e) => e.type !== 'word').map((e) => e.type)).toEqual([
      'start',
      'pause',
      'resume',
      'end',
    ])
    expect(events.some((e) => e.type === 'word' && (e.charIndex ?? 0) > 0)).toBe(true)
  })
}
