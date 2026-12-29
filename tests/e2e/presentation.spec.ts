import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { movieFixture } from './movieFixture'
import { wave } from './sound'
import { addStudioProfile } from './studio'
import { test, expect, type Desktop } from './browser'

async function open(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
}
async function ask(d: Desktop, audio = false) {
  await d.guest(`window.failure=""; window.live=null
 navigator.mediaDevices.getDisplayMedia({video:true,audio:${audio}}).then(
 s=>window.live=s,e=>window.failure=e.name+" "+e.message)
 true`)
  const picker = d.page.getByRole('dialog', { name: 'Choose what to share' })
  await expect
    .poll(async () =>
      (await picker.isVisible()) ? 'prompt' : await d.guest('window.failure||String(!!window.live)'),
    )
    .toBe('prompt')
  return picker
}
test('share a browser tab and stop its tracks and clones without interrupting the microphone', async ({
  desktop: d,
}, info) => {
  await open(d)
  await d.guest('navigator.mediaDevices.getUserMedia({audio:true}).then(s=>window.mic=s);true')
  await d.page
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect(d.page.locator('.recording-dot')).toBeVisible()
  const picker = await ask(d, true)
  await expect(picker.locator('h2')).toContainText(new URL(d.url).host)
  const allow = picker.getByRole('button', { name: 'Share', exact: true })
  await expect(allow).toBeDisabled()
  const audio = picker.getByLabel('Also share tab audio')
  await expect(audio).not.toBeChecked()
  await picker.getByRole('button', { name: /Hotel de Russie/ }).click()
  await expect(allow).toBeEnabled()
  await d.page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await d.snap(info.outputPath('choose-tab.png'))
  await allow.click()
  await expect(picker).toHaveCount(0)
  await expect
    .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0].readyState'))
    .toBe('live')
  expect(await d.guest('live.getAudioTracks().length')).toBe(0)
  await d.guest(`window.parts=live.clone();window.single=parts.getVideoTracks()[0].clone()
 window.stopped=0;live.getVideoTracks()[0].onended=()=>window.stopped++
 window.film=document.createElement('video');film.srcObject=live;film.muted=true;film.play();true`)
  await expect.poll(() => d.guest('film.videoWidth')).toBeGreaterThan(240)
  const row = d.page.locator('.side-row[data-sharing]')
  await expect(row).toContainText('Hotel de Russie')
  await row.click()
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.page-frame.active[data-sharing]')).toBeVisible()
  await d.snap(info.outputPath('sharing-tab.png'))
  const stop = d.page.getByRole('button', { name: 'Stop Sharing' })
  await stop.click()
  await expect(stop).toHaveCount(0)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  expect(await read('stopped')).toBe(1)
  expect(await read('[...live.getTracks(),...parts.getTracks(),single].map(t=>t.readyState)')).toEqual([
    'ended',
    'ended',
    'ended',
  ])
  expect(await read('mic.getAudioTracks()[0].readyState')).toBe('live')
  await expect(row).toHaveCount(0)
  await expect(d.page.locator('.recording-dot')).toBeVisible()
})

test('the hover control switches the pixels on an existing call without replacing its track', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.body.style.background='rgb(220, 30, 20)'")
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest("document.body.style.background='rgb(10, 20, 230)'")
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const picker = await ask(d)
  await expect(picker.locator('input')).toHaveCount(0)
  await picker.getByRole('button', { name: /Hotel de Russie/ }).click()
  await picker.getByText('Share', { exact: true }).click()
  await expect
    .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0].readyState'))
    .toBe('live')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  await d.guest(`
    window.original=live.getVideoTracks()[0]
    window.film=document.createElement('video');film.muted=true;film.srcObject=live;film.play()
    window.pixel=()=>{
      if(original!==live.getVideoTracks()[0]||original.readyState!=='live')return 'ended'
      if(!film.videoWidth)return 'waiting'
      const c=document.createElement('canvas').getContext('2d')
      c.drawImage(film,3,3,1,1,0,0,1,1)
      const [r,g,b]=c.getImageData(0,0,1,1).data
      return r>150&&b<50?'red':b>150&&r<50?'blue':[r,g,b]
    };true`)
  const read = (script: string) =>
    d.app.evaluate(
      ({ webContents }, { id, script }) => webContents.fromId(id)!.executeJavaScript(script),
      { id, script },
    )
  await expect.poll(() => read('pixel()')).toBe('red')
  const other = d.page.locator('.side-row.tab').filter({ hasText: 'Around Rome' })
  await other.hover()
  const swap = other.getByRole('button', { name: 'Share this tab instead' })
  await expect(swap).toBeVisible()
  await d.snap(info.outputPath('switch-display.png'))
  await swap.click()
  await d.ready('Around Rome')
  await expect(d.page.locator('.side-row[data-sharing]')).toContainText('Around Rome')
  await expect.poll(() => read('pixel()')).toBe('blue')
  await read('original.stop()')
  await expect(d.page.locator('.live-share')).toHaveCount(0)
})

async function openLocal(d: Desktop, name: string, bytes: Buffer | string) {
  const path = join(d.profile, 'Downloads', name)
  await writeFile(path, bytes)
  await d.app.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [path] }
    }
  }, path)
  await d.open(pathToFileURL(path).href)
  await expect(d.page.locator('.side-row.current')).toContainText(name)
  await expect.poll(() => d.guest('location.protocol').catch(() => undefined)).toBe('arc-file:')
  return d.page
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
}

test('sharing an open local video only exposes its frames and stops on a source reload', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const bytes = Buffer.from(await movieFixture(d.page, 150))
  await openLocal(d, 'Private notes.txt', 'Local text stays private')
  const video = await openLocal(d, 'Trail #1.webm', bytes)
  await expect.poll(() => d.guest('document.querySelector("video")?.videoWidth')).toBe(160)
  await d.guest('const v=document.querySelector("video");v.muted=v.loop=true;v.play().then(()=>true)')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const picker = await ask(d, true)
  const allow = picker.getByRole('button', { name: 'Share', exact: true })
  const clip = picker.getByRole('button', { name: /Trail #1.webm/ })
  await expect(clip).toContainText('Local video')
  await expect(picker).not.toContainText('Private notes')
  await expect(picker).not.toContainText(d.profile)
  await expect(picker).not.toContainText('arc-file://')
  await expect(allow).toBeDisabled()
  await expect(picker.getByLabel('Also share tab audio')).not.toBeChecked()
  await clip.click()
  await expect(allow).toBeEnabled()
  await d.snap(info.outputPath('choose-local-video.png'))
  await allow.click()
  await expect
    .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0].readyState'))
    .toBe('live')
  expect(await d.guest('live.getAudioTracks().length')).toBe(0)
  expect(
    await d.guest('JSON.stringify(live.getTracks().map(t=>[t.id,t.label,t.getSettings()]))'),
  ).not.toMatch(/arc-file|Trail|Downloads|webm/)
  await d.guest(
    'window.film=document.createElement("video");film.srcObject=live;film.muted=true;film.play().then(()=>true)',
  )
  await expect.poll(() => d.guest('film.videoWidth')).toBeGreaterThan(240)
  await d.guest(`window.colors = new Set()
    window.sample = () => {
      const c = document.createElement('canvas').getContext('2d')
      c.drawImage(film, film.videoWidth/2, film.videoHeight/2, 1, 1, 0, 0, 1, 1)
      const [r,g,b] = c.getImageData(0,0,1,1).data
      if(Math.max(r,g,b) - Math.min(r,g,b) > 85)
        colors.add([r,g,b].map(n => Math.round(n/32)).join(','))
      return colors.size
    };true`)
  await expect.poll(() => d.guest('sample()'), { intervals: [100] }).toBeGreaterThan(1)
  await expect(d.page.locator('.side-row[data-sharing]')).toContainText('Trail #1.webm')
  await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.reload(), video)
  await expect.poll(() => d.guest('live.getVideoTracks()[0].readyState')).toBe('ended')
  await expect(d.page.locator('.side-row[data-sharing]')).toHaveCount(0)
})

test('switching a call to a local recording needs a fresh grant after the file reloads', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const video = await openLocal(d, 'Sunrise.webm', Buffer.from(await movieFixture(p, 95)))
  await expect.poll(() => d.guest('document.querySelector("video")?.videoWidth')).toBe(160)
  await openLocal(d, 'List.txt', 'This document is private')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const stale = await ask(d)
  await stale.getByRole('button', { name: /Sunrise.webm/ }).click()
  // The URL and the guest ID stay the same, but this is a new presentation surface.
  await d.app.evaluate(
    ({ webContents }, id) =>
      new Promise<void>((resolve) => {
        const source = webContents.fromId(id)!
        source.once('did-navigate', () => resolve())
        source.reload()
      }),
    video,
  )
  await stale.getByText('Share', { exact: true }).click()
  await expect.poll(() => d.guest('window.failure')).toContain('NotAllowedError')
  await expect(p.locator('.live-share')).toHaveCount(0)
  // Chromium defers the first decode of a hidden media document until it is visible.
  await p.locator('.side-row.tab').filter({ hasText: 'Sunrise.webm' }).click()
  await expect.poll(() => d.guest('document.querySelector("video")?.videoWidth')).toBe(160)
  await p.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  const picker = await ask(d, true)
  await picker.getByRole('button', { name: /Hotel de Russie/ }).click()
  await picker.getByText('Share', { exact: true }).click()
  await expect
    .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0]?.readyState'))
    .toBe('live')
  const caller = await p
    .locator('.page-frame.active webview')
    .evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
  await d.guest('window.original=live.getVideoTracks()[0];true')
  const row = (name: string) => p.locator('.side-row.tab').filter({ hasText: name })
  const swap = (name: string) => row(name).getByRole('button', { name: 'Share this tab instead' })
  await row('List.txt').hover()
  await expect(swap('List.txt')).toHaveCount(0)
  await row('Sunrise.webm').hover()
  await swap('Sunrise.webm').click()
  await expect(p.locator('.side-row[data-sharing]')).toContainText('Sunrise.webm')
  expect(
    await d.app.evaluate(
      ({ webContents }, id) =>
        webContents
          .fromId(id)!
          .executeJavaScript(
            '[original===live.getVideoTracks()[0],original.readyState,live.getAudioTracks().length]',
          ),
      caller,
    ),
  ).toEqual([true, 'live', 0])
  await p.getByRole('button', { name: 'Stop Sharing' }).click()
  await expect(p.locator('.live-share')).toHaveCount(0)
})

test('tab audio is a separate choice and the selected page supplies non-silent samples', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await d.guest('document.querySelector("audio").play().then(()=>true)')
  await expect.poll(() => d.guest('document.querySelector("audio").currentTime')).toBeGreaterThan(0)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const picker = await ask(d, true)
  await picker.getByLabel('Also share tab audio').check()
  await picker.getByRole('button', { name: /Night Train/ }).click()
  await picker.getByText('Share', { exact: true }).click()
  await audibleShare(d)
  await d.guest("location.assign('/elsewhere')")
  await d.ready('Around Rome')
  await expect(d.page.locator('.live-share')).toHaveCount(0)
  await expect(d.page.locator('[data-sharing]')).toHaveCount(0)
})

async function audibleShare(d: Desktop) {
  await expect
    .poll(() => d.guest('window.failure||window.live?.getAudioTracks()[0]?.readyState'))
    .toBe('live')
  await d.guest(`window.level=0
  const audio=live.getAudioTracks()[0]
  const samples=new MediaStreamTrackProcessor({track:audio}).readable.getReader()
  ;(async()=>{
    for(let i=0;i<350;i++){
      const {value,done}=await samples.read()
      if(done)return
      const values=new Float32Array(value.numberOfFrames)
      value.copyTo(values,{format:'f32-planar',planeIndex:0})
      value.close()
      window.level=Math.max(window.level,...values)
      if(window.level>.001)break
    }
    samples.releaseLock()
  })();true`)
  await expect.poll(() => d.guest('window.level')).toBeGreaterThan(0.001)
}

test('open audio stays in its own Profile and sharing its sound needs an explicit choice', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  await openLocal(d, 'Rehearsal.WAV', wave(60))
  await expect.poll(() => d.guest('!!document.querySelector("audio,video")')).toBe(true)
  await d.guest('document.querySelector("audio,video").play().then(()=>true)')
  await expect
    .poll(() => d.guest('document.querySelector("audio,video").currentTime'))
    .toBeGreaterThan(0)
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const other = await ask(d, true)
  await expect(other).not.toContainText('Rehearsal')
  await p.keyboard.press('Escape')
  await expect(other).toHaveCount(0)
  await p.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const picker = await ask(d, true)
  const audio = picker.getByLabel('Also share tab audio')
  await expect(audio).not.toBeChecked()
  const file = picker.getByRole('button', { name: /Rehearsal.WAV/ })
  await expect(file).toContainText('Local audio')
  await file.click()
  await audio.check()
  await picker.getByText('Share', { exact: true }).click()
  await audibleShare(d)
  expect(
    await d.guest('JSON.stringify(live.getTracks().map(t=>[t.id,t.label,t.getSettings()]))'),
  ).not.toMatch(/arc-file|Rehearsal|Downloads|WAV/)
  await d.guest('live.getTracks().forEach(t=>t.stop());true')
  await expect(d.page.locator('.live-share')).toHaveCount(0)
})

test('the source list excludes a separate private session and an abandoned request cannot survive a navigation', async ({
  desktop: d,
}) => {
  await open(d)
  const main = d.page
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await next
  await d.enter(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const picker = await ask(d)
  await expect(picker.locator('.source-list button')).toHaveCount(1)
  await expect(picker.locator('.source-list')).toContainText('Around Rome')
  await d.page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect.poll(() => d.guest('window.failure')).toContain('NotAllowedError')
  const win = await d.app.browserWindow(main)
  // With X11, both windows can briefly report focus. Let the Incognito
  // frame leave the foreground before driving a synthetic page click.
  const incognito = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.show())
  await expect
    .poll(async () => {
      const active = await win.evaluate((w) => w.isFocused() && w.isVisible())
      const previous = await incognito.evaluate((w) => w.isFocused())
      if (!active || previous) {
        await win.evaluate((w) => w.focus())
        return false
      }
      return main.locator('.app:not(.inactive)').isVisible()
    })
    .toBe(true)
  await incognito.dispose()
  await win.dispose()
  d.page = main
  await d.guestClick('h1')
  const regular = await ask(d)
  await expect(regular.locator('.source-list button')).toHaveCount(2)
  await expect(regular.locator('.source-list')).not.toContainText('Around Rome')
  await d.guest("location.assign('/postcard')")
  await d.ready('A postcard from Rome')
  await expect(regular).toHaveCount(0)
  await expect(d.page.locator('.live-share')).toHaveCount(0)
})

test('the picker defers OS enumeration, resets a selection on source change and refuses stale tabs', async ({
  desktop: d,
}) => {
  await open(d)
  // No live desktop data. Count requests, and provide a named, empty preview.
  await d.app.evaluate(({ desktopCapturer, nativeImage }) => {
    const calls: string[] = []
    Object.assign(desktopCapturer, { calls })
    desktopCapturer.getSources = async ({ types }) => {
      const kind = types[0]
      calls.push(kind)
      return [
        {
          name: 'Sample ' + kind,
          thumbnail: nativeImage.createEmpty(),
          id: kind + ':1:0',
          display_id: '1',
          appIcon: nativeImage.createEmpty(),
        },
      ]
    }
  })
  const calls = () => d.app.evaluate(({ desktopCapturer }) => Reflect.get(desktopCapturer, 'calls'))
  const picker = await ask(d, true)
  expect(await calls()).toEqual([])
  await picker.getByText('Window', { exact: true }).click()
  await picker.getByText('Sample window').click()
  await expect(picker.locator('input')).toHaveCount(0)
  await picker.getByText('Entire Screen').click()
  await expect(picker.getByText('Sample screen')).toBeVisible()
  await expect(picker.getByText('Share', { exact: true })).toBeDisabled()
  await picker.getByText('Arc Tab', { exact: true }).click()
  expect(await calls()).toEqual(['window', 'screen'])
  await picker.getByRole('button', { name: /Hotel de Russie/ }).click()
  const source = '.page-frame.sleep webview'
  await d.guest('location.assign("/elsewhere")', source)
  await expect.poll(() => d.guest('document.title', source)).toBe('Around Rome')
  await picker.getByText('Share', { exact: true }).click()
  await expect.poll(() => d.guest('window.failure')).toContain('NotAllowedError')
  await expect(d.page.locator('.live-share')).toHaveCount(0)
})

test('display hints narrow the picker and the document policy can disable it entirely', async ({
  desktop: d,
}) => {
  await open(d)
  await d.guest(`window.failure=""
    navigator.mediaDevices.getDisplayMedia({video:true,monitorTypeSurfaces:"exclude",selfBrowserSurface:"exclude",
    surfaceSwitching:"exclude"}).then(s=>window.live=s,e=>window.failure=e.name);true`)
  const picker = d.page.getByRole('dialog', { name: 'Choose what to share' })
  await expect(picker).toBeVisible()
  await expect(picker.locator('.source-list button')).toHaveCount(1)
  await expect(picker.getByText('Hotel de Russie')).toBeVisible()
  await expect(picker.getByText('Entire Screen')).toHaveCount(0)
  await picker.getByText('Hotel de Russie').click()
  await picker.getByText('Share', { exact: true }).click()
  await expect
    .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0].readyState'))
    .toBe('live')
  await d.page.locator('.side-row.current').hover()
  await expect(d.page.locator('.present-tab')).toHaveCount(0)
  await d.page.getByRole('button', { name: 'Stop Sharing' }).click()
  await d.guest("location.assign('/no-presentation')")
  await d.ready('Restricted page')
  expect(
    await d.guest('navigator.mediaDevices.getDisplayMedia({video:true}).then(()=>"active",e=>e.name)'),
  ).toBe('NotAllowedError')
  await expect(picker).toHaveCount(0)
})

// Run only on the intentionally empty, isolated Xvfb test display. Developer
// desktops and system screen recording permission prompts stay out of tests.
if (process.platform === 'linux' && process.env.ARC_TEST_VIRTUAL_SCREEN === '1') {
  test('an entire Xvfb display streams from the explicitly selected thumbnail', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const picker = await ask(d)
    await picker.getByText('Entire Screen').click()
    const screen = picker.locator('.source-list button')
    await expect(screen).toHaveCount(1)
    await expect(screen.locator('img')).toBeVisible()
    await screen.click()
    await picker.getByText('Share', { exact: true }).click()
    await expect
      .poll(() => d.guest('window.failure||window.live?.getVideoTracks()[0].readyState'))
      .toBe('live')
    await d.guest(
      "window.film=document.createElement('video');film.srcObject=live;film.muted=true;film.play();true",
    )
    await expect.poll(() => d.guest('[film.videoWidth,film.videoHeight]')).toEqual([1600, 1000])
    await expect(d.page.locator('.live-share')).toContainText('is sharing your screen')
    await expect(d.page.locator('[data-sharing]')).toHaveCount(0)
    await d.page.getByRole('button', { name: 'Stop Sharing' }).click()
    await expect.poll(() => d.guest('live.getVideoTracks()[0].readyState')).toBe('ended')
  })
}
