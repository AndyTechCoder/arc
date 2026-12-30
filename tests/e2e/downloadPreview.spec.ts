import { readFile, rename, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { newProfile } from '../../src/shared/workspace'
import { test, expect, type Desktop } from './browser'
import { windowPixel } from './windowCapture'

async function prepare(d: Desktop) {
  await d.skip()
  await d.page.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ app, shell }, path) => {
    app.setPath('downloads', path)
    shell.openPath = async (path) => {
      Object.assign(globalThis, { openedFile: path })
      return ''
    }
  }, d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
}
const opened = (d: Desktop) => d.app.evaluate(() => (globalThis as { openedFile?: string }).openedFile)
const rows = (d: Desktop) =>
  d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)

async function save(d: Desktop, name: string, width = 720) {
  await d.guest(`(async()=>{
    const link=document.querySelector('#file')
    const name=${JSON.stringify(name)}
    const canvas=document.createElement('canvas')
    canvas.width=${width}
    canvas.height=480
    const context=canvas.getContext('2d')
    const colors=context.createLinearGradient(0,0,canvas.width,canvas.height)
    colors.addColorStop(0,'#4260bf')
    colors.addColorStop(1,'#73d7c6')
    context.fillStyle=colors
    context.fillRect(0,0,canvas.width,canvas.height)
    const file= ${width} > 0 ? await new Promise(resolve=>canvas.toBlob(resolve)) : new Blob(['A plain text document'],{type:name.endsWith('png')?'image/png':'text/plain'})
    link.href=URL.createObjectURL(file)
    link.download=name
    return true
  })()`)
  await d.guestClick('#file')
  await expect
    .poll(async () => (await rows(d)).find((row) => row.name === name)?.fileVersion, { timeout: 25000 })
    .toBeTruthy()
}
const library = (d: Desktop) => d.page.getByRole('button', { name: 'Library', exact: true }).click()
const preview = (d: Desktop) => d.page.getByRole('dialog', { name: 'Preview Image' })

test('Downloads preview navigates just the filtered images, restores focus and leaves text to the default app', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await save(d, 'Beach.png', 320)
  await save(d, 'Guide.txt', 0)
  await save(d, 'Lagoon.png')
  await library(d)
  const search = p.getByLabel('Search Downloads')
  await expect(search).toBeVisible()
  const media = p.getByRole('button', { name: 'Media', exact: true })
  const lagoon = p.getByRole('button', { name: 'Lagoon.png Image' })
  const beach = p.getByRole('button', { name: 'Beach.png Image' })
  await lagoon.click()
  const panel = preview(d)
  const image = panel.locator('img:not(.blurred)')
  const button = (name: string) => panel.getByRole('button', { name })
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await expect(image).toHaveAttribute('src', /^blob:/)
  await expect(button('Previous Image')).toBeDisabled()
  await expect(button('Next Image')).toBeEnabled()
  await expect(button(process.platform === 'darwin' ? 'Open in Preview' : 'Open Image')).toBeVisible()
  expect(await opened(d)).toBeUndefined()
  await expect.poll(async () => Math.round((await image.boundingBox())!.width)).toBe(579)
  await expect(button(process.platform === 'darwin' ? 'Open in Preview' : 'Open Image')).toBeEnabled()
  await expect
    .poll(async () => {
      const [red, , blue] = await windowPixel(d, 512, 340)
      return blue - red
    })
    .toBeGreaterThan(55)
  await d.snap(info.outputPath('download-preview.png'))
  await button('Next Image').click()
  await expect(image).toHaveJSProperty('naturalWidth', 320)
  await expect(button('Next Image')).toBeDisabled()
  await p.keyboard.press('Tab')
  await expect(button('More')).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(button('Previous Image')).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(button('Previous Image')).toBeDisabled()
  await p.keyboard.press('Shift+Tab')
  await expect(button('Close Preview')).toBeFocused()
  await p.keyboard.press('ArrowRight')
  await expect(image).toHaveJSProperty('naturalWidth', 320)
  await p.keyboard.press('ArrowLeft')
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await p.keyboard.press('ArrowRight')
  await expect(image).toHaveJSProperty('naturalWidth', 320)
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(beach).toBeFocused()
  await search.fill('Lagoon')
  await expect(beach).toHaveCount(0)
  await expect(p.locator('.archive-rows h4')).toHaveCount(0)
  expect((await lagoon.boundingBox())!.y).toBe(56)
  const thumbnail = lagoon.locator('img')
  if (process.platform === 'darwin') {
    await expect(thumbnail).toHaveJSProperty('naturalWidth', 96)
    await expect(thumbnail).toHaveJSProperty('naturalHeight', 64)
    await expect(thumbnail).toHaveCSS('object-fit', 'contain')
  }
  await lagoon.hover({ position: { x: 70, y: 20 } })
  const filename = p.getByRole('tooltip').filter({ hasText: 'Lagoon.png' })
  await expect(filename).toBeVisible()
  const clear = p.getByRole('button', { name: 'Clear search' })
  await expect(clear).toHaveCSS('opacity', '0')
  const row = (await lagoon.boundingBox())!
  const label = (await filename.boundingBox())!
  expect(label.x - row.x).toBeCloseTo(100, 0)
  expect(label.y - row.y).toBeCloseTo(40, 0)
  await d.snap(info.outputPath('download-search.png'))
  await search.hover()
  await expect(clear).toHaveCSS('opacity', '1')
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await lagoon.click()
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await expect(button('Previous Image')).toBeDisabled()
  await expect(button('Next Image')).toBeDisabled()
  await expect.poll(async () => Math.round((await image.boundingBox())!.width)).toBe(579)
  await expect(filename).toHaveCount(0)
  await d.snap(info.outputPath('download-preview-dark.png'))
  await button('Close Preview').click()
  await expect(panel).toHaveCount(0)
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Lagoon')
  await p.keyboard.type('.png')
  await expect(search).toHaveValue('Lagoon.png')
  // An intentional keyboard move onto a result still goes back to it.
  await lagoon.focus()
  await p.keyboard.press('Enter')
  await expect(image).toHaveJSProperty('naturalWidth', 720)
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(lagoon).toBeFocused()
  await search.fill('')
  await p.locator('.download-row .row-info').filter({ hasText: 'Guide.txt' }).click()
  await expect.poll(() => opened(d)).toBe(join(d.profile, 'Guide.txt'))
  await expect(panel).toHaveCount(0)
  await media.click()
  await expect(p.getByRole('button', { name: 'Show Media' })).toBeVisible()
})

test('the preview is bound to the finished image, Profile and version and never accepts a path', async ({
  desktop: d,
}) => {
  await prepare(d)
  await save(d, 'Lagoon.png')
  const download = (await rows(d))[0]
  const p = d.page
  const get = (id = download.id, profileId = download.profileId) =>
    p.evaluate(
      async (input) => {
        try {
          const data = await window.arc.request('previewDownload', input)
          return data?.mime ?? null
        } catch {
          return null
        }
      },
      { id, profileId },
    )
  expect(await get()).toBe('image/png')
  expect(await get(download.id, 'other')).toBeNull()
  expect(await get(download.path)).toBeNull()
  const saved = join(d.profile, 'Backup.png')
  const bytes = await readFile(download.path)
  await rename(download.path, saved)
  await symlink(saved, download.path)
  expect(await get()).toBeNull()
  await unlink(download.path)
  await writeFile(download.path, bytes)
  expect(await get()).toBeNull()
  await unlink(download.path)
  await rename(saved, download.path)
  expect(await get()).toBe('image/png')
  await save(d, 'Notes.png', 0)
  expect(await get((await rows(d))[0].id)).toBeNull()
  await library(d)
  await p.getByRole('button', { name: 'Notes.png Image' }).click()
  await expect(preview(d)).toContainText('This image is unavailable.')
  await expect(preview(d).locator('.secondary')).toBeDisabled()
  expect(await opened(d)).toBeUndefined()
  await p.keyboard.press('ArrowRight')
  await expect(preview(d).locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 720)
  await p.mouse.click(10, 10)
  await expect(preview(d)).toHaveCount(0)
})

test('the preview and shade travel together, including an Escape before the picture settles', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await save(d, 'Portrait.png', 320)
  await save(d, 'Lagoon.png')
  await library(d)
  const row = p.getByRole('button', { name: 'Lagoon.png Image' })
  const thumbnail = row.locator('img')
  await expect(thumbnail).toBeVisible()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    const start = Element.prototype.animate
    Element.prototype.animate = function (keyframes, timing) {
      const animation = start.call(this, keyframes, timing)
      if (this.closest('.media-layer')) {
        animation.pause()
        animation.currentTime = 0
      }
      return animation
    }
  })
  const panel = preview(d)
  const sample = (ms: number) =>
    panel.evaluate((node, time) => {
      const layer = node.parentElement!
      for (const a of layer.getAnimations({ subtree: true })) {
        if (a.id.startsWith('media-preview-')) a.currentTime = time
      }
      const { x, y, width, height } = node.getBoundingClientRect()
      const shade = getComputedStyle(layer).backgroundColor
      const alpha = shade.startsWith('rgba(') ? parseFloat(shade.split(',')[3]) : 1
      const opacity = parseFloat(getComputedStyle(node).opacity)
      return { x, y, width, height, alpha, opacity }
    }, ms)
  const finish = () =>
    panel.evaluate((node) => {
      for (const a of node.parentElement!.getAnimations({ subtree: true }))
        if (a.id.startsWith('media-preview-')) a.finish()
    })
  await row.click()
  await expect(panel.locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 720)
  const photo = panel.locator('img:not(.blurred)')
  const aspect = () =>
    photo.evaluate((img) => {
      const rect = img.getBoundingClientRect()
      return rect.width / rect.height
    })
  const start = await sample(0)
  expect(await aspect()).toBeCloseTo(1.5, 2)
  const full = await sample(209.9)
  const progress = (width: number) => (width - start.width) / (full.width - start.width)
  const halfway = await sample(43.33)
  const blue = async (frame: typeof start) => {
    const x = Math.round(frame.x + frame.width * 0.3)
    const y = Math.round(frame.y + frame.height * 0.44)
    const [red, , blue] = await windowPixel(d, x, y)
    return blue - red
  }
  await expect.poll(() => blue(halfway)).toBeGreaterThan(55)
  await d.snap(info.outputPath('preview-launch.png'))
  expect(Math.abs(progress(halfway.width) - 0.499)).toBeLessThan(0.018)
  expect(Math.abs(halfway.alpha - 0.35)).toBeLessThan(0.014)
  await p.keyboard.press('Escape')
  const reversed = await sample(0)
  for (const key of ['x', 'y', 'width', 'height', 'alpha', 'opacity'] as const)
    expect(reversed[key]).toBeCloseTo(halfway[key], 2)
  await finish()
  await expect(panel).toHaveCount(0)
  await expect(row).toBeFocused()
  await row.click()
  await expect(panel.locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 720)
  await finish()
  await expect(panel).toHaveCSS('backdrop-filter', 'blur(27px)')
  await p.keyboard.press('Escape')
  const returning = await sample(28)
  expect(Math.abs(progress(returning.width) - 0.639)).toBeLessThan(0.01)
  expect(Math.abs(returning.alpha - 0.448)).toBeLessThan(0.01)
  const last = await sample(94.67)
  await expect.poll(async () => (await windowPixel(d, 650, 129))[0]).toBeGreaterThan(180)
  await expect.poll(() => blue(last)).toBeGreaterThan(65)
  // No blue pixels from the left edge of the thumbnail should be
  // repeated across the strip just above the returning photo.
  const path = info.outputPath('preview-return.png')
  await d.snap(path)
  const { x, y, width } = (await photo.boundingBox())!
  const screenWidth = await p.evaluate(() => innerWidth)
  const spill = await d.app.evaluate(
    ({ nativeImage }, { path, screenWidth, x, y, width }) => {
      const capture = nativeImage.createFromPath(path)
      const scale = capture.getSize().width / screenWidth
      const strip = capture
        .crop({
          x: Math.ceil((x + width * 0.55) * scale),
          y: Math.floor((y - 5) * scale),
          width: Math.floor(width * 0.4 * scale),
          height: Math.floor(4 * scale),
        })
        .toBitmap()
      let count = 0
      for (let i = 0; i < strip.length; i += 4)
        if (strip[i] - strip[i + 2] > 80 && strip[i + 1] - strip[i + 2] > 14) count++
      return { count, size: strip.length }
    },
    { path, screenWidth, x, y, width },
  )
  expect(spill.size).toBeGreaterThan(0)
  expect(spill.count).toBe(0)
  expect(Math.abs(last.alpha - 0.051)).toBeLessThan(0.008)
  expect(last.opacity).toBeGreaterThan(0.9)
  expect(await aspect()).toBeCloseTo(1.5, 2)
  await finish()
  await expect(panel).toHaveCount(0)
  await expect(row).toBeFocused()

  await row.click()
  await finish()
  await p.keyboard.press('ArrowRight')
  await expect(photo).toHaveJSProperty('naturalWidth', 320)
  await p.keyboard.press('Escape')
  await sample(94.67)
  expect(await aspect()).toBeCloseTo(2 / 3, 2)
  await sample(159.99)
  const image = (await photo.boundingBox())!
  const portrait = p.getByRole('button', { name: 'Portrait.png Image' })
  const destination = (await portrait.locator('.archive-image').boundingBox())!
  expect(image.x + image.width / 2).toBeCloseTo(destination.x + destination.width / 2, 1)
  expect(image.y + image.height / 2).toBeCloseTo(destination.y + destination.height / 2, 1)
  expect(image.height).toBeCloseTo(24, 1)
  await finish()
  await expect(portrait).toBeFocused()
})

test('image navigation crosses older download pages in the same Profile and search', async ({
  desktop: d,
}) => {
  await prepare(d)
  await save(d, 'Leaf.png')
  await save(d, 'Leaflet.png', 320)
  const [latest, first] = await rows(d)
  const count = process.env.ARC_LARGE_DOWNLOADS === '1' ? 100_000 : 1500
  const data = await d.snapshot()
  const other = newProfile('Studio')
  data.profiles.push(other)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  try {
    const put = db.prepare('INSERT OR REPLACE INTO downloads VALUES(?,?,?,?)')
    const add = (file: typeof first, index: number) => {
      const started = latest.started - index
      put.run(file.id, file.profileId, started, JSON.stringify({ ...file, started }))
    }
    db.exec('BEGIN')
    for (let i = 1; i <= count; i++)
      add(
        {
          id: 'older-' + i,
          profileId: first.profileId,
          name: 'Leaf Press ' + i + '.pdf',
          imported: true,
          source: 'https://example.test/guide',
          state: 'completed',
          path: '',
          started: 0,
          bytes: 1024,
          size: 1024,
        },
        i,
      )
    add({ ...first, id: 'other-profile', profileId: other.id, name: 'Leaf details.png' }, 802)
    add({ ...first, id: 'unrelated', name: 'Postcard.png' }, 862)
    add(first, count + 1)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  await d.launch()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await library(d)
  await p.getByRole('button', { name: 'Downloads', exact: true }).click()
  await p.getByLabel('Search Downloads').fill('Leaf')
  const picture = (name: string) => p.getByRole('button', { name: name + '.png Image', exact: true })
  const next = p.getByRole('button', { name: 'Next Image' })
  const current = preview(d).locator('header span')
  await picture('Leaflet').click()
  await expect(current).toHaveText('Leaflet.png')
  await expect(next).toBeEnabled()
  await expect(p.locator('.archive-rows [role="listitem"]').first()).toHaveAttribute(
    'aria-setsize',
    '500',
  )
  const start = performance.now()
  await next.click()
  await expect(current).toHaveText('Leaf.png', { timeout: count > 1500 ? 20_000 : 7000 })
  const elapsed = Math.round(performance.now() - start)
  await expect(preview(d).locator('img:not(.blurred)')).toHaveJSProperty('naturalWidth', 720)
  if (count > 1500)
    console.log(
      'Next Image across',
      count,
      'documents in',
      elapsed,
      'ms, decoded by',
      Math.round(performance.now() - start),
      'ms',
    )
  await expect(next).toBeDisabled()
  await p.keyboard.press('ArrowLeft')
  await expect(current).toHaveText('Leaflet.png')
  await p.keyboard.press('ArrowRight')
  await expect(current).toHaveText('Leaf.png')
  await p.keyboard.press('Escape')
  await expect(picture('Leaf')).toBeFocused()
  const top = (await picture('Leaf').boundingBox())!.y
  await expect(p.locator('.archive-rows [role="listitem"]').first()).toHaveAttribute(
    'aria-setsize',
    String(count + 3),
    { timeout: count > 1500 ? 20_000 : 7000 },
  )
  await expect(picture('Leaf')).toBeFocused()
  await expect(picture('Leaf')).toBeInViewport()
  expect((await picture('Leaf').boundingBox())!.y).toBe(top)
  await expect(p.getByLabel('Search Downloads')).toHaveValue('Leaf')
  expect(await p.locator('.download-row').count()).toBeLessThan(60)

  // Return to the top and dismiss before Chromium can send the scroll
  // event for the jump. The two key presses share one rendering frame.
  await expect(picture('Leaflet')).toHaveCount(0)
  await picture('Leaf').click()
  await expect(current).toHaveText('Leaf.png')
  const returned = await current.evaluate(async (label) => {
    function key(key: string) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
    }
    key('ArrowLeft')
    await Promise.resolve()
    const title = label.textContent
    key('Escape')
    await Promise.resolve()
    return {
      title,
      focused: document.activeElement?.closest('.row-info')?.querySelector('.truncate')?.firstChild
        ?.textContent,
    }
  })
  expect(returned).toEqual({ title: 'Leaflet.png', focused: 'Leaflet.png' })
  await expect(picture('Leaflet')).toBeFocused()
  await expect(picture('Leaflet')).toBeInViewport()
})

test('a finished movie has a Library still and discards frames for replaced files', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const clip = await readFile(new URL('../fixtures/movies/orchard.mp4', import.meta.url))
  const p = d.page
  await d.guest(`(()=>{
    const file = new Blob([new Uint8Array(${JSON.stringify([...clip])})], {type:'video/mp4'})
    const link=document.querySelector('#file')
    link.href=URL.createObjectURL(file)
    link.download='384550_medium.mp4'
    return true
  })()`)
  await d.guestClick('#file')
  await expect.poll(async () => (await rows(d))[0]?.fileVersion).toBeTruthy()
  const file = (await rows(d))[0]
  await library(d)
  const row = p.locator('.download-row .row-info')
  const icon = (id = file.id) => p.evaluate((id) => window.arc.request('downloadIcon', id), id)
  await expect(row.locator('small')).toHaveText('Movie from ' + new URL(d.url).hostname)
  await expect(row).toHaveAttribute('draggable', 'true')
  await expect(row).not.toHaveAttribute('aria-haspopup', 'dialog')
  if (process.platform === 'darwin') await expect(row.locator('img')).toBeVisible()
  await p.mouse.move(600, 280)
  await d.snap(info.outputPath('download-library-movie.png'))
  expect(await icon(file.path)).toBeUndefined()
  const saved = join(d.profile, 'Saved.mp4')
  if (process.platform === 'darwin') {
    // Hold Quick Look across a replacement, then resolve it with an
    // unmistakable 96 x 58 frame. Neither version belongs in this row.
    await d.app.evaluate(({ nativeImage }) => {
      nativeImage.createThumbnailFromPath = async (_path, size) => {
        if (size.width !== 96 || size.height !== 96) throw Error('Wrong thumbnail size')
        await new Promise<void>((resolve) => Object.assign(globalThis, { sendFrame: resolve }))
        return nativeImage.createFromBitmap(Buffer.alloc(96 * 58 * 4, 255), { width: 96, height: 58 })
      }
    })
    const pending = icon()
    await expect.poll(() => d.app.evaluate(() => 'sendFrame' in globalThis)).toBe(true)
    await rename(file.path, saved)
    await writeFile(file.path, clip)
    await d.app.evaluate(() => (globalThis as { sendFrame?: () => void }).sendFrame?.())
    expect(await pending).toEqual({ unavailable: 'changed' })
  } else {
    await rename(file.path, saved)
    await writeFile(file.path, clip)
  }
  expect(await icon()).toEqual({ unavailable: 'changed' })
  await rename(file.path, join(d.profile, 'Other.mp4'))
  await symlink(saved, file.path)
  expect(await icon()).toEqual({ unavailable: 'missing' })
  expect(await opened(d)).toBeUndefined()
})
