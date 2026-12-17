import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

const library = (d: Desktop) => d.page.getByRole('button', { name: 'Library', exact: true })
const media = (d: Desktop) => d.page.getByRole('button', { name: 'Media', exact: true })
async function show(d: Desktop) {
  await library(d).click()
  await media(d).click()
}
async function picture(d: Desktop, channel = 'Desktop', name = 'Park.png') {
  const data = await d.page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 288
    canvas.height = 192
    const c = canvas.getContext('2d')!
    c.fillStyle = '#dfefff'
    c.fillRect(0, 0, 288, 192)
    c.fillStyle = '#ffc16c'
    c.beginPath()
    c.arc(203, 63, 42, 0, 7)
    c.fill()
    c.fillStyle = '#849e87'
    c.beginPath()
    c.arc(110, 306, 207, 0, 7)
    c.fill()
    c.fillStyle = '#254e45'
    c.beginPath()
    c.arc(246, 300, 176, 0, 7)
    c.fill()
    return canvas.toDataURL().split(',')[1]
  })
  const folder = join(d.profile, channel)
  await mkdir(folder, { recursive: true })
  const path = join(folder, name)
  await writeFile(path, Buffer.from(data, 'base64'))
  return path
}
test('Show Media is opt-in, watches direct files, opens a scaled preview, hides without removal and respects source changes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const source = await picture(d)
  await picture(d, 'Desktop/Another', 'Inside.png')
  await picture(d, 'Documents', 'Bridge.png')
  const items = p.locator('.capture-tile')
  await show(d)
  await expect(items).toHaveCount(0)
  const button = p.getByRole('button', { name: 'Show Media', exact: true })
  await expect(button).toBeVisible()
  const logo = (await p.locator('.media-welcome-symbol svg').boundingBox())!
  const card = (await p.locator('.media-welcome').boundingBox())!
  expect(logo.x + logo.width / 2).toBeCloseTo(card.x + card.width / 2, 0)
  await d.snap(info.outputPath('media-welcome.png'))
  await button.click()
  await expect(items).toHaveCount(2)
  const park = p.getByRole('button', { name: 'Park.png' })
  await expect
    .poll(() => park.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0)
  await picture(d, 'Downloads', 'Seaside.png')
  await expect(items).toHaveCount(3)
  await park.click()
  const preview = p.getByRole('dialog', { name: 'Preview Image' })
  await expect(preview.locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 288)
  await expect(preview.locator('header')).toHaveCSS('height', '46px')
  await expect.poll(async () => Math.round((await preview.boundingBox())?.width ?? 0)).toBe(788)
  await d.snap(info.outputPath('media-preview.png'))
  await p.keyboard.press('ArrowLeft')
  await expect(preview.locator('header span')).not.toHaveText('Park.png')
  await p.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(items).toHaveCount(3)
  await pick(d, media(d), ['Documents'])
  await expect(items).toHaveCount(2)
  await pick(d, park, ['Hide from Arc'])
  await expect(items).toHaveCount(1)
  expect((await readFile(source)).byteLength).toBeGreaterThan(200)
  await d.restart()
  const restored = d.page.locator('.capture-tile')
  await show(d)
  await expect(restored).toHaveCount(1)
  await pick(d, media(d), ['Show Hidden Media'])
  await expect(restored).toHaveCount(2)
  await pick(d, media(d), ['Hide Media'])
  await expect(restored).toHaveCount(0)
  await expect(d.page.locator('.show-media')).toBeVisible()
})
test('Library video streams play without exposing a local path, and turning off the folder dismisses the preview', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const frames = await p.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 96
    const paint = c.getContext('2d')!
    const stream = c.captureStream(20)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const pieces: Blob[] = []
    recorder.ondataavailable = (e) => pieces.push(e.data)
    const complete = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
    recorder.start()
    for (let n = 0; n < 8; n++) {
      paint.fillStyle = 'hsl(' + n * 29 + ' 63% 53%)'
      paint.fillRect(0, 0, c.width, c.height)
      await new Promise((r) => setTimeout(r, 65))
    }
    recorder.stop()
    await complete
    stream.getTracks().forEach((t) => t.stop())
    return Array.from(new Uint8Array(await new Blob(pieces).arrayBuffer()))
  })
  await writeFile(join(d.profile, 'Downloads', 'Sunrise.webm'), Buffer.from(frames))
  await show(d)
  await p.locator('.show-media').click()
  await p.locator('.capture-tile').click()
  const video = p.locator('.media-layer video')
  await expect(video).toHaveAttribute('src', /^arc-media:\/\/local\/[a-f0-9-]+$/)
  await expect(video).toHaveJSProperty('videoWidth', 160)
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0)
  await p.evaluate(() => window.arc.request('libraryMedia', { op: 'toggle', source: 'downloads' }))
  await expect(video).toHaveCount(0)
  await expect(p.locator('.capture-tile')).toHaveCount(0)
})

if (process.platform === 'darwin')
  test('only macOS-marked recent captures reach the hover list, after Show Media and until Screenshots is switched off', async ({
    desktop: d,
  }, info) => {
    await d.skip()
    const p = d.page
    await picture(d, 'Desktop', 'Screenshot 2026-12-17.png')
    const file = await picture(d, 'Screenshots', 'Renamed.png')
    execFileSync('/usr/bin/xattr', [
      '-wx',
      'com.apple.metadata:kMDItemIsScreenCapture',
      '62706c697374303009080000000000000101000000000000000100000000000000000000000000000009',
      file,
    ])
    const recent = p.locator('.recent-download strong')
    await library(d).hover()
    await expect(recent).toHaveCount(0)
    await show(d)
    await p.locator('.show-media').click()
    await expect(p.locator('[data-source="screenshots"]')).toHaveCount(1)
    await p.keyboard.press('Escape')
    await library(d).hover()
    await expect(recent).toHaveText(['Renamed.png'])
    await d.snap(info.outputPath('media-tray.png'))
    await pick(d, library(d), ['Screenshots'])
    await p.mouse.move(201, 200)
    await library(d).hover()
    await expect(recent).toHaveCount(0)
    await show(d)
    await expect(p.locator('.capture-tile')).toHaveCount(1)
    await expect(p.locator('.capture-tile')).toHaveAttribute('title', 'Screenshot 2026-12-17.png')
  })
test('a website cannot load a Library file, and a revoked preview address stops working even inside the interface', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await picture(d)
  await show(d)
  await d.page.locator('.show-media').click()
  const image = d.page.locator('.capture-tile img')
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  const url = await image.getAttribute('src')
  expect(url).toMatch(/^arc-media:\/\/local\/[a-f0-9-]+\/thumbnail$/)
  await d.page.keyboard.press('Escape')
  const read = (src: string) =>
    new Promise((resolve) => {
      const target = new Image()
      target.onload = () => resolve(true)
      target.onerror = () => resolve(false)
      target.src = src
    })
  expect(await d.guest('(' + read.toString() + ')(' + JSON.stringify(url) + ')')).toBe(false)
  await d.page.evaluate(() => window.arc.request('libraryMedia', { op: 'stop' }))
  expect(await d.page.evaluate(read, url + '?revoked')).toBe(false)
})
