import { movieFixture } from './movieFixture'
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
async function picture(d: Desktop, channel = 'Desktop', name = 'Park.png', scale = 1) {
  const data = await d.page.evaluate((scale) => {
    const canvas = document.createElement('canvas')
    canvas.width = 288 * scale
    canvas.height = 192 * scale
    const c = canvas.getContext('2d')!
    c.scale(scale, scale)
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
  }, scale)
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
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const source = await picture(d, 'Desktop', 'Park.png', 3)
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
    .toBe(process.platform === 'darwin' ? 320 : 864)
  await picture(d, 'Downloads', 'Seaside.png')
  await expect(items).toHaveCount(3)
  await p.mouse.move(525, 365)
  // The displaced web page makes the app wider than the window. Browser
  // scrolling (including Chromium's focus reveal) must not move the rail.
  await p.locator('#root').evaluate((root) => root.scrollBy(8, 0))
  await d.snap(info.outputPath('media-grid.png'))
  expect(await items.first().boundingBox()).toMatchObject({ x: 124, y: 60, width: 132, height: 132 })
  expect(await items.nth(1).boundingBox()).toMatchObject({ x: 272, y: 60 })
  expect(await items.nth(2).boundingBox()).toMatchObject({ x: 124, y: 200 })
  const thumb = park.locator('img')
  const initial = (await thumb.boundingBox())!
  expect(initial.width).toBeCloseTo(114, 1)
  expect(initial.height).toBeCloseTo(8 + (106 * 2) / 3, 0)
  await park.hover()
  await d.snap(info.outputPath('media-hover.png'))
  const hover = (await thumb.boundingBox())!
  expect(hover.width).toBeCloseTo(120, 1)
  expect(hover.x + hover.width / 2).toBeCloseTo(initial.x + initial.width / 2, 1)
  await park.click()
  const preview = p.getByRole('dialog', { name: 'Preview Image' })
  await expect(preview.locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 864)
  await expect(preview.locator('header')).toHaveCSS('height', '46px')
  await expect.poll(async () => Math.round((await preview.boundingBox())?.width ?? 0)).toBe(769)
  await d.snap(info.outputPath('media-preview.png'))
  await preview.hover()
  await p.mouse.wheel(300, 0)
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await p.keyboard.press('ArrowLeft')
  await expect(preview.locator('header span')).not.toHaveText('Park.png')
  const name = await preview.locator('header span').innerText()
  const landing = items.and(p.getByTitle(name, { exact: true }))
  const end = (await landing.locator('img').boundingBox())!
  // The panel should shrink into the most recently selected thumbnail.
  const returning = await preview.evaluate((node) => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    const a = node.getAnimations().find((item) => item.id === 'media-preview-return')!
    a.pause()
    a.currentTime = 159.9
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y, width, height, duration: a.effect!.getTiming().duration }
  })
  expect(returning.duration).toBe(160)
  expect(returning.x).toBeCloseTo(end.x, 1)
  expect(returning.y).toBeCloseTo(end.y, 1)
  expect(returning.width).toBeCloseTo(end.width, 1)
  expect(returning.height).toBeCloseTo(end.height, 1)
  await preview.evaluate((node) => node.getAnimations().forEach((a) => a.finish()))
  await expect(preview).toHaveCount(0)
  await expect(landing).toBeFocused()
  await landing.click()
  await p.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(items).toHaveCount(3)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await park.click()
  await expect(preview).toBeVisible()
  expect(await preview.evaluate((el) => el.getAnimations().length)).toBe(0)
  await p.getByLabel('Close Preview').click()
  await expect(preview).toHaveCount(0)
  await expect(park).toBeFocused()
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
  await writeFile(join(d.profile, 'Downloads', 'Sunrise.webm'), await movieFixture())
  await show(d)
  await p.locator('.show-media').click()
  await expect(p.locator('.capture-tile video')).toHaveJSProperty('videoWidth', 160)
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

test('a Media swipe keeps the hover at the resting grid position while the rail slides underneath', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await picture(d)
  await picture(d, 'Desktop', 'Bridge.png')
  await show(d)
  await p.getByRole('button', { name: 'Show Media', exact: true }).click()
  const tiles = p.locator('.capture-tile')
  const widths = () =>
    tiles
      .locator('img')
      .evaluateAll((images) => images.map((image) => Math.round(image.getBoundingClientRect().width)))
  const slide = (selector: string, deltaX: number) =>
    p.locator(selector).evaluate((panel, deltaX) => {
      const wheel = new WheelEvent('wheel', {
        clientX: 141,
        clientY: 170,
        bubbles: true,
        cancelable: true,
        deltaX,
      })
      panel.dispatchEvent(wheel)
      return wheel.defaultPrevented
    }, deltaX)

  await expect(tiles).toHaveCount(2)
  await p.mouse.move(141, 170)
  await expect.poll(widths).toEqual([120, 114])
  await d.scrollPhase('begin')
  expect(await slide('.library', -836)).toBe(true)
  expect((await tiles.first().boundingBox())!.x).toBeGreaterThan(160)
  await d.snap(info.outputPath('media-pull.png'))
  expect(await widths()).toEqual([120, 114])
  expect(
    await p.locator('.library-button[aria-label="Downloads"]').evaluate((button) => {
      return getComputedStyle(button, '::before').backgroundColor
    }),
  ).toBe('rgba(0, 0, 0, 0)')
  await d.scrollPhase('cancel')
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
  await d.scrollPhase('begin')
  expect(await slide('.sidebar', -520)).toBe(true)
  await expect(tiles).toHaveCount(2)
  // The second tile is under the stationary pointer during reveal.
  const second = (await tiles.nth(1).boundingBox())!
  expect(second.x).toBeLessThan(141)
  expect(second.x + second.width).toBeGreaterThan(141)
  await expect.poll(widths).toEqual([120, 114])
  await d.snap(info.outputPath('media-slide.png'))
  await d.scrollPhase('end')
  await expect(p.locator('.library-sliding')).toHaveCount(0)
  await expect.poll(widths).toEqual([120, 114])
  await expect(p.locator('.library [data-held],.library[data-holding]')).toHaveCount(0)
  await tiles.nth(1).hover()
  await expect.poll(widths).toEqual([114, 120])
})

test('dismissing the Media introduction lasts for this launch and never opts into sharing folders', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await picture(d)
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await show(d)
  const button = (name: string) => p.getByRole('button', { name, exact: true })
  const dismiss = button('Dismiss Media introduction')
  const welcome = p.locator('.media-welcome')
  const read = () => p.evaluate(() => window.arc.request('libraryMedia', { op: 'read' }))
  await expect(dismiss).toBeVisible()
  expect((await welcome.boundingBox())!.width).toBe(248)
  expect((await button('Show Media').boundingBox())!.height).toBe(42)
  await d.snap(info.outputPath('media-introduction-dark.png'))
  await dismiss.click()
  await expect(media(d)).toHaveAttribute('aria-pressed', 'true')
  await expect(welcome).toHaveCount(0)
  await expect(button('Learn more')).toBeVisible()
  await d.snap(info.outputPath('media-dismissed-dark.png'))
  expect(await read()).toMatchObject({ enabled: false, files: [], introductionHidden: true })
  await button('Downloads').click()
  await media(d).click()
  await expect(button('Learn more')).toBeVisible()
  await button('Back to Sidebar').click()
  await show(d)
  await expect(button('Learn more')).toBeVisible()
  await button('Learn more').click()
  await expect(dismiss).toBeVisible()
  expect(await read()).toMatchObject({ enabled: false, files: [] })
  await dismiss.click()
  await expect(button('Learn more')).toBeVisible()
  await button('Back to Sidebar').click()
  await d.restart()
  await show(d)
  await expect(d.page.getByRole('button', { name: 'Show Media', exact: true })).toBeVisible()
  await expect(d.page.locator('.capture-tile')).toHaveCount(0)
})

test('a long folder keeps video controls near the visible rows and returns focus to the chosen movie', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const movie = await movieFixture()
  const count = 84
  await Promise.all(
    Array.from({ length: count }, (_, i) =>
      writeFile(join(d.profile, 'Downloads', 'Orbit ' + i + '.webm'), movie),
    ),
  )
  await show(d)
  const rows = p.locator('.capture-tile')
  await expect(rows).toHaveCount(0)
  await p.locator('.show-media').click()
  await expect(rows).toHaveCount(count)
  await expect(rows.first().locator('video')).toHaveJSProperty('videoWidth', 160)
  const preloaded = await rows.locator('video').count()
  console.log('Library videos', preloaded, 'of', count)
  expect(preloaded).toBeLessThan(32)
  await rows.last().focus()
  await expect(rows.last()).toBeInViewport()
  await expect(rows.first().locator('video')).toHaveCount(0)
  await expect(rows.last().locator('video')).toHaveJSProperty('videoWidth', 160)
  await p.keyboard.press('Enter')
  const video = p.locator('.media-layer video')
  await expect(video).toHaveJSProperty('videoWidth', 160)
  const src = await video.getAttribute('src')
  await p.keyboard.press('ArrowLeft')
  await expect(video).not.toHaveAttribute('src', src!)
  await expect(video).toHaveJSProperty('videoWidth', 160)
  await p.keyboard.press('Escape')
  await expect(video).toHaveCount(0)
  const previous = rows.nth(count - 2)
  await expect(previous).toBeFocused()
  await expect(previous).toBeInViewport()
  await expect(previous.locator('video')).toHaveJSProperty('videoWidth', 160)
  await p.locator('.library-collection input').fill('Orbit')
  await expect(rows.first().locator('video')).toBeInViewport()
})
