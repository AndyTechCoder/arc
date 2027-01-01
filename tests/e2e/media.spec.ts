import { openSiteCard, serveSites } from './siteOrigin'
import { test, expect, type Desktop, primary, mod } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { buildFixture } from './macFixture'
import { nativeCaptureAvailable, windowPixel } from './windowCapture'
import { exitVia } from './pictureExit'
import { movieFixture } from './movieFixture'
import { laptop } from './laptop'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createWorkspace } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'

const background = (d: Desktop) => d.page.locator('.page-frame.sleep webview')
const start = (d: Desktop) =>
  d.page.getByRole('button', { name: 'Getting Started', exact: true }).first().click()
async function play(d: Desktop, route = 'music', title = 'Night Train') {
  await d.open(d.url + route)
  await d.ready(title)
  await d.guest('document.querySelector("audio").play().then(()=>true)')
  await expect.poll(() => d.guest('document.querySelector("audio").currentTime')).toBeGreaterThan(0)
}

test('the mini player follows real audio, site track handlers, pause, volume, and a deliberate close', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await play(d)
  const p = d.page
  await d.guest(
    `window.next=0;navigator.mediaSession.setActionHandler('nexttrack',()=>window.next++);true`,
  )
  const stack = p.getByRole('group', { name: 'Now Playing' })
  const card = stack.locator('.mini-player')
  await expect(card).toHaveCount(0)
  const audio = p.locator('.tab-speaker')
  await expect(audio).toHaveCount(1)
  const title = p.locator('.side-row.current .row-title')
  await p.locator('.side-row.current').hover()
  await expect.poll(() => audio.boundingBox()).toMatchObject({ width: 24, height: 24 })
  const x = (await title.boundingBox())!.x
  await audio.hover()
  await d.snap(info.outputPath('tab-speaker.png'))
  expect((await title.boundingBox())!.x).toBe(x)
  const mark = audio.locator(':scope > [aria-hidden]')
  await expect.poll(() => mark.boundingBox()).toMatchObject({ width: 17.5, height: 11.5 })
  if (process.platform === 'darwin')
    await expect(mark).toHaveAttribute('data-system-symbol', 'playerTabSound')
  await audio.click()
  await expect(audio).toHaveAccessibleName('Unmute Tab')
  await expect.poll(() => mark.boundingBox()).toMatchObject({ width: 14.5, height: 13 })
  if (process.platform === 'darwin')
    await expect(mark).toHaveAttribute('data-system-symbol', 'playerTabMuted')
  await d.snap(info.outputPath('tab-muted.png'))
  expect((await title.boundingBox())!.x).toBe(x)
  await audio.click()
  await expect(audio).toHaveAccessibleName('Mute Tab')
  expect((await title.boundingBox())!.x).toBe(x)
  const transitions = await audio.evaluate((element) =>
    [null, '::before'].map((part) => {
      const css = getComputedStyle(element, part)
      return [css.transitionProperty, css.transitionDuration, css.transitionTimingFunction]
    }),
  )
  expect(transitions).toEqual([
    ['color', '0.1s', 'ease-out'],
    ['background-color', '0.1s', 'ease-out'],
  ])
  await start(d)
  await expect(card).toBeVisible()
  await expect.poll(() => card.boundingBox()).toEqual({ x: 8, y: 557, width: 212, height: 33 })
  await expect(card.getByLabel('Previous Track')).toBeDisabled()
  await expect(card.getByLabel('Next Track')).toBeEnabled()
  await d.snap(info.outputPath('mini-player.png'))
  await card.hover()
  await expect.poll(() => card.boundingBox()).toEqual({ x: 8, y: 524.5, width: 212, height: 65.5 })
  await expect(card.locator('.track-title')).toHaveText('Night Train')
  await card.getByLabel('Next Track').click()
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  await expect.poll(() => read('window.next')).toBe(1)
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('document.querySelector("audio").paused')).toBe(true)
  await expect(card.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await card.getByLabel('Adjust Tab Volume').click()
  await expect.poll(() => card.boundingBox()).toEqual({ x: 8, y: 491.5, width: 212, height: 98.5 })
  const slider = card.getByRole('slider')
  const volume = card.getByLabel('Adjust Tab Volume')
  expect(
    await volume.evaluate((el) => {
      const hover = getComputedStyle(el, '::before')
      return [hover.width, hover.height]
    }),
  ).toEqual(['24px', '23px'])
  await slider.press('Home')
  await expect.poll(() => read('document.querySelector("audio").volume')).toBe(0)
  await slider.press('End')
  await slider.press('ArrowLeft')
  await expect.poll(() => read('document.querySelector("audio").volume')).toBe(0.99)
  await slider.click({ position: { x: 62, y: 3 } })
  await expect.poll(() => read('document.querySelector("audio").volume')).toBeLessThan(0.4)
  await d.snap(info.outputPath('mini-volume.png'))
  await card.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(() => read('document.querySelector("audio").paused')).toBe(false)
  await card.getByLabel('Close Mini Player').click()
  await expect(stack).toHaveCount(0)
  await expect.poll(() => read('document.querySelector("audio").paused')).toBe(true)
  await expect(background(d)).toHaveCount(1)
  await expect(stack).toHaveCount(0)
})

test('the latest three media cards unfold upward and retain a paused session', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await play(d)
  await play(d, 'radio', 'The Radio Club')
  await play(d, 'podcast', 'Library Hours')
  await start(d)
  const p = d.page
  const cards = p.locator('.mini-player')
  await expect(cards).toHaveCount(3)
  const rects = () =>
    cards.evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height]
      }),
    )
  await expect.poll(rects).toEqual([
    [8, 557, 212, 33],
    [13, 550, 202, 33],
    [18, 543, 192, 33],
  ])
  await d.snap(info.outputPath('mini-deck.png'))
  await p.mouse.move(102, 574)
  await expect.poll(rects).toEqual([
    [8, 524.5, 212, 65.5],
    [8, 454, 212, 65.5],
    [8, 383.5, 212, 65.5],
  ])
  await expect(cards.locator('.track-title')).toHaveText([
    'Library Hours',
    'The Radio Club',
    'Night Train',
  ])
  await cards.nth(1).getByLabel('Pause').click()
  await expect(cards.nth(1).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await d.snap(info.outputPath('mini-stack.png'))
  await p.mouse.move(715, 404)
  await expect.poll(rects).toEqual([
    [8, 557, 212, 33],
    [13, 550, 202, 33],
    [18, 543, 192, 33],
  ])
  await cards.first().getByLabel('Back to Tab').click()
  await d.ready('Library Hours')
  await expect(cards).toHaveCount(2)
})

test('a paused track stays on the shelf until I visit it and leave it paused', async ({
  desktop: d,
}) => {
  await d.skip()
  await play(d)
  const p = d.page
  const card = p.locator('.mini-player')
  await d.guest("document.querySelector('audio').pause()")
  await start(d)
  await expect(background(d)).toHaveCount(1)
  await expect(card).toHaveCount(0)
  await d.guest("document.querySelector('audio').play().then(()=>true)", '.page-frame.sleep webview')
  await card.hover()
  await card.getByLabel('Pause', { exact: true }).click()
  await expect(card.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await card.getByLabel('Back to Tab').click()
  await d.ready('Night Train')
  expect(await d.guest("document.querySelector('audio').paused")).toBe(true)
  await start(d)
  await expect(background(d)).toHaveCount(1)
  await expect(card).toHaveCount(0)
})

test('the folded audio transport keeps its five control centres at the measured 298 point sidebar width', async ({
  desktop: d,
}, info) => {
  const workspace = createWorkspace()
  workspace.onboarded = true
  workspace.settings.sidebarWidth = 298
  workspace.settings.appearance = 'dark'
  workspace.spaces[0].theme = { ...emptyTheme, appearance: 'dark' }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(workspace))
  await d.launch()
  const p = d.page
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== 298) {
    const rect = (await grip.boundingBox())!
    const x = rect.x + rect.width / 2
    await p.mouse.move(x, 185)
    await p.mouse.down()
    await p.mouse.move(x + 298 - width, 185, { steps: 4 })
    await p.mouse.up()
    await expect(grip).toHaveAttribute('aria-valuenow', '298')
  }
  await play(d)
  await start(d)
  await p.mouse.move(660, 300)
  const card = p.locator('.mini-player')
  await expect.poll(async () => (await card.boundingBox())?.height).toBe(33)
  await d.snap(info.outputPath('player-298.png'))
  const bounds = (await card.boundingBox())!
  expect([bounds.x, bounds.width, bounds.height]).toEqual([8, 282, 33])
  const controls = card.locator('.playback-buttons > button')
  const centres = () =>
    controls.evaluateAll((els) =>
      els.map((el) => {
        const { x, width } = el.getBoundingClientRect()
        return x + width / 2
      }),
    )
  const positions = await centres()
  if (process.platform === 'darwin')
    expect(
      await controls
        .locator('[data-system-symbol]')
        .evaluateAll((icons) => icons.map((icon) => icon.getAttribute('data-system-symbol'))),
    ).toEqual(['playerPrevious', 'playerPause', 'playerNext', 'playerHigh'])
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const session = await p.context().newCDPSession(p)
    try {
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1024,
        height: 640,
        deviceScaleFactor: 2,
        mobile: false,
      })
      await p.waitForFunction(() => devicePixelRatio === 2)
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 543, width: 298, height: 97, scale: 1 },
      })
      await writeFile(info.outputPath('player-298-2x.png'), Buffer.from(data, 'base64'))
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  }
  expect(positions).toEqual([30, 91, 149, 207, 268])
  await card.hover()
  await card.getByLabel('Pause', { exact: true }).click()
  await expect(card.getByLabel('Play', { exact: true })).toBeVisible()
  expect(await centres()).toEqual(positions)
  await expect(controls.last()).toHaveCSS('width', '24px')
  await card.getByLabel('Adjust Tab Volume').click()
  await expect(card.getByLabel('Tab Volume', { exact: true })).toBeVisible()
  expect(await centres()).toEqual(positions)
  await d.snap(info.outputPath('player-paused-298.png'))
})

test('the Mini Player title follows the top edge and folds behind its fixed transport', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await play(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await start(d)
  await p.mouse.move(660, 300)
  const card = p.locator('.mini-player')
  await expect.poll(async () => (await card.boundingBox())?.height).toBe(33)
  await card.evaluate((el) => {
    const title = el.querySelector('.track-title')!
    const controls = el.querySelector('.playback-buttons')!
    el.addEventListener('transitionrun', (e) => {
      if (e.target !== el || !(e instanceof TransitionEvent) || e.propertyName !== 'height') return
      const group = el.parentElement!
      const expanding = group.classList.contains('open')
      const motions = group
        .getAnimations({ subtree: true })
        .filter(
          (a) =>
            a instanceof CSSTransition &&
            (a.transitionProperty === 'height' ||
              (a.effect instanceof KeyframeEffect && a.effect.target === title)),
        )
      for (const motion of motions) motion.pause()
      const points = [0, 25, 60, 100].map((ms) => {
        for (const motion of motions) motion.currentTime = ms
        const rect = el.getBoundingClientRect()
        return {
          height: rect.height,
          offset: title.getBoundingClientRect().top - rect.top,
          bottom: controls.getBoundingClientRect().bottom,
          opacity: Number(getComputedStyle(title).opacity),
        }
      })
      for (const motion of motions) motion.finish()
      el.setAttribute(expanding ? 'data-unfold' : 'data-fold', JSON.stringify(points))
    })
  })
  const sample = async (direction: string) => {
    await expect(card).toHaveAttribute('data-' + direction, /height/)
    const points = JSON.parse((await card.getAttribute('data-' + direction))!) as Array<{
      height: number
      offset: number
      bottom: number
      opacity: number
    }>
    for (const point of points) {
      expect(point.offset).toBe(0.75)
      expect(point.bottom).toBeCloseTo(590, 1)
    }
    return points
  }
  await card.hover()
  const open = await sample('unfold')
  expect(open[1].opacity).toBeCloseTo(0.12, 2)
  expect(open[2].opacity).toBeCloseTo(0.38, 2)
  expect(open[3].opacity).toBeCloseTo(0.72, 2)
  expect(open[3].height).toBeGreaterThan(60)
  expect(open[3].height).toBeLessThan(62)
  await expect
    .poll(() => card.getByLabel('Close Mini Player').boundingBox())
    .toMatchObject({ width: 24, height: 24 })
  await expect
    .poll(() => card.getByLabel('Adjust Tab Volume').boundingBox())
    .toMatchObject({ width: 24, height: 24 })
  await d.snap(info.outputPath('player-expanded.png'))
  await p.mouse.move(660, 300)
  const closed = await sample('fold')
  expect(closed[1].opacity).toBeLessThan(0.5)
  expect(closed[1].opacity).toBeGreaterThan(0.3)
  expect(closed[2].opacity).toBeLessThan(0.15)
  expect(closed[3].opacity).toBeLessThan(0.07)
  expect(closed[3].height).toBeCloseTo(98.5 - open[3].height, 1)
})

test('a short looping notification does not become a mini player', async ({ desktop: d }) => {
  await d.skip()
  await play(d, 'ding', 'Notification')
  await d.guest('document.querySelector("audio").loop=true')
  await start(d)
  await expect(d.page.locator('.tab-speaker')).toBeVisible()
  await expect(d.page.locator('.mini-player')).toHaveCount(0)
  await expect
    .poll(() => d.guest('document.querySelector("audio").paused', '.page-frame.sleep webview'))
    .toBe(false)
})

test('a simulated call shows capture controls only while its tracks are live', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  const p = d.page
  const card = p.locator('.mini-player')
  const prompt = p.locator('.permission')
  const tab = (await d.snapshot()).spaces[0].activeId!
  const protectedIds = () => p.evaluate(() => window.arc.request('protectedTabs', undefined))
  const row = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  const dot = row.locator('.recording-dot')
  const icon = row.locator('.row-icon')
  // Wait for the new row's insertion animation to reach its actual x.
  // Even the last fraction of a frame moves the baseline by 0.03 pt.
  const iconX = () => icon.boundingBox().then((box) => box?.x)
  await expect.poll(iconX).toBe(16)
  await d.guest(`
    window.callResult='waiting'
    navigator.mediaDevices.getUserMedia({audio:true,video:true}).then(stream=>{
      window.call=stream;window.callResult='ok'
    },e=>window.callResult=e.name);true`)
  await expect(prompt).toBeVisible()
  await expect(dot).toHaveCount(0)
  await prompt.getByText('Allow', { exact: true }).click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('window.callResult')).toBe('ok')
  await expect(dot).toBeVisible()
  await expect.poll(() => dot.boundingBox()).toMatchObject({ width: 7, height: 7, x: 18 })
  await expect.poll(iconX).toBe(30)
  await expect(dot).toHaveCSS('animation-duration', '0.75s')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(dot).toHaveCSS('animation-iteration-count', '1')
  await expect(dot).toBeVisible()
  await p.emulateMedia({ reducedMotion: null })
  await start(d)
  await expect(card).toBeVisible()
  await expect(card.locator('.playback-buttons button')).toHaveCount(3)
  const mic = card.getByLabel('Toggle Microphone')
  const cam = card.getByLabel('Toggle Camera')
  await expect(mic).toBeDisabled()
  await expect(cam).toBeDisabled()
  if (process.platform === 'darwin') {
    await expect(mic.locator('[data-system-symbol="playerMicrophone"]')).toBeVisible()
    await expect(cam.locator('[data-system-symbol="playerCamera"]')).toBeVisible()
  }
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  await read(`
    const session=navigator.mediaSession
    session.setActionHandler("togglemicrophone",()=>{
      const track=window.call.getAudioTracks()[0]
      track.enabled=!track.enabled
      session.setMicrophoneActive(track.enabled)
    })
    session.setActionHandler("togglecamera",()=>{
      const track=window.call.getVideoTracks()[0]
      track.enabled=!track.enabled
      session.setCameraActive(track.enabled)
    });true`)
  await expect(mic).toBeEnabled()
  await expect(cam).toBeEnabled()
  await mic.click()
  await expect(mic).toHaveAttribute('aria-pressed', 'false')
  expect(await read('call.getAudioTracks()[0].enabled')).toBe(false)
  await d.snap(info.outputPath('mini-call.png'))
  await cam.click()
  await expect(cam).toHaveAttribute('aria-pressed', 'false')
  expect(await read('call.getVideoTracks()[0].enabled')).toBe(false)
  if (process.platform === 'darwin') {
    await expect(mic.locator('[data-system-symbol="playerMicrophoneOff"]')).toBeVisible()
    await expect(cam.locator('[data-system-symbol="playerCameraOff"]')).toBeVisible()
  }
  await expect(dot).toBeVisible()
  await expect.poll(protectedIds).toContain(tab)
  await read(
    'window.more=call.clone();window.mic=more.getAudioTracks()[0].clone();call.getTracks().forEach(t=>t.stop());more.getTracks().forEach(t=>t.stop());true',
  )
  await expect(dot).toBeVisible()
  await expect(card).toBeVisible()
  await read('mic.stop()')
  await expect(card).toHaveCount(0)
  await expect(dot).toHaveCount(0)
  await expect.poll(protectedIds).not.toContain(tab)
  await expect.poll(iconX).toBe(16)
})

async function inPicture(d: Desktop) {
  return background(d).evaluate((el: Electron.WebviewTag) =>
    el.executeJavaScript('!!document.pictureInPictureElement', false),
  )
}
async function film(
  d: Desktop,
  mode?: 'allowed' | 'denied' | 'secure',
  shadow?: 'open' | 'closed',
  address?: string,
) {
  await d.skip()
  const embedded = mode === 'secure' ? undefined : mode
  await d.open(mode === 'secure' ? await serveSites(d, address) : d.url)
  await d.ready('Hotel de Russie')
  await d.guest(`(async()=>{
    let doc=document
    if (${!!embedded}) {
      for (let depth=0;depth<2;depth++) {
        const frame=doc.createElement('iframe')
        frame.srcdoc='<body></body>'
        if (depth && ${embedded === 'denied'}) frame.allow="picture-in-picture 'none'"
        await new Promise(resolve=>{ frame.onload=resolve;doc.body.append(frame) })
        doc=frame.contentDocument
      }
    }
    const c=doc.createElement('canvas')
    c.width=300;c.height=166
    const context=c.getContext('2d')
    context.fillStyle='#7dabc9'
    window.tint = color => { context.fillStyle = color }
    const film=doc.createElement('video')
    window.movie=film
    film.muted=true
    film.controls=true
    film.srcObject=c.captureStream(10)
    if (${!!shadow}) {
      const host=window.shadowHost=doc.createElement('section')
      const inner=doc.createElement('div')
      doc.body.append(host)
      host.attachShadow({mode:'${shadow}'}).append(inner)
      inner.attachShadow({mode:'open'}).append(film)
    } else doc.body.appendChild(film)
    setInterval(()=>context.fillRect(0,0,300,166),95)
    await film.play()
    return true
  })()`)
  await expect.poll(() => d.guest('window.movie.videoWidth')).toBe(300)
}

async function openWindowVideo(d: Desktop, direct = false) {
  await d.skip()
  const p = d.page
  if (direct) {
    const wait = d.app.waitForEvent('window')
    await p.keyboard.press(mod + '+Comma')
    const settings = await wait
    await settings.getByRole('tab', { name: 'Links' }).click()
    const little = settings.getByRole('switch', { name: 'Links from other apps open in Little Arc' })
    await little.click()
    await expect(little).toHaveAttribute('aria-checked', 'false')
    await settings.close()
  }
  await d.open('arc://settings/system')
  const auto = p.getByRole('switch', { name: 'Enable Picture in Picture when you leave a video tab' })
  const over = p.getByRole('switch', { name: 'Use Picture in Picture over other apps' })
  await expect(over).toHaveAttribute('aria-checked', 'false')
  await auto.click()
  await expect(over).toBeDisabled()
  await auto.click()
  await over.click()
  await expect(over).toHaveAttribute('aria-checked', 'true')
  await d.open()
  await d.ready('Hotel de Russie')
  // Use a real encoded movie. Live capture streams use a different policy.
  const movie = Array.from(await movieFixture('long'))
  await d.guest(`(async()=>{
    const video = window.movie = document.createElement('video')
    video.muted = video.loop = video.controls = true
    video.src = URL.createObjectURL(new Blob([new Uint8Array(${JSON.stringify(movie)})], {type:'video/webm'}))
    document.body.appendChild(video)
    await video.play()
    window.entries = window.returns = 0
    video.addEventListener('enterpictureinpicture', () => ++entries)
    video.addEventListener('leavepictureinpicture', () => ++returns)
    return true
  })()`)
  await expect.poll(() => d.guest('movie.currentTime')).toBeGreaterThan(0.35)
  const id = await p
    .locator('.page-frame.active webview')
    .evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
  const floating = () =>
    d.app.evaluate(
      ({ webContents }, id) =>
        webContents.fromId(id)!.executeJavaScript('document.pictureInPictureElement === movie'),
      id,
    )
  const win = await d.app.browserWindow(p)
  return { win, floating }
}

test('window Picture in Picture follows a hidden video and leaves a manual player alone', async ({
  desktop: d,
}) => {
  const { win, floating } = await openWindowVideo(d)
  try {
    await win.evaluate((w) => {
      w.hide()
      w.show()
    })
    await d.page.waitForTimeout(425)
    expect(await d.guest('entries')).toBe(0)
    await win.evaluate((w) => w.hide())
    await expect.poll(floating).toBe(true)
    await win.evaluate((w) => w.show())
    await expect.poll(floating).toBe(false)
    expect(await d.guest('movie.paused')).toBe(false)
    await d.guest('movie.requestPictureInPicture().then(()=>true)')
    await win.evaluate((w) => w.hide())
    await d.page.waitForTimeout(450)
    await win.evaluate((w) => w.show())
    await d.page.waitForTimeout(350)
    expect(await floating()).toBe(true)
    expect(await d.guest('entries')).toBe(2)
    await d.guest('document.exitPictureInPicture().then(()=>true)')
    await d.guest('movie.pause()')
    await win.evaluate((w) => w.hide())
    await d.page.waitForTimeout(500)
    expect(await floating()).toBe(false)
  } finally {
    await win.evaluate((w) => w.show())
    await win.dispose()
  }
})

function coverWithAnotherApp(d: Desktop, bounds: Electron.Rectangle) {
  const path = join(d.profile, 'video-cover')
  execFileSync('xcrun', [
    'clang',
    '-fobjc-arc',
    '-framework',
    'AppKit',
    'tests/mac/videoCover.m',
    '-o',
    path,
  ])
  const { x, y, width, height } = bounds
  const cover = spawn(path, [x, y, width, height].map(String))
  const ended = once(cover, 'close')
  return async () => {
    cover.stdin.end()
    expect((await ended)[0]).toBe(0)
  }
}

function frameReader(d: Desktop, path = buildFixture(d)) {
  return async () =>
    d.app.evaluate((_electron, path) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return JSON.parse(req(path).videoFrames()) as Array<{
        kind: string
        id: number
        level: number
        parent: number
        shadow: boolean
        nonactivating: boolean
        visible: boolean
        occluded: boolean
        hosted: boolean
        active: boolean
        role: string
        key: boolean
        main: boolean
        x: number
        y: number
        width: number
        height: number
      }>
    }, path)
}

// The controls can have a DOM and a width before AppKit attaches them
// to the actual video. Read the initial anchor from the first matched
// pair. AppKit measures y from the lower left of the display.
async function attachedVideoFrames(frames: ReturnType<typeof frameReader>, id: number) {
  const pair = async () => {
    const rows = await frames()
    const child = rows.find((w) => w.id === id)
    const parent = rows.find((w) => w.hosted && w.visible)
    if (!child || !parent) return []
    return [child, parent].map((w) => [w.width, w.height, w.x + w.width, w.y + w.height])
  }
  let initial: number[] = []
  await expect
    .poll(async () => {
      const [controls, player] = await pair()
      if (!controls || !player || controls.some((value, i) => player[i] !== value)) return
      initial = controls
      return controls.slice(0, 2)
    })
    .toEqual([360, 199])
  return { pair, initial }
}

test('window Picture in Picture stays over an outside link in Little Arc until the movie window returns', async ({
  desktop: d,
}) => {
  const { win, floating } = await openWindowVideo(d)
  const main = d.page
  let uncover: (() => Promise<void>) | undefined
  let covered = () => win.evaluate((w) => !w.isVisible())
  try {
    if (process.platform === 'darwin') {
      // A regular window from another app can be raised independently of
      // our panels. The movie window stays ordered in, but fully occluded.
      const id = await win.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
      const frames = frameReader(d)
      covered = async () => (await frames()).some((w) => w.id === id && w.visible && w.occluded)
      uncover = coverWithAnotherApp(d, await win.evaluate((w) => w.getBounds()))
    } else {
      await win.evaluate((w) => w.hide())
      uncover = () => win.evaluate((w) => w.show())
    }
    await expect.poll(floating).toBe(true)
    await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(false)
    await expect.poll(covered).toBe(true)
    const little = () => d.app.windows().find((w) => w !== main && w.url().endsWith('/index.html'))
    await d.app.evaluate(
      ({ app }, url) => app.emit('open-url', { preventDefault() {} }, url),
      d.url + 'next',
    )
    await expect.poll(() => little()?.isClosed()).toBe(false)
    const page = little()!
    await expect(page.locator('.little-toolbar')).toBeVisible()
    d.page = page
    await d.ready('Italian Gardens')
    d.page = main
    expect(await covered()).toBe(true)
    expect(await floating()).toBe(true)
    expect(await d.guest('entries')).toBe(1)
    expect(await d.guest('movie.paused')).toBe(false)
    const reveal = uncover
    uncover = undefined
    await reveal()
    await expect.poll(covered).toBe(false)
    await expect.poll(floating).toBe(false)
    expect(await d.guest('entries')).toBe(1)
    expect(await d.guest('movie.paused')).toBe(false)
  } finally {
    d.page = main
    await uncover?.()
    await win.dispose()
  }
})

for (const delivery of ['promoting a Little Arc link', 'receiving a direct outside link']) {
  test(
    delivery + ' leaves the movie in Picture in Picture until its own tab is visible',
    async ({ desktop: d }) => {
      const promote = delivery.startsWith('promoting')
      const { win, floating } = await openWindowVideo(d, !promote)
      const main = d.page
      try {
        await win.evaluate((w) => w.hide())
        await expect.poll(floating).toBe(true)
        const little = () => d.app.windows().find((w) => w !== main && w.url().endsWith('/index.html'))
        await d.app.evaluate(
          ({ app }, url) => app.emit('open-url', { preventDefault() {} }, url),
          d.url + 'next',
        )
        if (promote) {
          await expect.poll(() => little()?.isClosed()).toBe(false)
          d.page = little()!
          await d.ready('Italian Gardens')
          await d.guest("window.note = 'Check the opening hours'")
          expect(await floating()).toBe(true)
          const closed = d.page.waitForEvent('close')
          await d.page.locator('.open-in button').first().click()
          await closed
          d.page = main
        }
        await expect.poll(() => win.evaluate((w) => w.isVisible())).toBe(true)
        await d.ready('Italian Gardens')
        if (promote && process.env.ARC_NATIVE_PAGES !== '0')
          expect(await d.guest('window.note')).toBe('Check the opening hours')
        expect(await floating()).toBe(true)
        await main.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
        await d.ready('Hotel de Russie')
        await expect.poll(floating).toBe(false)
        await expect.poll(() => d.guest('[entries,returns,movie.paused]')).toEqual([1, 1, false])
      } finally {
        d.page = main
        await win.evaluate((w) => w.show())
        await win.dispose()
      }
    },
  )
}

test('window Picture in Picture returns after a failed file open only while the movie is uncovered', async ({
  desktop: d,
}) => {
  const { win, floating } = await openWindowVideo(d, true)
  const missing = async () => {
    await d.app.evaluate(
      ({ app }, file) => app.emit('open-file', { preventDefault() {} }, file),
      join(d.profile, 'Missing.pdf'),
    )
    await expect.poll(() => win.evaluate((w) => w.isVisible())).toBe(true)
  }
  try {
    await win.evaluate((w) => w.hide())
    await expect.poll(floating).toBe(true)
    await missing()
    // A second app covers the same movie again while the file is opening.
    await win.evaluate((w) => w.hide())
    await d.page.waitForTimeout(1400)
    expect(await floating()).toBe(true)
    expect(await d.guest('[entries,returns]')).toEqual([1, 0])
    await missing()
    await expect.poll(floating).toBe(false)
    expect(await d.guest('[entries,returns,movie.paused]')).toEqual([1, 1, false])
  } finally {
    await win.evaluate((w) => w.show())
    await win.dispose()
  }
})

test('window Picture in Picture excludes a live capture even with automatic entry enabled', async ({
  desktop: d,
}) => {
  await film(d)
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['settings', 'pictureOnAppSwitch'], value: true },
    ])
  })
  await expect.poll(async () => (await d.snapshot()).settings.pictureOnAppSwitch).toBe(true)
  await d.guest(
    "window.entries=0; movie.addEventListener('enterpictureinpicture', () => ++entries);true",
  )
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.hide())
  await d.page.waitForTimeout(600)
  await win.evaluate((w) => w.show())
  await win.dispose()
  expect(await d.guest('entries')).toBe(0)
  expect(await d.guest('movie.paused')).toBe(false)
  await start(d)
  await expect.poll(() => inPicture(d)).toBe(true)
})

test('picture in picture follows a video two same-origin frames deep and comes back inline', async ({
  desktop: d,
}) => {
  await film(d, 'allowed')
  const pip = '!!movie.ownerDocument.pictureInPictureElement'
  expect(await d.guest('movie.ownerDocument.pictureInPictureEnabled')).toBe(true)
  await start(d)
  await expect.poll(() => d.guest(pip, '.page-frame.sleep webview')).toBe(true)
  await expect(d.page.locator('.mini-player')).toHaveCount(0)
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest(pip)).toBe(false)
  expect(await d.guest('movie.paused')).toBe(false)
})

test('automatic picture in picture returns a video through nested open shadow roots', async ({
  desktop: d,
}) => {
  await film(d, 'allowed', 'open')
  const pip = 'movie.getRootNode().pictureInPictureElement === movie'
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  await expect.poll(() => read(pip)).toBe(true)
  await expect(d.page.locator('.mini-player')).toHaveCount(0)
  if (process.platform === 'darwin') {
    const controls = () => d.app.windows().find((w) => w.url().endsWith('/picture.html'))
    await expect.poll(() => !!controls()).toBe(true)
    await controls()!.getByRole('button', { name: 'Pause' }).click()
    await expect.poll(() => read('movie.paused')).toBe(true)
    await controls()!.getByRole('button', { name: 'Play', exact: true }).click()
    await expect.poll(() => read('movie.paused')).toBe(false)
  }
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest(pip)).toBe(false)
  expect(await d.guest('movie.paused')).toBe(false)
})

test('the Mini Player can pause an autoplaying song inside an open shadow root', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`window.holder=document.createElement('section')
    document.body.append(holder)
    window.song=document.createElement('audio')
    holder.attachShadow({mode:'open'}).append(song)
    song.autoplay=true
    song.src='/long.wav'
    true`)
  await expect.poll(() => d.guest('song.currentTime')).toBeGreaterThan(0)
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const card = d.page.locator('.mini-player')
  await expect(card).toBeVisible()
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('song.paused')).toBe(true)
  await read('document.body.append(song);holder.remove();song.volume=0.4;true')
  await card.hover()
  await card.getByLabel('Adjust Tab Volume').click()
  await expect(card.getByRole('slider')).toHaveValue('0.4')
  await read('song.remove();true')
  await expect(card).toHaveCount(0)
})

test('the picture command leaves a closed shadow root alone', async ({ desktop: d }) => {
  await film(d, undefined, 'closed')
  await applicationAction(d, 'pictureInPicture')
  await expect(
    d.page.getByText('Picture in Picture is unavailable on this page.', { exact: true }),
  ).toBeVisible()
  expect(await d.guest('!!movie.getRootNode().pictureInPictureElement')).toBe(false)
  expect(await d.guest('movie.paused')).toBe(false)
})

test('the Mini Player follows an open shadow root without overriding a frame policy', async ({
  desktop: d,
}) => {
  await film(d, 'denied', 'open')
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const card = d.page.locator('.mini-player')
  await expect(card).toBeVisible()
  await card.hover()
  await expect(card.getByLabel('Open Picture in Picture')).toHaveCount(0)
  expect(await read('!!movie.ownerDocument.pictureInPictureElement')).toBe(false)
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('movie.paused')).toBe(true)
  await read('shadowHost.remove(); true')
  await expect(card).toHaveCount(0)
})

test('a frame’s Picture in Picture policy stays in force while the Mini Player can still pause it', async ({
  desktop: d,
}) => {
  await film(d, 'denied')
  expect(await d.guest('movie.ownerDocument.pictureInPictureEnabled')).toBe(false)
  await start(d)
  const card = d.page.locator('.mini-player')
  await card.hover()
  await expect(card.getByLabel('Open Picture in Picture')).toHaveCount(0)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  expect(await read('!!movie.ownerDocument.pictureInPictureElement')).toBe(false)
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('movie.paused')).toBe(true)
})
test('an explicit picture-in-picture request opens the background video and retires its card', async ({
  desktop: d,
}) => {
  await film(d, 'secure')
  await d.guest("document.querySelector('video').disablePictureInPicture=true")
  const p = d.page
  await openSiteCard(d)
  await p.getByRole('switch', { name: 'Automatic Picture-in-Picture' }).click()
  await p.keyboard.press('Escape')
  await start(d)
  const card = p.locator('.mini-player')
  await expect(card).toBeVisible()
  await card.hover()
  await card.getByLabel('Open Picture in Picture').click()
  await expect.poll(() => inPicture(d)).toBe(true)
  await expect(card).toHaveCount(0)
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('!!document.pictureInPictureElement')).toBe(true)
  await d.guest('document.exitPictureInPicture().then(()=>true)')
  await expect.poll(() => d.guest("document.querySelector('video').disablePictureInPicture")).toBe(true)
  await start(d)
  await expect(card).toBeVisible()
})
test('automatic picture in picture follows the visible video tab and comes back to it', async ({
  desktop: d,
}) => {
  await film(d)
  // A tab change may come minutes after the visitor pressed Play. Ask the
  // page without giving it a fresh transient user gesture in the test.
  await expect
    .poll(
      () =>
        d.page
          .locator('.page-frame.active webview')
          .evaluate((el: Electron.WebviewTag) =>
            el.executeJavaScript('navigator.userActivation.isActive', false),
          ),
      { timeout: 10000 },
    )
    .toBe(false)
  await start(d)
  await expect.poll(() => inPicture(d)).toBe(true)
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('!!document.pictureInPictureElement')).toBe(false)
})

test('returning before a video answers the Picture in Picture check cancels the entry', async ({
  desktop: d,
}) => {
  await film(d)
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((view: Electron.WebviewTag) => view.getWebContentsId())
  await d.guest(`window.changes = []
    for (const name of ['enterpictureinpicture', 'leavepictureinpicture'])
      movie.addEventListener(name, () => changes.push(name))`)
  // Deliver a real positive result late, without sleeping or making the
  // video page unresponsive. Count requests made with user activation.
  const gate = await d.app.evaluateHandle(({ webContents }, id) => {
    const guest = webContents.fromId(id)!
    const execute = guest.executeJavaScriptInIsolatedWorld
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    let waiting = false,
      activated = 0
    guest.executeJavaScriptInIsolatedWorld = async function (world, code, gesture) {
      if (world === 218 && gesture) activated++
      const result = await execute.call(this, world, code, gesture)
      if (world === 218 && !gesture && result === true) {
        waiting = true
        await blocked
      }
      return result
    }
    return {
      waiting: () => waiting,
      resume: async () => {
        release()
        await new Promise<void>((resolve) => setImmediate(resolve))
        return activated
      },
      reset: () => {
        guest.executeJavaScriptInIsolatedWorld = execute
        release()
      },
    }
  }, id)
  const home = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  try {
    await start(d)
    await expect.poll(() => gate.evaluate((state) => state.waiting())).toBe(true)
    await home.click()
    await d.ready('Hotel de Russie')
    await expect(home).toHaveClass(/current/)
    expect(await gate.evaluate((state) => state.resume())).toBe(0)
  } finally {
    await gate.evaluate((state) => state.reset())
    await gate.dispose()
  }
  // The next real switch must still open and close one automatic player.
  await start(d)
  await expect.poll(() => inPicture(d)).toBe(true)
  await home.click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('changes')).toEqual(['enterpictureinpicture', 'leavepictureinpicture'])
})

test('automatic picture in picture floats only the playing opted-out video and restores its exact attribute', async ({
  desktop: d,
}) => {
  await film(d)
  await d.guest(`const playing = document.querySelector('video')
    playing.setAttribute('disablePictureInPicture', 'inline-by-default')
    const idle = document.createElement('video')
    idle.setAttribute('disablepictureinpicture', 'unrelated')
    document.body.append(idle)
    window.changed = 0
    new MutationObserver(() => window.changed++).observe(idle, { attributes: true })
    true`)
  await d.page.evaluate(() => {
    new MutationObserver((changes, observer) => {
      for (const change of changes) {
        for (const item of change.addedNodes) {
          if (
            item instanceof Element &&
            (item.matches('.mini-player') || item.querySelector('.mini-player'))
          ) {
            document.body.setAttribute('data-flash', 'true')
            observer.disconnect()
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true })
  })
  await start(d)
  await expect.poll(() => inPicture(d)).toBe(true)
  await expect(d.page.locator('body')).not.toHaveAttribute('data-flash', 'true')
  const here = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  await here.click()
  await d.ready('Hotel de Russie')
  const flag = "document.querySelector('video').getAttribute('disablepictureinpicture')"
  await expect.poll(() => d.guest(flag)).toBe('inline-by-default')
  expect(await d.guest('!!document.pictureInPictureElement')).toBe(false)
  expect(await d.guest("document.querySelector('video').paused")).toBe(false)
  await d.guest("document.querySelector('video').pause(); true")
  await start(d)
  await expect(d.page.locator('.mini-player')).toHaveCount(0)
  expect(await inPicture(d)).toBe(false)
  await here.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest(flag)).toBe('inline-by-default')
  expect(await d.guest('window.changed')).toBe(0)
})

for (const how of ['exits Picture in Picture', 'discards the player']) {
  test(
    'automatic picture in picture follows a replacement video when the site ' + how,
    async ({ desktop: d }) => {
      await film(d)
      const here = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
      const visible = () => d.guest('!!document.pictureInPictureElement')
      await start(d)
      await expect.poll(() => inPicture(d)).toBe(true)
      // A player may replace the element, source and URL while still in
      // the same document. Do not grant transient activation for autoplay.
      const exit = how === 'exits Picture in Picture'
      await background(d).evaluate(
        (view: Electron.WebviewTag, exit) =>
          view.executeJavaScript(
            `(async () => {
      const old = document.querySelector('video')
      const next = document.createElement('video')
      next.id='next-episode'
      next.muted = true
      next.srcObject=old.srcObject.clone()
      if(${exit}) await document.exitPictureInPicture()
      old.replaceWith(next)
      old.srcObject.getTracks().forEach(track=>track.stop())
      old.srcObject=null
      old.load()
      history.replaceState({}, '', '?episode=2')
      await next.play()
      return true
    })()`,
            false,
          ),
        exit,
      )
      await expect.poll(() => inPicture(d)).toBe(false)
      await here.click()
      await d.ready('Hotel de Russie')
      await expect.poll(() => d.guest('document.querySelector("video").videoWidth')).toBe(300)
      for (let visit = 0; visit < 2; visit++) {
        await start(d)
        await expect
          .poll(() =>
            background(d).evaluate((view: Electron.WebviewTag) =>
              view.executeJavaScript('document.pictureInPictureElement?.id', false),
            ),
          )
          .toBe('next-episode')
        await here.click()
        await expect.poll(visible).toBe(false)
        expect(await d.guest('document.querySelector("video").paused')).toBe(false)
      }
    },
  )
}

test('the recording marker follows the capturing pane and clears on navigation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest('navigator.mediaDevices.getUserMedia({audio:true}).then(s=>window.activeStream=s);true')
  await d.page
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  const dot = d.page.locator('.side-row .recording-dot')
  await expect(dot).toBeVisible()
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const chip = d.page.locator('.pane-chip').filter({ hasText: 'Hotel de Russie' })
  await expect(chip.locator('.recording-dot')).toBeVisible()
  await expect(dot).toHaveCount(1)
  await expect(d.page.locator('.pane-chip').last()).toContainText('Italian Gardens')
  await d.snap(info.outputPath('recording-split.png'))
  await chip.click()
  await d.ready('Hotel de Russie')
  await d.guest("location.assign('/elsewhere')")
  await d.ready('Around Rome')
  await expect(dot).toHaveCount(0)
})

test('the Command Bar and Extensions menu share the current video’s Picture in Picture session', async ({
  desktop: d,
}) => {
  await film(d)
  const state = () => d.guest('!!document.pictureInPictureElement')
  await d.guestKey('T', [primary])
  const field = d.page.locator('.command input')
  await field.fill('open picture in picture')
  await d.page.getByText('Open Picture in Picture', { exact: true }).first().click()
  await expect.poll(state).toBe(true)
  await applicationAction(d, 'pictureInPicture')
  await expect.poll(state).toBe(false)
  expect(await d.guest('document.querySelector("video").paused')).toBe(false)
})

if (process.platform === 'darwin') {
  async function standbyPlayer(d: Desktop) {
    await d.open()
    await d.ready('Hotel de Russie')
    const bytes = Array.from(await movieFixture('playing'))
    await d.guest(`(async () => {
      const video = window.movie = document.createElement('video')
      video.controls = video.loop = true
      video.src = URL.createObjectURL(new Blob([new Uint8Array(${JSON.stringify(bytes)})], {type:'video/webm'}))
      document.body.append(video)
      await video.play()
      return true
    })()`)
    await expect(d.page.locator('.tab-speaker')).toHaveCount(1)
    const panel = () => d.app.windows().find((win) => win.url().endsWith('/picture.html'))
    const ready = async () => {
      await expect.poll(() => !!panel()).toBe(true)
      const controls = panel()!
      await expect(controls.locator('#site')).toHaveText('')
      const window = await d.app.browserWindow(controls)
      try {
        expect(
          await window.evaluate((w) => [
            w.isVisible(),
            w.isFocused(),
            w.webContents.getBackgroundThrottling(),
          ]),
        ).toEqual([false, false, true])
      } finally {
        await window.dispose()
      }
      expect(await d.guest('document.pictureInPictureElement === null')).toBe(true)
      return controls
    }
    const empty = () => expect.poll(() => !!panel()).toBe(false)
    return { ready, empty }
  }

  test('an audible movie gets its prepared controls on the first switch and releases them on return', async ({
    desktop: d,
  }) => {
    await d.skip()
    const { ready, empty } = await standbyPlayer(d)
    const controls = await ready()
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    await expect(controls.locator('#site')).toContainText('127.0.0.1')
    await expect(controls.locator('body')).toHaveClass(/native-origin/)
    const window = await d.app.browserWindow(controls)
    try {
      expect(await window.evaluate((w) => w.webContents.getBackgroundThrottling())).toBe(false)
    } finally {
      await window.dispose()
    }
    await controls.getByRole('button', { name: 'Pause' }).click()
    await expect.poll(() => d.guest('movie.paused', '.page-frame.sleep webview')).toBe(true)
    await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
    await d.ready('Hotel de Russie')
    await expect.poll(() => controls.isClosed()).toBe(true)
    await empty()
  })

  test('a pause, mute or new document cancels the prepared Picture in Picture controls', async ({
    desktop: d,
  }) => {
    await d.skip()
    const { ready, empty } = await standbyPlayer(d)
    await ready()
    await d.guest('movie.pause(); true')
    await empty()
    await d.guest('movie.play().then(() => true)')
    await ready()
    await d.guest('movie.muted = true')
    await empty()
    await d.guest('movie.muted = false; true')
    await ready()
    await d.guest('location.assign("/next"); true')
    await d.ready('Italian Gardens')
    await empty()
  })

  test('switching away from the browser discards unused movie controls until it returns', async ({
    desktop: d,
  }) => {
    await d.skip()
    const { ready, empty } = await standbyPlayer(d)
    const first = await ready()
    const window = await d.app.browserWindow(d.page)
    try {
      await window.evaluate((w) => w.hide())
      await empty()
      expect(first.isClosed()).toBe(true)
      await window.evaluate((w) => {
        w.show()
        w.focus()
      })
      const second = await ready()
      expect(second).not.toBe(first)
      expect(await d.guest('movie.paused')).toBe(false)
    } finally {
      await window.dispose()
    }
  })

  test('Energy Saver releases prepared controls and leaves automatic playback available', async ({
    desktop: d,
  }) => {
    const power = await laptop(d)
    const { ready, empty } = await standbyPlayer(d)
    const controls = await ready()
    await power(0.18)
    await expect(d.page.locator('.app')).toHaveClass(/saving-power/)
    await empty()
    expect(controls.isClosed()).toBe(true)
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    const current = () => d.app.windows().find((win) => win.url().endsWith('/picture.html'))
    await expect.poll(() => !!current()).toBe(true)
    await expect(current()!.locator('#site')).toContainText('127.0.0.1')
    await expect(current()!.getByRole('button', { name: 'Pause' })).toBeVisible()
  })

  test('window Picture in Picture waits for full Mac occlusion and exits when part of the window returns', async ({
    desktop: d,
  }) => {
    const { win, floating } = await openWindowVideo(d)
    const bounds = await win.evaluate((w) => w.getBounds())
    const cover = await d.app.evaluateHandle(({ BaseWindow }, bounds) => {
      const w = new BaseWindow({
        ...bounds,
        width: 240,
        height: 128,
        frame: false,
        roundedCorners: false,
        show: false,
        backgroundColor: '#f0f0f0',
      })
      w.show()
      w.focus()
      return w
    }, bounds)
    try {
      await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(false)
      await d.page.waitForTimeout(500)
      expect(await floating()).toBe(false)
      await cover.evaluate((w, rect) => w.setBounds(rect), bounds)
      await expect.poll(floating).toBe(true)
      expect(await win.evaluate((w) => w.isFocused())).toBe(false)
      await cover.evaluate((w) => w.setSize(300, 240))
      await expect.poll(floating).toBe(false)
      expect(await win.evaluate((w) => w.isFocused())).toBe(false)
      expect(await d.guest('entries')).toBe(1)
      expect(await d.guest('movie.paused')).toBe(false)
    } finally {
      await cover.evaluate((w) => w.destroy())
      await cover.dispose()
      await win.dispose()
    }
  })

  for (const reduced of [false, true]) {
    const action = reduced ? 'skip travel with Reduce Motion' : 'travel with the live window'
    test(
      'the AppKit video controls ' + action + ' from the Mini Player to its saved position',
      async ({ desktop: d }) => {
        const path = buildFixture(d)
        const p = d.page
        await p.emulateMedia({ reducedMotion: 'no-preference' })
        await film(d, 'secure')
        await p.evaluate(async () => {
          const { revision } = await window.arc.request('bootstrap', undefined)
          window.arc.commit(revision, [
            {
              op: 'add',
              path: ['settings', 'videoPosition'],
              value: { kind: 'corner', corner: 'topRight', size: { width: 320, height: 177 } },
            },
          ])
        })
        await openSiteCard(d)
        await p.getByRole('switch', { name: 'Automatic Picture-in-Picture' }).click()
        await p.keyboard.press('Escape')
        await start(d)
        const card = p.locator('.mini-player')
        await card.hover()
        const launch = card.getByLabel('Open Picture in Picture')
        await expect(launch).toBeVisible()
        const area = await d.app.evaluate(
          async ({ screen, systemPreferences }, { path, reduced }) => {
            // Inspector calls can interrupt the timer loop. Start and stop
            // sampling in normal event-loop turns, outside native window moves.
            await new Promise<void>((resolve) => setImmediate(resolve))
            // The runners often have Reduce Motion on. Test both outcomes without
            // changing any system preference outside this disposable process.
            const settings = systemPreferences.getAnimationSettings()
            systemPreferences.getAnimationSettings = () => ({
              ...settings,
              prefersReducedMotion: reduced,
            })
            const req = process.getBuiltinModule('node:module')!.createRequire(path)
            const fixture = req(path)
            const frames: number[][] = []
            const sample = () => {
              const windows = JSON.parse(fixture.videoFrames()) as Array<{
                kind: string
                level: number
                parent: number
                x: number
                y: number
                width: number
                alpha: number
              }>
              const video = windows.find(
                (w) => w.level === 3 && !w.parent && w.kind.includes('NativeWidgetMac'),
              )
              if (video) frames.push([video.x, video.y, video.width, video.alpha])
              if (frames.length > 300) clearInterval(timer)
            }
            const timer = setInterval(sample, 10)
            Object.assign(globalThis, {
              takeFrames: () => {
                clearInterval(timer)
                sample()
                return frames
              },
            })
            return screen.getPrimaryDisplay().workArea
          },
          { path, reduced },
        )
        await launch.click()
        const controls = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
        await expect.poll(() => !!controls()).toBe(true)
        const panel = controls()!
        await expect(panel.getByRole('button', { name: 'Pause' })).toBeVisible()
        const win = await d.app.browserWindow(panel)
        try {
          const target = area.x + area.width - 330
          await expect
            .poll(() => win.evaluate((w) => w.getBounds()))
            .toMatchObject({ width: 320, x: target, y: area.y + 10 })
          const frames = await d.app.evaluate(async () => {
            await new Promise<void>((resolve) => setImmediate(resolve))
            return Reflect.get(globalThis, 'takeFrames')() as number[][]
          })
          const placed = frames.filter(([, , w]) => w === 320)
          const positions = placed.map(([x]) => Math.round(x))
          const alphas = placed.map(([, , , alpha]) => alpha).filter((alpha) => alpha > 0)
          expect([...new Set(alphas)]).toEqual([1])
          console.log('Mini Player horizontal travel', [...new Set(positions)])
          expect(positions.at(-1)).toBe(target)
          if (reduced) expect(positions.every((x) => Math.abs(x - target) < 2)).toBe(true)
          else {
            expect(new Set(positions).size).toBeGreaterThan(2)
            expect(Math.min(...positions)).toBeLessThan(target - 30)
          }
          expect(await inPicture(d)).toBe(true)
        } finally {
          await win.dispose()
        }
        await panel.getByRole('button', { name: 'Back to Tab' }).click()
        await d.ready('Hotel de Russie')
        expect(await d.guest('document.querySelector("video").paused')).toBe(false)
      },
    )
  }
  test('the AppKit video controls restore the saved corner and width when a display is disconnected', async ({
    desktop: d,
  }) => {
    await film(d)
    const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    // An external screen above and to the left of the current desktop.
    // Its last 16:9 player was ten points in from the lower right.
    const previous = {
      screenId: -71299,
      area: { x: -1920, y: -1040, width: 1920, height: 1040 },
      box: { x: -410, y: -235, width: 400, height: 225 },
    }
    const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
    const key = 'LastVideoPIPPosition'
    try {
      db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(key, JSON.stringify(previous))
      await start(d)
      await expect.poll(() => inPicture(d)).toBe(true)
      const control = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
      await expect.poll(() => !!control()).toBe(true)
      const overlay = control()!
      await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
      const holder = await d.app.browserWindow(overlay)
      const height = Math.round((400 * 166) / 300)
      try {
        await expect
          .poll(() => holder.evaluate((win) => win.getBounds()))
          .toEqual({
            x: area.x + area.width - 10 - 400,
            y: area.y + area.height - 10 - height,
            width: 400,
            height,
          })
      } finally {
        await holder.dispose()
      }
      await exitVia(overlay, 'Minimize')
      await expect.poll(() => inPicture(d)).toBe(false)
      // Just opening the video on a fallback screen is not a user move.
      expect(db.prepare('SELECT value FROM prefs WHERE key=?').get(key)?.value).toBe(
        JSON.stringify(previous),
      )
    } finally {
      db.close()
    }
  })
  test('the AppKit video controls start at the imported width and corner with the current video aspect', async ({
    desktop: d,
  }) => {
    await film(d)
    await d.page.evaluate(async () => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [
        {
          op: 'add',
          path: ['settings', 'videoPosition'],
          value: {
            kind: 'corner',
            corner: 'bottomLeft',
            size: { width: 360, height: 270 },
          },
        },
      ])
    })
    const probe = buildFixture(d)
    // Inspect the native video before the transparent controller even
    // starts to load. A final check alone misses a jump across the screen.
    await d.app.evaluate(({ app, screen }, path) => {
      const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
      app.once('browser-window-created', (_event, overlay) => {
        const windows = JSON.parse(fixture.videoFrames()) as Array<{
          kind: string
          level: number
          parent: number
          x: number
          y: number
          width: number
          height: number
          id: number
        }>
        const video = windows.find(
          (w) => w.level === 3 && !w.parent && w.kind.includes('NativeWidgetMac'),
        )
        if (!video) return
        const { x, y, width, height } = video
        const alphas: number[] = []
        const started = performance.now()
        // Inspect the native surface throughout Chromium’s entire 500 ms
        // entry, including the time before the controller renderer is ready.
        const sample = () => {
          const frames = JSON.parse(fixture.videoFrames()) as { id: number; alpha: number }[]
          const frame = frames.find((w) => w.id === video.id)
          if (frame && frame.alpha > 0) alphas.push(frame.alpha)
        }
        sample()
        const timer = setInterval(sample, 10)
        const complete = new Promise<number[]>((resolve) =>
          setTimeout(() => {
            clearInterval(timer)
            sample()
            resolve([...new Set(alphas)])
          }, 650),
        )
        Object.assign(overlay, { videoOpacity: complete })
        Object.assign(overlay, {
          initialVideoFrame: {
            x,
            y: screen.getPrimaryDisplay().bounds.height - y - height,
            width,
            height,
          },
        })
        overlay.once('ready-to-show', () => {
          Object.assign(overlay, { loadTime: Math.round(performance.now() - started) })
        })
      })
    }, probe)
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    const control = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
    await expect.poll(() => !!control()).toBe(true)
    const overlay = control()!
    await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
    const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const holder = await d.app.browserWindow(overlay)
    const height = Math.round((360 * 166) / 300)
    const target = { x: area.x + 10, y: area.y + area.height - 10 - height, width: 360, height }
    try {
      await expect.poll(() => holder.evaluate((win) => win.getBounds())).toEqual(target)
      const before = await holder.evaluate((win) => ({
        frame: Reflect.get(win, 'initialVideoFrame'),
        ms: Reflect.get(win, 'loadTime'),
      }))
      console.log('Video frame before controls and load time', before)
      expect(before.frame).toEqual(target)
      const opacity = await holder.evaluate(
        (win) => Reflect.get(win, 'videoOpacity') as Promise<number[]>,
      )
      expect(opacity).toEqual([1])
      // A loaded Mac presented a partial fade after full-strength frames.
      // Delay this tick until the old one-second observation would be over.
      const late = await holder.evaluate(async (win, path) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 1100))
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        const id = Number(/^window:([1-9]\d*):/.exec(win.getMediaSourceId())?.[1])
        return req(path).lateVideoFade(id) as number[] | null
      }, probe)
      expect(late).toEqual([0, 1])
    } finally {
      await holder.dispose()
    }
    await exitVia(overlay, 'Minimize')
    await expect.poll(() => inPicture(d)).toBe(false)
  })

  async function nativePlayer(d: Desktop) {
    const path = buildFixture(d)
    const frames = frameReader(d, path)
    await film(d)
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    const player = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
    await expect.poll(() => !!player()).toBe(true)
    const controls = player()!
    await expect(controls.getByRole('button', { name: 'Pause' })).toBeVisible()
    const holder = await d.app.browserWindow(controls)
    const id = await holder.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
    await holder.dispose()
    const input = (key: 'space' | 'click', ...point: number[]) =>
      d.app.evaluate(
        (_e, { path, key, id, point }) => {
          const local = process.getBuiltinModule('node:module')!.createRequire(path)
          return local(path).playerInput(id, key === 'space', ...point) as boolean
        },
        { path, key, id, point },
      )
    const paused = () =>
      background(d).evaluate((v: Electron.WebviewTag) => v.executeJavaScript('window.movie.paused'))
    const playerWindows = async () => (await frames()).filter((w) => w.visible && w.level === 3)
    const owner = await d.app.browserWindow(d.page)
    const panel = async () => (await playerWindows()).find((w) => w.kind === 'ArcVideoInputPanel')
    const switchApps = async () => {
      const bounds = await owner.evaluate((w) => w.getBounds())
      return coverWithAnotherApp(d, { ...bounds, width: 264, height: 286 })
    }
    return { player, controls, input, paused, playerWindows, owner, panel, switchApps, frames }
  }

  test('the AppKit video controls receive native clicks and keys in one floating player while minimized', async ({
    desktop: d,
  }) => {
    const { player, controls, input, paused, playerWindows, owner } = await nativePlayer(d)
    try {
      await expect
        .poll(playerWindows)
        .toMatchObject([{ hosted: true, role: 'AXSystemDialog', shadow: true }])
      await owner.evaluate((w) => w.minimize())
      await expect.poll(() => owner.evaluate((w) => w.isMinimized())).toBe(true)
      await expect.poll(playerWindows).toMatchObject([{ hosted: true, role: 'AXSystemDialog' }])
      expect(await paused()).toBe(false)
      expect(await input('click')).toBe(true)
      await expect.poll(paused).toBe(true)
      await expect.poll(playerWindows).toMatchObject([{ hosted: true, key: true, main: true }])
      expect(await input('space')).toBe(true)
      await expect.poll(paused).toBe(false)
      expect(await owner.evaluate((w) => w.isMinimized())).toBe(true)
      await exitVia(controls, 'Minimize')
      await expect.poll(() => inPicture(d)).toBe(false)
      await expect.poll(playerWindows).toEqual([])
      await expect.poll(() => !!player()).toBe(false)
    } finally {
      await owner.evaluate((w) => w.restore())
      await owner.dispose()
    }
    await expect.poll(paused).toBe(false)
  })

  test('the AppKit video controls can pause without activating the browser in another app', async ({
    desktop: d,
  }) => {
    const { controls, input, paused, playerWindows, owner, panel, switchApps } = await nativePlayer(d)
    await expect.poll(playerWindows).toMatchObject([{ hosted: true, active: true }])
    const uncover = await switchApps()
    try {
      await expect.poll(panel).toMatchObject({ nonactivating: true, active: false, key: false })
      expect(await paused()).toBe(false)
      expect(await input('click')).toBe(true)
      await expect.poll(paused).toBe(true)
      await expect.poll(panel).toMatchObject({ nonactivating: true, key: true, active: false })
      expect(await input('space')).toBe(true)
      await expect.poll(paused).toBe(false)
      expect(await input('space')).toBe(true)
      await expect.poll(paused).toBe(true)
      expect(await panel()).toMatchObject({ active: false, key: true })
      expect(await owner.evaluate((w) => w.isFocused())).toBe(false)
    } finally {
      await uncover()
      await owner.dispose()
    }
    await d.app.evaluate(({ app }) => app.focus({ steal: true }))
    await expect.poll(playerWindows).toMatchObject([{ hosted: true, active: true }])
    await controls.getByRole('button', { name: 'Play', exact: true }).click()
    await expect.poll(paused).toBe(false)
    await exitVia(controls, 'Minimize')
    await expect.poll(() => inPicture(d)).toBe(false)
  })

  for (const action of ['Minimize', 'Close']) {
    test(
      'the AppKit video controls leave another app in front after a click then ' + action,
      async ({ desktop: d }) => {
        const { controls, input, paused, owner, frames, panel, switchApps } = await nativePlayer(d)
        const uncover = await switchApps()
        try {
          await expect.poll(panel).toMatchObject({ nonactivating: true, active: false })
          expect(await input('click')).toBe(true)
          await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
          expect(await input('click')).toBe(true)
          await expect(controls.getByRole('button', { name: 'Pause' })).toBeVisible()
          const [x, y] = await controls.getByLabel(action).evaluate((b) => {
            const r = b.getBoundingClientRect()
            return [r.x + r.width / 2, r.y + r.height / 2]
          })
          expect(await input('click', x, y)).toBe(true)
          await expect.poll(() => controls.isClosed()).toBe(true)
          await expect.poll(() => inPicture(d)).toBe(false)
          await expect.poll(paused).toBe(action === 'Close')
          expect(await owner.evaluate((w) => w.isFocused())).toBe(false)
          expect((await frames()).find((w) => w.kind === 'ElectronNSWindow' && w.visible)).toMatchObject(
            { active: false },
          )
        } finally {
          await uncover()
          await owner.dispose()
        }
      },
    )
  }

  test('the AppKit video controls pinch with the player after a scroll begins and remember the new size', async ({
    desktop: d,
  }) => {
    const path = buildFixture(d)
    const frames = frameReader(d, path)
    await film(d)
    await d.page.evaluate(async () => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [
        {
          op: 'add',
          path: ['settings', 'videoPosition'],
          value: { kind: 'corner', corner: 'topRight', size: { width: 360, height: 199 } },
        },
      ])
    })
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    const control = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
    await expect.poll(() => !!control()).toBe(true)
    const overlay = control()!
    await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect.poll(() => overlay.evaluate(() => innerWidth)).toBe(360)
    const win = await d.app.browserWindow(overlay)
    const id = await win.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
    await win.dispose()
    const {
      pair,
      initial: [, , right, top],
    } = await attachedVideoFrames(frames, id)
    const pinch = async (delta: number, width: number) => {
      expect(
        await d.app.evaluate(
          (_electron, { id, path, delta }) => {
            const req = process.getBuiltinModule('node:module')!.createRequire(path)
            return req(path).videoPinch(id, delta)
          },
          { id, path, delta },
        ),
      ).toBe(true)
      const geometry = [width, Math.round((width * 166) / 300), right, top]
      await expect.poll(pair).toEqual([geometry, geometry])
      await expect.poll(() => overlay.evaluate(() => innerWidth)).toBe(width)
    }
    await pinch(0.25, 450)
    await pinch(-0.2, 360)
    await pinch(0.1, 396)
    await exitVia(overlay, 'Minimize')
    await expect.poll(() => inPicture(d)).toBe(false)
    const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
    try {
      const key = 'LastVideoPIPPosition'
      const read = db.prepare('SELECT value FROM prefs WHERE key=?')
      await expect
        .poll(() => {
          const value = read.get(key)?.value
          return typeof value === 'string' ? JSON.parse(value).box.width : undefined
        })
        .toBe(396)
    } finally {
      db.close()
    }
    // Minimize keeps the source in the background. Read that page without
    // selecting it, since selecting it could resume playback.
    expect(
      await background(d).evaluate((v: Electron.WebviewTag) =>
        v.executeJavaScript('document.querySelector("video").paused', false),
      ),
    ).toBe(false)
  })

  test('the AppKit video controls track a lower left corner drag with vertical drift', async ({
    desktop: d,
  }) => {
    const frames = frameReader(d)
    await film(d)
    await d.page.evaluate(async () => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [
        {
          op: 'add',
          path: ['settings', 'videoPosition'],
          value: { kind: 'corner', corner: 'topRight', size: { width: 360, height: 199 } },
        },
      ])
    })
    await start(d)
    await expect.poll(() => inPicture(d)).toBe(true)
    const control = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
    await expect.poll(() => !!control()).toBe(true)
    const overlay = control()!
    await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect.poll(() => overlay.evaluate(() => innerWidth)).toBe(360)
    const holder = await d.app.browserWindow(overlay)
    const id = await holder.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
    await holder.dispose()
    const {
      pair,
      initial: [, height, right, top],
    } = await attachedVideoFrames(frames, id)
    await overlay.mouse.move(3, height - 5)
    await overlay.mouse.down()
    try {
      // Only four vertical points. Previously this reversed a seven
      // point drag to the right on a widescreen video.
      await overlay.mouse.move(10, height - 1)
      const verify = async (target: number) => {
        const expected = [target, Math.round((target * 166) / 300), right, top]
        await expect.poll(pair).toEqual([expected, expected])
        await expect.poll(() => overlay.evaluate(() => innerWidth)).toBe(target)
      }
      await verify(357)
      // Account for the new window origin while continuing the *same*
      // drag. A total of 18 right and 4 down should shrink by 14.
      await overlay.mouse.move(18, height - 1)
      await verify(346)
      // Reverse toward the start without releasing the pointer.
      await overlay.mouse.move(3, height - 1)
      await verify(350)
    } finally {
      await overlay.mouse.up()
    }
    await expect(overlay.getByRole('button', { name: 'Pause' })).toBeVisible()
    await exitVia(overlay, 'Minimize')
    await expect.poll(() => inPicture(d)).toBe(false)
  })

  test('Back to Tab follows a shared Favorite playing in a second Space on Mac', async ({
    desktop: d,
  }) => {
    await film(d)
    const p = d.page
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
    const tile = p.locator('.favorite')
    await expect(tile).toHaveClass(/current/)
    const [personal, work] = (await d.snapshot()).spaces
    const name = p.locator('.space-name').first()
    const control = () => d.app.windows().find((w) => w.url().endsWith('/picture.html'))
    await start(d)
    const home = (await d.snapshot()).spaces[0].activeId
    await expect.poll(() => inPicture(d)).toBe(true)
    await applicationAction(d, 'space:2')
    await expect(name).toHaveText(work.name)
    await tile.click()
    await d.ready('Hotel de Russie')
    await expect.poll(() => d.guest('document.pictureInPictureElement===null')).toBe(true)
    await expect.poll(() => !!control()).toBe(false)
    await applicationAction(d, 'space:1')
    await expect(name).toHaveText(personal.name)
    await expect.poll(() => inPicture(d)).toBe(true)
    await expect.poll(() => !!control()).toBe(true)
    await exitVia(control()!, 'Back to Tab')
    await d.ready('Hotel de Russie')
    await expect(name).toHaveText(work.name)
    await expect(tile).toHaveClass(/current/)
    expect((await d.snapshot()).spaces[0].activeId).toBe(home)
    expect(await d.guest('movie.paused')).toBe(false)
  })

  test('the AppKit video controls stay attached to Chromium, minimize without pausing and return to the source tab', async ({
    desktop: d,
  }, info) => {
    const frames = frameReader(d)
    const open = async () => {
      await expect.poll(() => inPicture(d)).toBe(true)
      const control = () => d.app.windows().find((p) => p.url().endsWith('/picture.html'))
      try {
        await expect.poll(() => !!control()).toBe(true)
        const win = control()!
        await expect(win.locator('#site')).toContainText('127.0.0.1')
        await expect(win.locator('body')).toHaveClass(/native-origin/)
        await expect(win.getByRole('button', { name: 'Pause' })).toBeVisible()
        return win
      } catch (e) {
        console.log('Video window geometry', JSON.stringify(await frames()))
        throw e
      }
    }
    await film(d)
    await start(d)
    const controls = await open()
    const holder = await d.app.browserWindow(controls)
    const id = await holder.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
    await holder.dispose()
    const visible = await frames()
    console.log('Video window geometry', JSON.stringify(visible))
    const child = visible.find((row) => row.id === id)!
    const parent = visible.find((row) => row.hosted && row.visible)!
    expect(child.visible).toBe(false)
    expect(parent.role).toBe('AXSystemDialog')
    expect(child.nonactivating).toBe(true)
    expect(parent.level).toBe(3)
    expect(parent.width).toBeGreaterThanOrEqual(224)
    expect(parent.height).toBeGreaterThanOrEqual(126)
    expect(child).toMatchObject({ width: parent.width, height: parent.height, x: parent.x, y: parent.y })
    const levels = async () => {
      const current = await frames()
      return [parent.id, child.id].map((id) => current.find((window) => window.id === id)?.level)
    }
    const playButton = controls.getByRole('button', { name: 'Pause' })
    await pick(d, playButton, ['Keep Window on Top'])
    await expect.poll(levels).toEqual([0, 0])
    await pick(d, playButton, ['Keep Window on Top'])
    await expect.poll(levels).toEqual([3, 3])
    // Only the disposable Mac runner can inspect a native video window.
    // Check both sides near the bottom, away from the title and controls.
    // A black, clipped or frozen compositor can still pass DOM-level checks.
    const picture = async (name: string, tint: 'blue' | 'orange') => {
      if (!nativeCaptureAvailable) return
      const file = info.outputPath('pip-' + name + '.png')

      await expect
        .poll(
          async () => {
            if (!(await frames()).some((row) => row.visible && row.hosted && row.id === parent.id))
              return false
            execFileSync('screencapture', ['-x', '-o', '-l', String(parent.id), file])
            return d.app.evaluate(
              ({ nativeImage }, { file, tint }) => {
                const image = nativeImage.createFromPath(file)
                if (image.isEmpty()) return false
                const { width, height } = image.getSize()
                const pixels = image.toBitmap()
                return [0.09, 0.91].every((x) => {
                  const offset = (Math.floor(height * 0.75) * width + Math.floor(x * width)) * 4
                  const difference = pixels[offset] - pixels[offset + 2]
                  return tint === 'blue' ? difference > 12 : difference < -12
                })
              },
              { file, tint },
            )
          },
          { message: 'Video should reach both edges in ' + name },
        )
        .toBe(true)
    }
    await picture('host', 'blue')
    await background(d).evaluate((v: Electron.WebviewTag) =>
      v.executeJavaScript("window.tint('#db7950'); true"),
    )
    await picture('tinted', 'orange')
    const toggle = controls.getByRole('button', { name: 'Pause' })
    await toggle.hover()
    await expect(controls.locator('main')).toHaveCSS('opacity', '1')
    await controls.screenshot({ path: info.outputPath('pip-mac-controls.png'), animations: 'disabled' })
    await picture('hover', 'orange')
    // Wheel events go to the clear overlay. The underlying video must
    // resize too, without scaling the controls or changing playback.
    const grow = parent.width < 400
    const width = Math.round(grow ? parent.width * 1.2 : parent.width / 1.2)
    await controls.keyboard.down('Meta')
    await controls.mouse.wheel(0, grow ? -100 : 100)
    await controls.keyboard.up('Meta')
    await expect
      .poll(async () => {
        const now = await frames()
        return [id, parent.id].map((target) => now.find((row) => row.id === target)?.width)
      })
      .toEqual([width, width])
    await expect.poll(() => controls.evaluate(() => innerWidth)).toBe(width)
    await background(d).evaluate((v: Electron.WebviewTag) =>
      v.executeJavaScript("window.tint('#7dabc9'); true"),
    )
    await picture('resized', 'blue')
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await controls.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(toggle).toBeVisible()
    await exitVia(controls, 'Minimize')
    await expect.poll(() => inPicture(d)).toBe(false)
    expect(
      await background(d).evaluate((v: Electron.WebviewTag) =>
        v.executeJavaScript('document.querySelector("video").paused'),
      ),
    ).toBe(false)
    const card = d.page.locator('.mini-player')
    await card.hover()
    await card.getByLabel('Open Picture in Picture').click()
    const again = await open()
    await expect.poll(() => again.evaluate(() => innerWidth)).toBe(width)
    await exitVia(again, 'Back to Tab')
    await d.ready('Hotel de Russie')
    expect(await d.guest('document.querySelector("video").paused')).toBe(false)
  })
}

test('Mini Player scrolls only overflowing titles, rests at the start and follows the original live tab', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await play(d)
  const name = 'Night Train from Rome to Florence — the evening edition'
  await d.guest('document.title=' + JSON.stringify(name))
  await expect(p.locator('.side-row.current .row-title')).toContainText('Night Train from Rome')
  await start(d)
  const card = p.locator('.mini-player')
  const title = card.locator('.track-title button.truncate')
  const label = title.locator('span')
  const animate = () => label.evaluate((el) => el.getAnimations().some((a) => a.id === 'media-title'))
  const sample = (ms: number) =>
    title.evaluate((el, ms) => {
      const animations = el.getAnimations({ subtree: true }).filter((a) => a.id.startsWith('media-'))
      for (const a of animations) {
        a.pause()
        const duration = Number(a.effect!.getTiming().duration)
        a.currentTime = ms < 0 ? duration + ms : ms
      }
      const text = el.querySelector('span')!
      const style = getComputedStyle(text)
      return {
        x: new DOMMatrixReadOnly(style.transform).m41,
        gap: parseFloat(style.getPropertyValue('--track-step')) - text.getBoundingClientRect().width,
        direction: style.direction,
        animations: animations.length,
      }
    }, ms)
  await expect.poll(animate).toBe(false)
  await card.hover()
  await expect(title).toHaveAccessibleName(name)
  await expect.poll(animate).toBe(true)
  expect(await sample(900)).toMatchObject({ x: 0, direction: 'ltr', animations: 2, gap: 28 })
  await d.snap(info.outputPath('player-title-start.png'))
  expect((await sample(2200)).x).toBeCloseTo(-32, 1)
  await d.snap(info.outputPath('player-title-running.png'))
  expect((await sample(-50)).x).toBeCloseTo(-(await label.boundingBox())!.width - 26.4, 1)
  await d.snap(info.outputPath('player-title-ending.png'))
  await p.mouse.move(900, 200)
  await expect.poll(animate).toBe(false)
  await card.hover()
  await expect.poll(animate).toBe(true)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(animate).toBe(false)
  await expect(title).toHaveCSS('text-overflow', 'ellipsis')
  await expect(title).toHaveAccessibleName(name)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(animate).toBe(true)
  const rtl = 'قطار الليل من روما إلى فلورنسا وإلى المدن الساحلية البعيدة'
  await d.guest('document.title=' + JSON.stringify(rtl), '.page-frame.sleep webview')
  await expect(title).toHaveAccessibleName(rtl)
  await expect.poll(animate).toBe(true)
  expect(await sample(2200)).toMatchObject({ direction: 'rtl', x: 32 })
  await d.snap(info.outputPath('player-title-rtl.png'))
  await title.click()
  await d.ready(rtl)
  await expect(card).toHaveCount(0)
  expect(await d.guest('document.querySelector("audio").paused')).toBe(false)
})

test('Mini Player remeasures the title after sidebar resizing and track changes', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await play(d)
  await start(d)
  const card = p.locator('.mini-player')
  const title = card.locator('.track-title button.truncate')
  await card.hover()
  await expect(title).toBeVisible()
  await expect(title.locator('[data-repeat]')).toHaveCount(0)
  const name = 'Night Train — Rome to Florence'
  await d.guest('document.title=' + JSON.stringify(name), '.page-frame.sleep webview')
  await expect(title.locator('[data-repeat]')).toHaveCount(1)
  const grip = (await p.getByRole('separator', { name: 'Resize Sidebar' }).boundingBox())!
  const x = grip.x + grip.width / 2
  await p.mouse.move(x, 180)
  await p.mouse.down()
  await p.mouse.move(x + 150, 180, { steps: 10 })
  await p.mouse.up()
  await card.hover()
  await expect(title).toHaveAccessibleName(name)
  await expect(title.locator('[data-repeat]')).toHaveCount(0)
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('a same-origin embedded call keeps the recording marker through cloning and releases it on frame removal', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  const dot = d.page.locator('.side-row.tab .recording-dot')
  const allow = d.page.locator('.permission').getByText('Allow', { exact: true })
  await d.guest(`(async () => {
    const load = (doc, path) => new Promise(resolve => {
      const frame = doc.createElement('iframe')
      frame.src = path
      frame.onload = () => resolve(frame)
      doc.body.append(frame)
    })
    window.room = await load(document, '/elsewhere')
    window.chat = await load(room.contentDocument, '/next')
    chat.contentWindow.navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      window.embeddedStream = stream.clone()
      stream.getTracks().forEach(t => t.stop())
      window.embeddedTrack = embeddedStream.getTracks()[0].clone()
      embeddedStream.getTracks().forEach(t => t.stop())
      embeddedTrack.enabled = false
    }, e => window.reason = e.name)
    return true
  })()`)
  await expect(allow).toBeVisible()
  await expect(dot).toHaveCount(0)
  await allow.click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('window.reason || window.embeddedTrack?.readyState')).toBe('live')
  await expect(dot).toBeVisible()
  const id = (await d.snapshot()).spaces[0].activeId!
  const protectedTabs = () => d.page.evaluate(() => window.arc.request('protectedTabs', undefined))
  await d.guest(
    `navigator.mediaSession.setActionHandler('togglemicrophone', () => { window.toggled = true }); true`,
  )
  await start(d)
  const call = d.page.locator('.mini-player')
  await expect(call).toBeVisible()
  await expect(call.getByLabel('Toggle Microphone')).toBeDisabled()
  await expect.poll(protectedTabs).toContain(id)
  await d.guest('room.remove();true', '.page-frame.sleep webview')
  await expect(dot).toHaveCount(0)
  await expect(call).toHaveCount(0)
  await expect.poll(protectedTabs).not.toContain(id)
})

test('the full-screen video keeps advancing behind Show Sidebar until a new page takes focus', async ({
  desktop: d,
}, info) => {
  await film(d)
  const p = d.page
  await d.guest(
    "document.querySelector('h1').addEventListener('click',()=>movie.requestFullscreen(), {once:true});true",
  )
  // Arm the observer before the click. A slow compositor or a round
  // trip through the video frame can outlast the 2.6-second notice.
  const reminder = p.getByRole('status').filter({ hasText: 'To exit full screen' })
  const windowHandle = await d.app.browserWindow(p)
  const backing = () => windowHandle.evaluate((w) => w.getBackgroundColor().toLowerCase())
  const browserColor = await backing()
  async function checkTint() {
    // The movie can move to a wider display after the notice animates.
    // Read the new right edge on every attempt. A correct DOM below the
    // native video is insufficient, its purple tint must cover the movie.
    await expect
      .poll(
        async () => {
          const box = await reminder.evaluateAll(([el]) => {
            if (!el) return null
            const { x, y, height } = el.getBoundingClientRect()
            return { x, y, height }
          })
          if (!box || box.y !== 8 || box.height !== 42) return box
          const [red, green, blue] = await windowPixel(d, box.x + 26, box.y + 7)
          return { ...box, red, green, blue, tinted: red - green > 8 }
        },
        { intervals: [50, 75, 100] },
      )
      .toMatchObject({ y: 8, height: 42, tinted: true })
  }
  await Promise.all([
    checkTint(),
    expect(reminder).toBeVisible(),
    expect(reminder).toHaveAccessibleName('To exit full screen, press Escape.'),
    expect.poll(() => reminder.evaluate((el) => el.matches(':popover-open'))).toBe(true),
    d.guestClick('h1'),
  ])
  await expect.poll(() => d.guest('document.fullscreenElement === movie')).toBe(true)
  // The host can grow a frame ahead of the movie. Uncovered strips
  // must look like the letterbox even in the light appearance.
  expect(await backing()).toBe('#000000')
  await expect(p.locator('.panes.media-fullscreen')).toBeVisible()
  await p.mouse.move(656, 400)
  await expect(p.getByRole('dialog', { name: 'Browser controls' })).not.toBeVisible()
  await d.snap(info.outputPath('movie-escape.png'))
  expect(await d.guest('document.hasFocus() && document.fullscreenElement === movie')).toBe(true)
  const stamp = await d.guest<number>('movie.currentTime')
  await d.guestKey('S', [primary])
  await expect(reminder).toHaveCount(0)
  await expect.poll(() => p.locator('.sidebar').boundingBox()).toMatchObject({ x: 5, y: 5 })
  // Enter the controls while the keyboard reveal is held. A native
  // screenshot can take longer than the three-second release timer.
  await p.locator('.player-controls .sidebar').hover({ position: { x: 12, y: 220 } })
  await expect
    .poll(() => d.guest('document.fullscreenElement === movie && !movie.paused && movie.currentTime'))
    .toBeGreaterThan(stamp + 0.2)
  await d.snap(info.outputPath('movie-sidebar.png'))
  await start(d)
  await expect(p.locator('.panes.media-fullscreen')).toHaveCount(0)
  await expect(p.locator('.app')).not.toHaveClass(/fullscreen|sidebar-hidden/)
  await expect(p.locator('.side-row.current')).toContainText('Getting Started')
  await expect
    .poll(() =>
      background(d).evaluate((el: Electron.WebviewTag) =>
        el.executeJavaScript('document.fullscreenElement === null', false),
      ),
    )
    .toBe(true)
  await expect.poll(backing).toBe(browserColor)
  await windowHandle.dispose()
})

test('a session that declares playback after registration works without a media tag', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`const session = navigator.mediaSession
    window.actions = []
    for (const action of ['play','pause']) {
      session.setActionHandler(action, (event) => {
        actions.push(event.action)
        session.playbackState = action === 'play' ? 'playing' : 'paused'
      })
    }
    true`)
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const card = d.page.locator('.mini-player')
  await expect(background(d)).toHaveCount(1)
  await expect(card).toHaveCount(0)
  expect(await read("navigator.mediaSession.playbackState = 'playing'")).toBe('playing')
  await expect(card).toBeVisible()
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('navigator.mediaSession.playbackState')).toBe('paused')
  await card.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(() => read('actions.slice()')).toEqual(['pause', 'play'])
  const id = await background(d).evaluate((view: Electron.WebviewTag) => view.getWebContentsId())
  const muted = () => d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.isAudioMuted(), id)
  const mute = card.getByRole('button', { name: 'Mute Tab', exact: true })
  await expect(mute).toBeVisible()
  await mute.click()
  await expect.poll(muted).toBe(true)
  await expect(card.getByRole('slider')).toHaveCount(0)
  await card.getByRole('button', { name: 'Unmute Tab' }).click()
  await expect.poll(muted).toBe(false)
  await read("navigator.mediaSession.setActionHandler('pause', null); true")
  await expect(card.getByLabel('Pause')).toBeDisabled()
  await read("navigator.mediaSession.playbackState = 'none'")
  await expect(card).toHaveCount(0)
})

test('a paused player follows its moved container and disappears with the enclosing frame', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`new Promise(resolve => {
    window.room = document.createElement('iframe')
    room.src = '/music'
    room.onload = () => resolve(true)
    document.body.append(room)
  })`)
  await d.guest(`window.song = room.contentDocument.querySelector('audio')
    song.play().then(() => true)`)
  await expect.poll(() => d.guest('song.currentTime')).toBeGreaterThan(0.1)
  await start(d)
  const card = d.page.locator('.mini-player')
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('song.paused')).toBe(true)
  await read(`const section = room.contentDocument.createElement('section')
    room.contentDocument.body.append(section)
    section.append(song)
    song.volume = 0.4
    true`)
  await card.hover()
  await card.getByLabel('Adjust Tab Volume').click()
  await expect(card.getByRole('slider')).toHaveValue('0.4')
  await read('room.remove();true')
  await expect(card).toHaveCount(0)
})

test('an audio player created off the page still has working transport and volume', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const result = await d.guest(`window.song = new Audio('/long.wav')
    song.volume = 0.6
    const started = song.play()
    started.then(() => [started instanceof Promise, song.isConnected, song.duration])`)
  expect(result).toEqual([true, false, 60])
  await expect.poll(() => d.guest('song.currentTime')).toBeGreaterThan(0.1)
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const card = d.page.locator('.mini-player')
  await expect(card).toBeVisible()
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('song.paused')).toBe(true)
  await read(`navigator.mediaSession.playbackState = 'paused'
    window.ding = new Audio('/ding.wav')
    ding.loop = true
    ding.play().then(() => true)`)
  await expect.poll(() => read('ding.currentTime')).toBeGreaterThan(0.1)
  const play = card.getByRole('button', { name: 'Play', exact: true })
  await expect(play).toBeVisible()
  await card.hover()
  await card.getByLabel('Adjust Tab Volume').click()
  const volume = card.getByRole('slider')
  await expect(volume).toHaveValue('0.6')
  await volume.press('ArrowLeft')
  await expect.poll(() => read('[song.volume,ding.volume]')).toEqual([0.59, 1])
  // A burst of players that never load must not evict the song.
  await read(`navigator.mediaSession.playbackState = 'none'
    ding.pause()
    window.others = Array.from({length: 35}, () => {
      const idle = new Audio()
      idle.play().catch(() => {})
      idle.pause()
      return idle
    })
    song.volume = 0.4
    true`)
  await expect(volume).toHaveValue('0.4')
  await play.click()
  await expect.poll(() => read('song.paused')).toBe(false)
  await read('song.removeAttribute("src"); song.load(); true')
  await expect(card).toHaveCount(0)
})

test('a same-origin frame can play its own detached audio until the frame is removed', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`new Promise(resolve => {
    window.room = document.createElement('iframe')
    room.src = '/next'
    room.onload = () => resolve(true)
    document.body.append(room)
  })`)
  await d.guest(`window.song = new room.contentWindow.Audio('/long.wav')
    song.play().then(() => true)`)
  await expect.poll(() => d.guest('song.currentTime')).toBeGreaterThan(0.1)
  await start(d)
  const card = d.page.locator('.mini-player')
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  await expect(card).toBeVisible()
  await card.getByLabel('Pause').click()
  await expect.poll(() => read('song.paused')).toBe(true)
  await read('room.remove();true')
  await expect(card).toHaveCount(0)
})

for (const fullscreen of [false, true]) {
  test(
    'closing a full-screen film restores the ' + (fullscreen ? 'full-screen' : 'windowed') + ' browser',
    async ({ desktop: d }) => {
      await film(d)
      const p = d.page
      const handle = await d.app.browserWindow(p)
      const status = () =>
        handle.evaluate((win) => ({
          fullscreen:
            win.isFullScreen() ||
            (typeof win.isSimpleFullScreen === 'function' && win.isSimpleFullScreen()),
          bounds: win.getBounds(),
          background: win.getBackgroundColor(),
        }))
      try {
        // The default 1024 pt fixture can extend beyond the work area on
        // small Mac displays. AppKit fits that frame back on screen on exit
        // from a Space. Start with a deliberately non-maximized window and
        // require the exact origin as well as size through both transitions.
        const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
        const frame = {
          x: area.x + 23,
          y: area.y + 21,
          width: Math.min(area.width - 46, 876),
          height: Math.min(area.height - 42, 552),
        }
        await handle.evaluate((win, frame) => win.setBounds(frame), frame)
        await expect.poll(async () => (await status()).bounds).toEqual(frame)
        const browser = await status()
        if (fullscreen) {
          await d.setWindowFullScreen(true)
          await expect(p.locator('.app')).toHaveClass(/fullscreen/)
        }
        const before = await status()
        expect(before.fullscreen).toBe(fullscreen)
        await d.guest(
          "document.querySelector('h1').addEventListener('click',()=>movie.requestFullscreen(), {once:true});true",
        )
        await d.guestClick('h1')
        await expect(p.locator('.panes.media-fullscreen')).toBeVisible()
        await expect.poll(() => d.guest('document.fullscreenElement === movie')).toBe(true)
        if (fullscreen) expect(await p.locator('.fullscreen-reminder').count()).toBe(0)
        await d.guestKey('W', [primary])
        await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual([])
        await expect(p.locator('.panes.media-fullscreen')).toHaveCount(0)
        await expect(p.locator('.side-row.current')).toContainText('Getting Started')
        await expect.poll(status).toEqual(before)
        if (fullscreen) await d.setWindowFullScreen(false)
        await expect.poll(status).toEqual(browser)
        await expect(p.locator('.app')).not.toHaveClass(/fullscreen|sidebar-hidden/)
        await p.keyboard.press(mod + '+t')
        await d.enter(d.url + 'next')
        await d.ready('Italian Gardens')
      } finally {
        await handle.dispose()
      }
    },
  )
}

test('Back to Tab returns to the Space where the shared Favorite was playing', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const title = p.locator('.space-name').first()
  const [personal, work] = (await d.snapshot()).spaces
  await applicationAction(d, 'space:2')
  await expect(title).toHaveText(work.name)
  await play(d)
  await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const tile = p.locator('.favorite.current')
  await expect(tile).toHaveCount(1)
  const id = (await d.snapshot()).profiles[0].favorites[0]
  await applicationAction(d, 'space:1')
  await expect(title).toHaveText(personal.name)
  const card = p.locator('.mini-player')
  await card.hover()
  await card.getByLabel('Back to Tab').click()
  await d.ready('Night Train')
  await expect(title).toHaveText(work.name)
  await expect(tile).toHaveAttribute('data-item', id)
  expect((await d.snapshot()).spaces[0].activeId).toBe(personal.activeId)
  expect(await d.guest("document.querySelector('audio').paused")).toBe(false)
  await applicationAction(d, 'space:1')
  await expect(title).toHaveText(personal.name)
  await expect(tile).toHaveCount(0)
})

test('Mini Player transport follows the playing frame without calling a different playlist', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(async () => {
    window.eventsSeen = []
    navigator.mediaSession.setActionHandler('nexttrack',()=>eventsSeen.push('outer'))
    window.rooms = []
    for(const id of ['left','right']){
      const frame=document.createElement('iframe')
      frame.src='/music'
      await new Promise(resolve=>{frame.onload=resolve;document.body.append(frame)})
      const view=frame.contentWindow
      const audio=view.document.querySelector('audio')
      const session=view.navigator.mediaSession
      session.metadata = new view.MediaMetadata({title: id+' mix', artist: 'Example'})
      session.setActionHandler('nexttrack',e=>eventsSeen.push(id+':'+e.action))
      session.setActionHandler('pause',e=>{eventsSeen.push(id+':'+e.action);audio.pause()})
      rooms.push({frame,session,audio})
    }
    await rooms[0].audio.play()
    return true
  })()`)
  await expect.poll(() => d.guest('rooms[0].audio.currentTime')).toBeGreaterThan(0.1)
  await start(d)
  const card = d.page.locator('.mini-player')
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const seen = () => read('eventsSeen.join(",")')
  await expect(card).toBeVisible()
  await card.hover()
  // As in Arc, the visible card keeps the tab title, even when the frame publishes its own title.
  await expect(card.locator('.track-title')).toHaveText('Hotel de Russie')
  await card.getByLabel('Next Track').click()
  await expect.poll(seen).toBe('left:nexttrack')
  await card.getByLabel('Pause').click()
  await expect.poll(seen).toBe('left:nexttrack,left:pause')
  await expect.poll(() => read('rooms[0].audio.paused')).toBe(true)
  await read('rooms[1].audio.play().then(()=>true)')
  await expect(card.getByLabel('Pause')).toBeVisible()
  await card.getByLabel('Next Track').click()
  await expect.poll(seen).toBe('left:nexttrack,left:pause,right:nexttrack')
  // Play and pause handlers keep this frame in charge of the transport.
  await read("rooms[1].session.setActionHandler('nexttrack', null);true")
  await expect(card.getByLabel('Next Track')).toBeDisabled()
  await read("rooms[1].session.setActionHandler('previoustrack',()=>eventsSeen.push('back'));true")
  await card.getByLabel('Previous Track').click()
  await expect.poll(seen).toBe('left:nexttrack,left:pause,right:nexttrack,back')
  await read('rooms[1].frame.remove();true')
  await expect(card.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(card.getByLabel('Previous Track')).toBeDisabled()
  await card.getByLabel('Next Track').click()
  await expect.poll(seen).toBe('left:nexttrack,left:pause,right:nexttrack,back,left:nexttrack')
  await read('rooms[0].frame.remove();true')
  await expect(card).toHaveCount(0)
})

test('a short embedded track uses only its own session state while the parent can drive a bare player', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'ding')
  await d.ready('Notification')
  await d.guest(`(async () => {
    window.notes=[]
    navigator.mediaSession.setActionHandler('nexttrack',()=>notes.push('owner'))
    const chime=document.querySelector('audio')
    chime.loop=true
    await chime.play()
    window.inner = document.createElement('iframe')
    inner.src='/ding'
    await new Promise(resolve=>{inner.onload=resolve;document.body.append(inner)})
    window.station = inner.contentWindow.navigator.mediaSession
    window.song = inner.contentDocument.querySelector('audio')
    song.loop=true
    await song.play()
    return true
  })()`)
  await expect.poll(() => d.guest('song.currentTime')).toBeGreaterThan(0.01)
  await start(d)
  const read = (js: string) => d.guest(js, '.page-frame.sleep webview')
  const card = d.page.locator('.mini-player')
  await expect(card).toHaveCount(0)
  await read("station.playbackState='playing'; true")
  await expect(card).toBeVisible()
  await card.getByLabel('Next Track').click()
  await expect.poll(() => read('notes.join()')).toBe('owner')
  await card.getByLabel('Pause').click()
  await expect
    .poll(() => read("[song.paused,document.querySelector('audio').paused]"))
    .toEqual([true, false])
  await read("station.playbackState='none';true")
  await expect(card).toHaveCount(0)
})

for (const host of ['www.douyin.com', 'douyin.com.example']) {
  test(
    'automatic video return on ' + host + ' distinguishes the browser player from a site-owned player',
    async ({ desktop: d }) => {
      test.slow()
      await film(d, 'secure', undefined, 'https://' + host + '/video/17')
      // Model a feed which dismisses its current video when its small
      // window closes. The host resolves only inside the synthetic session.
      await d.guest(`window.siteExits=0;
      movie.addEventListener('leavepictureinpicture',e=>{
        if(!e.isTrusted)return
        window.siteExits++
        movie.pause()
        history.replaceState(null,'','/')
      })
      movie.setAttribute('disablepictureinpicture','inline')
      true`)
      const state = () =>
        d.guest(
          '[location.pathname,window.siteExits,movie.paused,movie.getAttribute("disablepictureinpicture")]',
        )
      const roundTrip = async (viaButton: boolean) => {
        const controls = () => d.app.windows().find((w) => w.url().endsWith('/picture.html'))
        await start(d)
        await expect.poll(() => inPicture(d)).toBe(true)
        if (viaButton && process.platform === 'darwin') {
          await expect.poll(() => !!controls()).toBe(true)
          await exitVia(controls()!, 'Back to Tab')
        } else {
          await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
        }
        await d.ready('Hotel de Russie')
        await expect.poll(() => d.guest('!!document.pictureInPictureElement')).toBe(false)
        await expect.poll(() => !!controls()).toBe(false)
      }
      await roundTrip(false)
      if (host === 'www.douyin.com') {
        await expect.poll(state).toEqual(['/video/17', 0, false, 'inline'])
        await roundTrip(true)
        await expect.poll(state).toEqual(['/video/17', 0, false, 'inline'])
        // The next picture was requested by the site itself. Its own
        // close handler must run just as before.
        await d.guest(
          `movie.removeAttribute('disablepictureinpicture');movie.requestPictureInPicture().then(()=>true)`,
        )
        await expect.poll(() => d.guest('!!document.pictureInPictureElement')).toBe(true)
        await d.guest('document.exitPictureInPicture().then(()=>true)')
        await expect.poll(state).toEqual(['/', 1, true, null])
      } else await expect.poll(state).toEqual(['/', 1, true, 'inline'])
    },
  )
}
