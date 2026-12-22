import { windowPixel } from './windowCapture'
import { pick } from './nativeMenu'
import { readFile, symlink, unlink, writeFile, mkdir, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'

async function prepare(d: Desktop) {
  await d.skip()
  await d.app.evaluate(({ app }, profile) => app.setPath('downloads', profile), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
}
const download = (d: Desktop) => d.guest('document.querySelector("#file").click()')

test('the completed file travels to the Library and lands under the thumbnail', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const element = document.querySelector('.download-flight')
      const animation = element?.getAnimations()[0]
      if (!animation) return
      observer.disconnect()
      animation.pause()
      animation.currentTime = Number(animation.effect?.getTiming().duration) / 2
    })
    observer.observe(document.querySelector('.flight-layer')!, { childList: true })
  })
  await d.guestClick('#file')
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  const flight = p.locator('.download-flight')
  await expect(flight).toHaveCSS('opacity', '1')
  const frames = await flight.evaluate((el) =>
    (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes().map((f) => {
      const matrix = new DOMMatrix(String(f.transform))
      return { x: matrix.e, y: matrix.f, diameter: Math.hypot(matrix.a, matrix.b) * 48 }
    }),
  )
  expect(frames.length).toBeGreaterThan(40)
  expect(frames[0].diameter).toBeCloseTo(32, 1)
  expect(Math.max(...frames.map((f) => f.diameter))).toBeGreaterThan(47)
  await d.snap(info.outputPath('download-flight.png'))
  const bin = (await p.locator('.download-bin').boundingBox())!
  expect(bin).toMatchObject({ width: 32, height: 32 })
  expect(frames.at(-1)!.x).toBeCloseTo(bin.x + 16, 1)
  expect(frames.at(-1)!.y).toBeCloseTo(bin.y + 16, 1)
  const disk = (await flight.boundingBox())!
  // Sample the navy ring next to the arrow. A native guest can otherwise
  // cut off the part of the animation crossing the document.
  const x = Math.round(disk.x + disk.width * 0.26),
    y = Math.round(disk.y + disk.height * 0.36)
  if (x >= 0 && y >= 0) {
    await expect.poll(async () => Math.max(...(await windowPixel(d, x, y)))).toBeLessThan(80)
  }
  await flight.evaluate((el) => el.getAnimations()[0].finish())
  await expect(flight).toHaveCount(0)
  await expect(p.locator('.download-bin')).toBeVisible()
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.locator('.library')).toBeVisible()
  await expect(p.getByRole('button', { name: 'Downloads', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await expect(p.locator('.download-bin')).toHaveCount(0)
  await p.getByRole('button', { name: 'Media', exact: true }).click()
  await p.getByRole('button', { name: 'Back to Sidebar' }).click()
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.getByRole('button', { name: 'Media', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('recent Downloads are ordered, draggable and scoped to regular files in the active Profile', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt')
  await expect(p.locator('.download-flight')).toHaveCount(0)
  await download(d)
  await expect(bin).toHaveAttribute('data-file', 'Rome (1).txt')
  const library = p.getByLabel('Library', { exact: true })
  await library.hover()
  const labels = p.locator('.file-label strong')
  await expect(labels).toHaveText(['Rome.txt', 'Rome (1).txt'])
  await d.snap(info.outputPath('dock-files.png'))
  const [a, b] = await p
    .locator('.recent-thumbnail')
    .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))
  expect(a).toMatchObject({ x: 8, width: 40, height: 40 })
  expect(b.y - a.y).toBe(56)
  const expanded = (await bin.boundingBox())!
  expect(expanded.x).toBeCloseTo(b.x)
  expect(expanded.y).toBeCloseTo(b.y)
  expect(expanded.width).toBe(40)
  expect((await labels.first().boundingBox())?.x).toBe(61)
  await expect(p.locator('.file-label').first()).toHaveAttribute('draggable', 'true')
  await p.mouse.move(110, 60)
  await expect(labels).toHaveCount(0)
  await expect(bin).toHaveCount(0)
  const result = await p.evaluate(async () => {
    const { downloads } = await window.arc.request('bootstrap', undefined)
    return window.arc.request('downloadImages', {
      profileId: 'unknown',
      ids: downloads.map((d) => d.id),
    })
  })
  expect(result).toEqual([])
  const first = join(d.profile, 'Rome.txt')
  const second = join(d.profile, 'Rome (1).txt')
  await unlink(first)
  await symlink(second, first)
  await library.hover()
  await expect(labels).toHaveText(['Rome (1).txt'])
  await pick(d, labels.first(), ['Remove from List'])
  await expect(labels).toHaveCount(0)
  await expect(bin).toHaveCount(0)
  expect(await readFile(second, 'utf8')).toBe('Travel journal')
})

test('the Library opens before a stalled system thumbnail arrives', async ({ desktop: d }) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ app, nativeImage }) => {
    const hold = () => new Promise<Electron.NativeImage>(() => {})
    if (process.platform === 'darwin') nativeImage.createThumbnailFromPath = hold
    app.getFileIcon = hold
  })
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  await p.getByLabel('Library', { exact: true }).hover()
  const file = p.locator('.recent-download')
  await expect(file.locator('strong')).toHaveText('Rome.txt', { timeout: 1200 })
  await expect(file.locator('.recent-thumbnail svg')).toBeVisible()
  if (process.platform === 'darwin') {
    // Neither provider can resolve. The installed icon or symbol must still
    // decode to visible pixels and must not keep Electron alive at quit.
    const image = file.locator('.recent-thumbnail img')
    await expect(image).toBeVisible()
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0))
      .toBe(true)
  }
  await pick(d, file.locator('.file-label'), ['Remove from List'])
  await expect(file).toHaveCount(0)
  expect(await readFile(join(d.profile, 'Rome.txt'), 'utf8')).toBe('Travel journal')
})

test('optional Downloads folder joins the hover list only, tracks changes and forgets access when disabled', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Downloads')
  await mkdir(join(root, 'Tickets'), { recursive: true })
  await writeFile(join(root, 'Tickets', 'Private.pdf'), 'nested')
  await writeFile(join(root, 'Costs.txt'), 'external')
  await writeFile(join(root, '.secret'), 'private')
  await writeFile(join(root, 'active.crdownload'), 'part')
  const stamp = Date.now() / 1000
  await utimes(join(root, 'Tickets'), stamp - 10, stamp - 10)
  await utimes(join(root, 'Costs.txt'), stamp - 80, stamp - 80)
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ app }, root) => app.setPath('downloads', root), root)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  const trigger = p.getByRole('button', { name: 'Library', exact: true })
  const labels = p.locator('.file-label strong')
  const toggle = () => pick(d, trigger, ['Show Recent Items from Downloads on Hover'])
  const list = () =>
    p.evaluate((profileId) => window.arc.request('recentFolder', { op: 'watch', profileId }), profileId)
  expect(await list()).toMatchObject({ enabled: false, files: [] })
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
  await toggle()
  await p.mouse.move(350, 160)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt'])
  if (process.platform === 'darwin') {
    const icons = p.locator('.recent-thumbnail img')
    await expect(icons).toHaveCount(3)
    await expect
      .poll(() =>
        icons.evaluateAll((images) => images.map((node) => (node as HTMLImageElement).naturalWidth > 0)),
      )
      .toEqual([true, true, true])
    expect(await icons.nth(1).getAttribute('src')).not.toEqual(await icons.first().getAttribute('src'))
  }
  await d.snap(info.outputPath('tray-other-items.png'))
  const state = await list()
  expect(state.files.map((i) => i.name)).toEqual(['Tickets', 'Costs.txt'])
  expect(JSON.stringify(state)).not.toContain(root)
  const first = state.files[1]
  await writeFile(join(root, 'New document.part'), 'new')
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  const costs = p.locator('.recent-download').filter({ hasText: 'Costs.txt' })
  await pick(d, costs, ['Remove from List'])
  await expect(labels).toHaveText(['Tickets', 'Rome.txt', 'New document.part'])
  expect(await readFile(join(root, 'Costs.txt'), 'utf8')).toBe('external')
  await trigger.click()
  await p.locator('.library-button').filter({ hasText: 'Downloads' }).click()
  await expect(p.locator('.download-row')).toHaveCount(1)
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
  await pick(d, trigger, ['Show Hidden Downloads on Hover'])
  await p.mouse.move(420, 160)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  await toggle()
  await expect.poll(list).toMatchObject({ enabled: false, files: [] })
  expect(
    await p.evaluate(
      ({ id, profileId }) => window.arc.request('recentFolder', { op: 'icon', id, profileId }),
      { id: first.id, profileId },
    ),
  ).not.toHaveProperty('icon')
  await p.mouse.move(350, 165)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
})

test('dragging a recent file carries the complete highlighted row and its continuous corners', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  await p.getByRole('button', { name: 'Library', exact: true }).hover()
  const row = p.locator('.recent-download')
  await row.hover()
  await d.snap(info.outputPath('download-drag-start.png'))
  const win = await d.app.browserWindow(p)
  type Capture = { file?: string; scale: number; pixels: number[]; png: string }
  type Host = Electron.WebContents & { capture?: Capture }
  try {
    await win.evaluate((w) => {
      const source = w.webContents as Host
      source.startDrag = (options) => {
        if (typeof options.icon === 'string') return
        const icon = options.icon,
          scale = icon.getScaleFactors().at(-1) ?? 1
        const bgra = icon.toBitmap({ scaleFactor: scale })
        source.capture = {
          file: options.file,
          scale,
          pixels: [bgra[3], bgra[bgra.length - 1], bgra[Math.floor(bgra.length / 8) * 4 + 3]],
          png: icon.toPNG({ scaleFactor: scale }).toString('base64'),
        }
      }
    })
    await row.locator('button.file-label').dispatchEvent('dragstart')
    const capture = () => win.evaluate((w) => (w.webContents as Host).capture)
    await expect.poll(async () => (await capture())?.file).toEqual(join(d.profile, 'Rome.txt'))
    const preview = (await capture())!
    const png = Buffer.from(preview.png, 'base64')
    await writeFile(info.outputPath('download-drag-image.png'), png)
    const bounds = (await row.boundingBox())!
    expect(png.readUInt32BE(16)).toBeCloseTo(Math.floor(bounds.width - 16) * preview.scale, 0)
    expect(png.readUInt32BE(20)).toBeCloseTo(48 * preview.scale, 0)
    expect(preview.pixels).toEqual([0, 0, 255])
  } finally {
    await win.dispose()
  }
})

test('the four most recent items stay up while crossing the footer and close promptly off the dock', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  for (let i = 0; i < 5; i++) {
    await download(d)
    await expect(p.locator('.download-bin')).toHaveAttribute(
      'data-file',
      i ? 'Rome (' + i + ').txt' : 'Rome.txt',
      { timeout: 25000 },
    )
  }
  const trigger = p.getByRole('button', { name: 'Library', exact: true })
  await trigger.hover()
  const names = p.locator('.recent-download strong')
  await expect(names).toHaveText([1, 2, 3, 4].map((n) => 'Rome (' + n + ').txt'))
  await d.snap(info.outputPath('recent-four.png'))
  const start = new Date()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(new Date(start.getTime() + 2200))
  const target = (await trigger.boundingBox())!
  await p.mouse.move(83, target.y + 18)
  await p.clock.fastForward(400)
  await expect(p.locator('.recent-files:not(.closing)')).toHaveCount(1)
  await names.last().hover()
  await p.clock.fastForward(500)
  await expect(p.locator('.recent-files:not(.closing)')).toHaveCount(1)
  await p.mouse.move(380, 164)
  await p.clock.fastForward(110)
  await expect(p.locator('.recent-files.closing')).toHaveCount(1)
  await p.clock.resume()
  await expect(names).toHaveCount(0)
  await expect(p.locator('.download-bin')).toHaveCount(0)
})

test('an unviewed completed file turns into the glyph after thirty seconds and the button rebounds', async ({
  desktop: d,
}) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const start = new Date()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(new Date(start.getTime() + 2000))
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  await bin.evaluate((el) =>
    el
      .querySelector('.bin-symbol')!
      .getAnimations()
      .forEach((a) => a.finish()),
  )
  await p.clock.fastForward(29999)
  await expect(bin).not.toHaveClass(/fading/)
  await p.clock.fastForward(1)
  await expect(bin).toHaveClass(/fading/)
  const glyph = p.locator('.library-trigger > svg')
  const bounce = await glyph.evaluate((el) => {
    const a = el
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'library-receive')
    return a?.effect?.getTiming()
  })
  expect(bounce).toMatchObject({ delay: 150, duration: 250 })
  await p.clock.fastForward(400)
  await expect(bin).toHaveCount(0)
  await p.clock.resume()
})
