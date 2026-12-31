import { test, expect, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'

async function setup(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect
    .poll(() =>
      d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('cast')?.enabled),
    )
    .toBe(true)
  return d.page.getByRole('dialog', { name: 'Cast tab' })
}

test('Cast appears flush with the top center of the page and dismisses without requesting a source', async ({
  desktop: d,
}, info) => {
  const dialog = await setup(d)
  await d.app.evaluate(({ desktopCapturer }) => {
    desktopCapturer.getSources = async () => {
      Reflect.set(desktopCapturer, 'called', true)
      return []
    }
  })
  await applicationAction(d, 'cast')
  await expect(dialog.getByRole('status')).toHaveText('Looking for devices…')
  await expect(dialog.getByRole('button', { name: 'Sources' })).toBeDisabled()
  await expect(dialog.getByRole('status')).toHaveText('No devices found')
  const box = await dialog.boundingBox()
  const page = (await d.page.locator('.page-frame.active webview').boundingBox())!
  expect(box).toEqual({
    x: Math.round(page.x + (page.width - 320) / 2),
    y: Math.round(page.y),
    width: 320,
    height: 176,
  })
  await d.snap(info.outputPath('cast-tab.png'))
  await d.page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await pick(d, () => d.guestClick('h1', [], undefined, 'right'), ['Cast…'])
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await d.app.evaluate(({ desktopCapturer }) => !!Reflect.get(desktopCapturer, 'called'))).toBe(
    false,
  )
  expect(
    await d.page.evaluate(() =>
      window.arc.request('cast', { op: 'start', id: 'expired', device: 'unlisted' }),
    ),
  ).toBe(false)
  await expect(d.page.locator('.live-share')).toHaveCount(0)
})

import { room } from '../fixtures/castRoom'

test('a real tab casts pictures and sound to a local test receiver and releases the source on Stop', async ({
  desktop: d,
}, info) => {
  const tv = await room(-3000, 1200, 200)
  try {
    await d.shutdown()
    await d.launch(tv.entry)
    const ended = new Set<string>()
    const pictureEvents: string[] = []
    d.page.on('console', (msg) => {
      const observed = /^Receiver test track (video|audio) ended$/.exec(msg.text())
      if (observed) ended.add(observed[1])
      const picture = /^Receiver test picture (ready|overlap)$/.exec(msg.text())
      if (picture) pictureEvents.push(picture[1])
    })
    const dialog = await setup(d)
    await d.guest(`document.body.innerHTML='<div style="position:fixed;inset:0;background:#04df18"></div>'
      window.sound=new Audio('/long.wav')
      window.sound.play()
      let x=0
      setInterval(()=>document.body.firstChild.style.opacity=String(.95+.05*Math.sin(++x)),40)
      true`)
    await expect.poll(() => d.guest('window.sound.currentTime')).toBeGreaterThan(0)
    await applicationAction(d, 'cast')
    const target = dialog.getByRole('button', { name: /Living room TV/ })
    await expect(target).toBeEnabled()
    const sources = dialog.getByRole('button', { name: 'Sources' })
    await pick(d, sources, ['Cast screen'], false, 'left')
    await expect(d.page.getByRole('dialog', { name: 'Cast screen' })).toBeVisible()
    await d.app.evaluate(({ desktopCapturer, nativeImage }) => {
      desktopCapturer.getSources = async () => [
        {
          name: 'Studio display',
          id: 'screen:2:0',
          display_id: '2',
          appIcon: nativeImage.createEmpty(),
          thumbnail: nativeImage.createEmpty(),
        },
      ]
    })
    await d.page.getByRole('button', { name: /Living room TV/ }).click()
    await expect(d.page.getByRole('button', { name: 'Studio display' })).toBeVisible()
    expect(tv.traces).toEqual([])
    await d.page
      .getByRole('dialog', { name: 'Choose a screen' })
      .getByRole('button', { name: 'Back' })
      .click()
    await pick(d, d.page.getByRole('button', { name: 'Sources' }), ['Cast tab'], false, 'left')
    await d.snap(info.outputPath('cast-device.png'))
    await target.click()
    // Connecting must be visible and cancellable even on a cold capture
    // device. An accepted video keyframe, not the handshake, enables Stop.
    const sharing = d.page.getByRole('complementary', { name: 'Screen sharing' })
    await expect(sharing.getByRole('button', { name: /^(Cancel|Stop casting)$/ })).toBeVisible()
    await expect.poll(() => tv.traces, { message: 'Negotiating with receiver' }).toContain('OFFER')
    const stop = sharing.getByRole('button', { name: 'Stop casting' })
    await expect(stop, 'First accepted keyframe').toBeVisible({ timeout: 15_000 })
    // A cold audio device can open well after the first video packet.
    // Check device readiness and sustained delivery separately.
    await expect.poll(() => tv.frames.video.length).toBeGreaterThan(2)
    expect(pictureEvents).toEqual(['ready'])
    await expect.poll(() => tv.frames.audio.length, { message: 'First Opus packet' }).toBeGreaterThan(0)
    await expect.poll(() => tv.frames.audio.length, { message: 'Continuous audio' }).toBeGreaterThan(15)
    // The test capture stops supplying audio for longer than the sender's
    // 800 ms stale-packet limit. Recovered sound must rejoin live video.
    const rejoined = () =>
      tv.audioTimes.findIndex((v, i, a) => {
        if (i === 0) return false
        const elapsed = (v - a[i - 1]) >>> 0
        return elapsed > 48000 && elapsed < 48000 * 10
      })
    await expect.poll(rejoined, { message: 'Opus resumes on the live timeline' }).toBeGreaterThan(0)
    const recovered = rejoined()
    await expect
      .poll(() => tv.frames.audio.length - recovered, {
        message: 'Continuous audio after the interruption',
      })
      .toBeGreaterThan(15)
    await d.open(d.url + 'next')
    await d.ready('Italian Gardens')
    await expect(stop).toBeVisible()
    await expect(d.page.locator('.side-row[data-sharing]')).toHaveCount(1)
    await stop.click()
    await expect(d.page.locator('.side-row[data-sharing]')).toHaveCount(0)
    await expect(d.page.locator('.live-share')).toHaveCount(0)
    await expect.poll(() => tv.traces).toContain('stopped')
    await expect.poll(() => Array.from(ended).sort()).toEqual(['audio', 'video'])
    const video = tv.frames.video[0]
    expect(video.subarray(3, 6).toString('hex')).toBe('9d012a')
    expect(video.readUInt16LE(6)).toBe(1280)
    expect(video.readUInt16LE(8)).toBe(720)
    const decoded = await d.page.evaluate(
      async ({ key, audio }) => {
        const buffer = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
        let pixel: number[] = [],
          peak = 0
        const picture = new VideoDecoder({
          output: (frame) => {
            const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
            ctx.drawImage(frame, 639, 359, 1, 1, 0, 0, 1, 1)
            pixel = [...ctx.getImageData(0, 0, 1, 1).data]
            frame.close()
          },
          error: () => {},
        })
        picture.configure({ codec: 'vp8' })
        picture.decode(new EncodedVideoChunk({ type: 'key', data: buffer(key), timestamp: 0 }))
        await picture.flush()
        picture.close()
        const sound = new AudioDecoder({
          output: (frame) => {
            const values = new Float32Array(frame.numberOfFrames)
            frame.copyTo(values, { format: 'f32-planar', planeIndex: 0 })
            for (const value of values) peak = Math.max(Math.abs(value), peak)
            frame.close()
          },
          error: () => {},
        })
        sound.configure({ codec: 'opus', numberOfChannels: 2, sampleRate: 48000 })
        audio.forEach((value, index) =>
          sound.decode(
            new EncodedAudioChunk({ type: 'key', data: buffer(value), timestamp: index * 20000 }),
          ),
        )
        await sound.flush()
        sound.close()
        return { pixel, peak }
      },
      {
        key: video.toString('base64'),
        audio: tv.frames.audio.slice(recovered).map((data) => data.toString('base64')),
      },
    )
    expect(decoded.pixel[1]).toBeGreaterThan(180)
    expect(decoded.pixel[0]).toBeLessThan(64)
    expect(decoded.peak).toBeGreaterThan(0.001)
  } finally {
    await tv.dispose()
  }
})
