import { test, expect } from './browser'
import { installNotebook, notebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'

const worker = `
const prior = []
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(!chrome.tts?.speak){reply('absent');return}
  if(message==='blocked') {
    chrome.tts.getVoices(() => reply(chrome.runtime.lastError?.message))
    return true
  }
  if(message==='enqueue') {
    chrome.tts.speak('Queued by the background reader.',{enqueue:true,volume:0,onEvent:e=>prior.push(e.type)})
      .then(()=>reply('waiting'),e=>reply(e.message))
    return true
  }
  if(message==='old'){reply(prior);return}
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
  test('a Mac reader reports the parsed length and can replace a live line from its word callback', async ({
    desktop: d,
  }) => {
    const page = await notebook(d, false, worker, ['tts'])
    const count = await page.evaluate(async () => (await chrome.tts.getVoices()).length)
    test.skip(!count, 'No installed system voices on this Mac')
    const result = await page.evaluate(async () => {
      const first: string[] = []
      const next: chrome.tts.TtsEvent[] = []
      await chrome.tts.speak('A postcard from Rome. Another day in the Italian Gardens.', {
        volume: 0,
        lang: 'en-US',
        onEvent: (e) => {
          first.push(e.type)
          if (e.type !== 'word' || first.indexOf(e.type) !== first.length - 1) return
          void chrome.tts.speak('<speak>Un <emphasis>caffè</emphasis> a Roma.</speak>', {
            volume: 0,
            lang: 'it',
            desiredEventTypes: ['start', 'end', 'error'],
            onEvent: (event) => next.push(event),
          })
        },
      })
      for (let i = 0; i < 200 && !next.some((e) => ['end', 'error'].includes(e.type)); i++)
        await new Promise((r) => setTimeout(r, 50))
      return { first, next, speaking: await chrome.tts.isSpeaking() }
    })
    expect(result.first[0]).toBe('start')
    expect(result.first.at(-1)).toBe('interrupted')
    expect(result.next).toEqual([
      { type: 'start', charIndex: 0 },
      { type: 'end', charIndex: Buffer.byteLength('Un caffè a Roma.') },
    ])
    expect(result.speaking).toBe(false)
  })

  test('the local system voice resumes in the middle of a passage and reports word positions', async ({
    desktop: d,
  }) => {
    const page = await notebook(d, false, worker, ['tts'])
    const count = await page.evaluate(async () => (await chrome.tts.getVoices()).length)
    test.skip(!count, 'No installed system voices on this Mac')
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
    expect(events.filter((e) => e.type !== 'word').map((e) => e.type)).toEqual([
      'start',
      'pause',
      'resume',
      'end',
    ])
    expect(events.some((e) => e.type === 'word' && (e.charIndex ?? 0) > 0)).toBe(true)
  })
}

test('optional read aloud needs review and removing only speech discards paused work in the page and worker', async ({
  desktop: d,
}) => {
  await d.skip()
  const page = await installNotebook(d, {
    worker,
    search: ['storage'],
    optional: ['tts', 'tabs'],
    openPage: true,
  })
  await focusNativeWindow(d, d.page)
  const grant = { permissions: ['tts', 'tabs'] }
  const access = async () => {
    const pending = page.evaluate((grant) => chrome.permissions.request(grant), grant)
    const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
    await expect(sheet).toContainText('Read text aloud')
    await expect(sheet).toContainText('installed voices')
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
    expect(await pending).toBe(true)
  }
  const voices = () => page.evaluate(() => chrome.tts.getVoices())
  const message = (kind: string) => page.evaluate((kind) => chrome.runtime.sendMessage(kind), kind)
  await expect(voices()).rejects.toThrow(/tts permission/i)
  await access()
  expect(await message('voices')).toEqual(await voices())
  await page.evaluate(async () => {
    const old: string[] = []
    Reflect.set(window, 'oldSpeech', old)
    chrome.tts.pause()
    await chrome.tts.speak('Queued on the page.', { volume: 0, onEvent: (e) => old.push(e.type) })
  })
  expect(await message('enqueue')).toBe('waiting')
  expect(await page.evaluate(() => chrome.permissions.remove({ permissions: ['tts'] }))).toBe(true)
  expect(await page.evaluate(() => chrome.permissions.contains({ permissions: ['tabs'] }))).toBe(true)
  await expect(voices()).rejects.toThrow(/tts permission/i)
  expect(await message('blocked')).toMatch(/tts permission/i)
  await access()
  const fresh = await message('test')
  expect(fresh[0]).toBe('accepted')
  expect(['end', 'error']).toContain(fresh.at(-1))
  expect(await message('old')).toEqual([])
  expect(await page.evaluate(() => Reflect.get(window, 'oldSpeech'))).toEqual([])
})
